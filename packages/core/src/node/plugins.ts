import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile, readdir, realpath } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { SetcastError } from '../errors.ts';
import { Registry } from '../registry.ts';
import { visualizers, type VisualizerSpec } from '../visualizers.ts';
import { effects, type EffectSpec } from '../effects.ts';
import { effectNameConflict, effectPluginSpec } from '../effect-plugins.ts';
import type { EffectPlugin, ResolvedPlugin, SetcastPlugin, VisualizerPlugin } from '../plugins.ts';
import type { SceneProject } from '../project.ts';

const loaded = new Map<string, { digest: string; definition: SetcastPlugin }>();
/** Definitions by package name and content digest, for catalogs rebuilt from resolved scenes. */
const definitions = new Map<string, SetcastPlugin>();
const definitionKey = (name: string, digest: string) => `${name}\0${digest}`;

/** A project's own catalogs: the built-ins plus its configured packages, never the global registries. */
export interface PluginCatalogs {
  visualizers: Registry<VisualizerSpec>;
  effects: Registry<EffectSpec>;
}

export async function loadPlugins(
  root: string,
  names: readonly string[] = [],
  dependencies?: Set<string>,
): Promise<PluginCatalogs & { plugins: ResolvedPlugin[] }> {
  const catalogs = builtInCatalogs();
  const plugins: ResolvedPlugin[] = [];
  for (const name of names)
    plugins.push(addPlugin(catalogs, name, await readPlugin(root, name, dependencies)));
  return { ...catalogs, plugins };
}

/** Adds a package's visualizer or effect to the project's catalogs and describes it. */
function addPlugin(
  catalogs: PluginCatalogs,
  name: string,
  entry: Awaited<ReturnType<typeof readPlugin>>,
): ResolvedPlugin {
  const { definition } = entry;
  const shared = {
    package: name,
    version: entry.version,
    digest: entry.digest,
    resolveFrom: '.',
    assets: definition.assets ?? [],
  };
  if ('effect' in definition) {
    const spec = addEffect(catalogs.effects, name, definition);
    requireAssetFields(definition, name);
    return {
      ...shared,
      kind: 'effect',
      name: spec.name,
      layers: spec.layers === true,
      travel: spec.travel === true,
    };
  }
  const spec = addVisualizer(catalogs.visualizers, name, definition);
  requireAssetFields(definition, name);
  return {
    ...shared,
    kind: 'visualizer',
    name: spec.name,
    wholeSet: spec.wholeSet === true,
    audio: spec.audio !== false,
  };
}

/**
 * The effect catalog `scene` was resolved with, rebuilt from the packages this process loaded for
 * it: the built-ins, then its effect packages.
 */
export function sceneEffectCatalog(scene: { plugins?: readonly ResolvedPlugin[] }) {
  const { effects: catalog } = builtInCatalogs();
  for (const plugin of scene.plugins ?? []) {
    if (plugin.kind !== 'effect') continue;
    const definition = definitions.get(definitionKey(plugin.package, plugin.digest));
    if (!definition || !('effect' in definition))
      throw new Error(
        `sceneEffectCatalog(): effect package "${plugin.package}" was not loaded by this process. Load the scene with loadProject or loadLiveProject first.`,
      );
    catalog.add(effectPluginSpec(plugin.package, definition.effect));
  }
  return catalog;
}

export function builtInCatalogs(): PluginCatalogs {
  const catalogs = {
    visualizers: new Registry<VisualizerSpec>('visualizer'),
    effects: new Registry<EffectSpec>('effect'),
  };
  for (const name of visualizers.names()) catalogs.visualizers.add(visualizers.get(name));
  for (const name of effects.names()) catalogs.effects.add(effects.get(name));
  return catalogs;
}

function addVisualizer(
  catalog: Registry<VisualizerSpec>,
  packageName: string,
  plugin: VisualizerPlugin,
) {
  const { name } = plugin.visualizer;
  requireVisualizerSchema(plugin.visualizer, packageName);
  if (catalog.has(name))
    throw new SetcastError(
      `Plugin "${packageName}" provides visualizer "${name}", which is already a visualizer.`,
      `Rename the package's visualizer, or remove one of the packages that provide "${name}". Visualizers: ${catalog.names().join(', ')}.`,
    );
  return catalog.add(plugin.visualizer);
}

function addEffect(catalog: Registry<EffectSpec>, packageName: string, plugin: EffectPlugin) {
  const { name } = plugin.effect;
  const conflict = effectNameConflict(catalog.names(), name);
  if (conflict)
    throw new SetcastError(
      `Plugin "${packageName}" provides effect "${name}", but ${conflict}.`,
      `Rename the effect. It must differ from every other effect, and neither name may be the other followed by a hyphen. Effects: ${catalog.names().join(', ')}.`,
    );
  return catalog.add(effectPluginSpec(packageName, plugin.effect));
}

async function readPlugin(root: string, name: string, dependencies?: Set<string>) {
  const require = createRequire(join(resolve(root), 'package.json'));
  let schema: string;
  let browser: string;
  try {
    schema = require.resolve(`${name}/setcast`);
    browser = require.resolve(`${name}/setcast/browser`);
  } catch (cause) {
    if (
      !['MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED'].includes(
        (cause as NodeJS.ErrnoException).code ?? '',
      )
    )
      throw cause;
    throw new SetcastError(
      `Cannot resolve plugin "${name}" from ${root}.`,
      'Install the package in this project and expose its /setcast and /setcast/browser ESM entries.',
      { cause },
    );
  }
  const manifest = await pluginManifest(schema, name);
  const digest = await packageDigest(manifest.root, dependencies);
  const cached = loaded.get(schema);
  if (cached && cached.digest !== digest) throw pluginChanged(name);
  const definition =
    cached?.definition ?? checkDefinition((await import(pathToFileURL(schema).href)).default, name);
  loaded.set(schema, { digest, definition });
  definitions.set(definitionKey(name, digest), definition);
  return { schema, browser, digest, definition, version: manifest.version };
}

async function pluginManifest(entry: string, name: string) {
  let root = dirname(await realpath(entry));
  while (dirname(root) !== root) {
    try {
      const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
      if (manifest.name === name && typeof manifest.version === 'string')
        return { root, version: manifest.version as string };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    root = dirname(root);
  }
  throw new SetcastError(
    `Plugin "${name}" has no matching package.json with a version.`,
    'Use a packaged npm plugin whose package.json has a name and a version.',
  );
}

async function packageDigest(root: string, dependencies?: Set<string>) {
  const hash = createHash('sha256');
  async function visit(directory: string) {
    const entries = (await readdir(directory, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const file = join(directory, entry.name);
      if (entry.isDirectory()) await visit(file);
      else if (entry.isFile()) {
        dependencies?.add(file);
        hash.update(relative(root, file).split(sep).join('/'));
        hash.update('\0');
        hash.update(await readFile(file));
        hash.update('\0');
      } else
        throw new SetcastError(
          `Plugin package contains a symbolic link or special file: ${file}.`,
          'Ship regular files inside the plugin package.',
        );
    }
  }
  await visit(root);
  return hash.digest('hex');
}

const pluginName = z.string().regex(/^[a-z][a-z0-9-]*$/, {
  error: 'Names start with a lowercase letter and use only lowercase letters, digits and hyphens.',
});
const zodSchema = z.custom<z.ZodType>((schema) => schema instanceof z.ZodType, {
  error: 'schema must be a Zod schema built with the installed zod peer.',
});
const DefinitionSchema = z.strictObject({
  apiVersion: z.literal(1, { error: 'apiVersion must be 1.' }),
  visualizer: z
    .strictObject({
      name: pluginName,
      schema: zodSchema,
      wholeSet: z.boolean().optional(),
      audio: z.boolean().optional(),
    })
    .optional(),
  effect: z
    .strictObject({
      name: pluginName,
      schema: zodSchema,
      routes: z.array(z.unknown()).optional(),
      layers: z.boolean().optional(),
      travel: z.boolean().optional(),
    })
    .optional(),
  assets: z.array(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/)).optional(),
});

function checkDefinition(definition: unknown, name: string): SetcastPlugin {
  const parsed = DefinitionSchema.safeParse(definition);
  if (!parsed.success)
    throw new SetcastError(
      `Plugin "${name}" has an invalid /setcast default export: ${parsed.error.message}`,
      'Export { apiVersion: 1, visualizer: { name, schema } } or { apiVersion: 1, effect: { name, schema } }, with optional assets: [fieldName], using the installed Zod peer.',
    );
  const { visualizer, effect } = parsed.data;
  if (Boolean(visualizer) === Boolean(effect))
    throw new SetcastError(
      `Plugin "${name}" ${visualizer ? 'exports both visualizer and effect' : 'exports neither visualizer nor effect'} from /setcast.`,
      'A package contributes exactly one visualizer or one effect. Publish a second package for the other.',
    );
  if (
    parsed.data.assets?.includes('name') ||
    new Set(parsed.data.assets).size !== (parsed.data.assets?.length ?? 0)
  )
    throw new SetcastError(
      `Plugin "${name}" has invalid asset fields.`,
      'Use unique top-level config field names, excluding name.',
    );
  return parsed.data as SetcastPlugin;
}

function requireVisualizerSchema({ name, schema }: VisualizerSpec, packageName: string) {
  const input = z.toJSONSchema(schema, { io: 'input' });
  const literal = input.properties?.name;
  if (
    input.type !== 'object' ||
    !literal ||
    typeof literal !== 'object' ||
    !('const' in literal) ||
    literal.const !== name
  )
    throw new SetcastError(
      `Plugin "${packageName}" has an invalid schema for "${name}".`,
      'Use a JSON-compatible object schema with name: z.literal(visualizerName).',
    );
}

function requireAssetFields(plugin: SetcastPlugin, packageName: string) {
  const spec = 'effect' in plugin ? plugin.effect : plugin.visualizer;
  const kind = 'effect' in plugin ? 'effect' : 'visualizer';
  const input = z.toJSONSchema(spec.schema, { io: 'input' });
  for (const field of plugin.assets ?? []) {
    if (!input.properties || !Object.hasOwn(input.properties, field))
      throw new SetcastError(
        `Plugin "${packageName}" declares unknown asset field "${field}".`,
        `Include each declared media field in the ${kind} schema, such as ${field}: z.string().optional().`,
      );
  }
}

function pluginChanged(name: string) {
  return new SetcastError(
    `Plugin "${name}" changed after it was loaded.`,
    'Restart the command or preview to load the changed package and rebuild its browser code.',
  );
}

export function projectPlugins(project: SceneProject): ResolvedPlugin[] {
  const entries = [project, ...(project.scenes ?? []).map(({ scene }) => scene)].flatMap(
    (scene) => scene.plugins ?? [],
  );
  const provided = new Map<string, ResolvedPlugin>();
  const installed = new Map<string, ResolvedPlugin>();
  for (const plugin of entries) {
    requireOneVersion(installed, plugin);
    const key = `${plugin.kind}:${plugin.name}`;
    const previous = provided.get(key);
    if (previous && (previous.package !== plugin.package || previous.digest !== plugin.digest))
      throw new SetcastError(
        `Conflicting packages provide ${plugin.kind} "${plugin.name}": ${previous.package} and ${plugin.package}.`,
        `Use one package version for this ${plugin.kind} in the project and all its scenes.`,
      );
    if (!previous && plugin.kind === 'effect') requireBundleEffectName(provided, plugin);
    provided.set(key, plugin);
  }
  return [...provided.values()].sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name),
  );
}

/**
 * One bundle imports each package once, and a saved scene's manifest records one version of it,
 * even when a renamed contribution lets two versions avoid a name conflict.
 */
function requireOneVersion(installed: Map<string, ResolvedPlugin>, plugin: ResolvedPlugin) {
  const previous = installed.get(plugin.package);
  if (previous && previous.digest !== plugin.digest)
    throw new SetcastError(
      `Plugin "${plugin.package}" has different contents in the project and one of its scenes (versions ${previous.version} and ${plugin.version}).`,
      'Install one version of the package where the project and all its scenes resolve it.',
    );
  installed.set(plugin.package, plugin);
}

/** One browser bundle registers every scene's effects, so their names follow the catalog rules. */
function requireBundleEffectName(provided: Map<string, ResolvedPlugin>, plugin: ResolvedPlugin) {
  const names = [...provided.values()]
    .filter((entry) => entry.kind === 'effect')
    .map((entry) => entry.name);
  const conflict = effectNameConflict([...effects.names(), ...names], plugin.name);
  if (conflict)
    throw new SetcastError(
      `Plugin "${plugin.package}" provides effect "${plugin.name}", but ${conflict} in another scene of this project.`,
      'Rename one of the effects; the project and its scenes share one browser bundle.',
    );
}

export function assertPluginSet(available: ResolvedPlugin[], requested: ResolvedPlugin[]) {
  for (const plugin of requested) {
    if (
      !available.some((entry) => entry.package === plugin.package && entry.digest === plugin.digest)
    )
      throw new SetcastError(
        `Plugin "${plugin.package}" is not in the running browser bundle.`,
        'Add the package to the root plugins list and restart preview/live before recalling this scene.',
      );
  }
}

/** Browser module declarations and registrations, evaluated before the host mounts its scene. */
export async function pluginRegistration(root: string, plugins: ResolvedPlugin[]) {
  const react = fileURLToPath(import.meta.resolve('@setcast/core/react'));
  const lines = [`import { defineVisualizer, definePluginEffect } from ${JSON.stringify(react)};`];
  for (const [index, plugin] of plugins.entries()) {
    const resolved = await readPlugin(resolve(root, plugin.resolveFrom), plugin.package);
    if (resolved.digest !== plugin.digest) throw pluginChanged(plugin.package);
    lines.push(`import definition${index} from ${JSON.stringify(resolved.schema)};`);
    lines.push(`import browser${index} from ${JSON.stringify(resolved.browser)};`);
    lines.push(
      plugin.kind === 'effect'
        ? `definePluginEffect(${JSON.stringify(plugin.package)}, definition${index}, browser${index});`
        : `defineVisualizer({ ...definition${index}.visualizer, component: browser${index} });`,
    );
  }
  return lines.join('\n');
}
