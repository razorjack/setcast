import { realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { SetcastError } from '../errors.ts';
import { Registry } from '../registry.ts';
import { visualizers, type VisualizerSpec } from '../visualizers.ts';
import { effects, type EffectSpec } from '../effects.ts';
import { effectNameConflict, effectPluginSpec, rejectValueChanges } from '../effect-plugins.ts';
import { importers as builtInImporters } from '../importers/index.ts';
import type { ListedImporter } from '../importers/importer.ts';
import {
  isPackagePath,
  type EffectDefinition,
  type PackageDefinition,
  type ResolvedPlugin,
  type ThemeDefinition,
  type VisualizerDefinition,
} from '../plugins.ts';
import type { SceneProject } from '../project.ts';
import {
  layeredStylesheet,
  pluginChanged,
  pluginStylesheet,
  readPluginPackage,
  type PluginPackage,
} from './plugin-package.ts';

/** Definitions by package name and content digest, for catalogs rebuilt from resolved scenes. */
const definitions = new Map<string, PackageDefinition>();
const definitionKey = (name: string, digest: string) => `${name}\0${digest}`;

/** A project's own catalogs: the built-ins plus its configured packages, never the global registries. */
export interface PluginCatalogs {
  visualizers: Registry<VisualizerSpec>;
  effects: Registry<EffectSpec>;
}

export interface PluginLoadOptions {
  /**
   * Packages whose effects alone the scene loads beside its own `plugins:`: the root's effect
   * packages when a viewer switches one of their effects on for every recorded scene. `entries`
   * resolve from `from`, the root's directory, so a scene never finds another copy of them.
   */
  effectPackages?: EffectPackages;
}

export interface EffectPackages {
  from: string;
  entries: readonly string[];
}

/** A theme of a listed package, with its checked stylesheet. */
export interface PackageTheme {
  package: string;
  definition: ThemeDefinition;
  cssFile: string;
}

export interface LoadedPlugins extends PluginCatalogs {
  /** Each visualizer and effect; the browser bundle imports their packages. */
  plugins: ResolvedPlugin[];
  /** The themes of the listed packages, in listing order; `themeCatalog` resolves them by name. */
  themes: PackageTheme[];
  /** The importers of the listed packages, in listing order. */
  importers: ListedImporter[];
}

/**
 * Loads the packages of one configuration file, whose directory is `root`, into catalogs seeded
 * with the built-ins, and describes each visualizer and effect they provide. Packages loaded only
 * for their effects add no visualizers and no themes.
 */
export async function loadPlugins(
  root: string,
  entries: readonly string[] = [],
  dependencies?: Set<string>,
  { effectPackages }: PluginLoadOptions = {},
): Promise<LoadedPlugins> {
  const catalogs = builtInCatalogs();
  const plugins: ResolvedPlugin[] = [];
  const themes: PackageTheme[] = [];
  const importers: ListedImporter[] = [];
  const packages = [
    ...(await readPackages(root, entries, dependencies)),
    ...(await readEffectPackages(root, effectPackages, dependencies)),
  ];
  const read = new Set<string>();
  const bundled = new Map<string, PluginPackage>();
  for (const { loaded, effectsOnly } of packages) {
    const key = definitionKey(loaded.name, loaded.digest);
    if (read.has(key)) continue;
    read.add(key);
    if (bundlesPlugins(loaded, effectsOnly)) requireOneBundledVersion(bundled, loaded);
    definitions.set(key, loaded.definition);
    plugins.push(...addPackage(catalogs, loaded, effectsOnly));
    if (effectsOnly) continue;
    themes.push(...packageThemes(loaded));
    addImporters(importers, loaded);
  }
  return { ...catalogs, plugins, themes, importers };
}

/** Whether the browser bundle imports the package: for its visualizers or its effects. */
function bundlesPlugins({ definition }: PluginPackage, effectsOnly: boolean): boolean {
  if (definition.effects?.length) return true;
  return !effectsOnly && Boolean(definition.visualizers?.length);
}

/**
 * One bundle imports each package once. A copy that provides only themes and importers is never
 * bundled, so it may differ from the copy that is.
 */
function requireOneBundledVersion(bundled: Map<string, PluginPackage>, loaded: PluginPackage) {
  const previous = bundled.get(loaded.name);
  if (previous) throw differentContents(previous, loaded);
  bundled.set(loaded.name, loaded);
}

/** Adds a package's importers; each name differs from the built-ins and every listed importer. */
function addImporters(listed: ListedImporter[], loaded: PluginPackage) {
  for (const importer of loaded.definition.importers ?? []) {
    const other = listed.find((entry) => entry.importer.name === importer.name);
    const owner = other ? `an importer of "${other.package}"` : 'a built-in importer';
    if (other || builtInImporters.has(importer.name)) {
      const names = [...builtInImporters.names(), ...listed.map((entry) => entry.importer.name)];
      throw new SetcastError(
        `Plugin "${loaded.name}" provides importer "${importer.name}", which is already ${owner}.`,
        `Rename the package's importer, or list only one of the packages that provide "${importer.name}". Importers: ${names.join(', ')}.`,
      );
    }
    listed.push({ importer, package: loaded.name });
  }
}

function packageThemes(loaded: PluginPackage): PackageTheme[] {
  return (loaded.definition.themes ?? []).map((definition) => ({
    package: loaded.name,
    definition,
    cssFile: resolve(loaded.root, definition.css),
  }));
}

/** The listed packages; two entries may not name one package. */
async function readPackages(root: string, entries: readonly string[], dependencies?: Set<string>) {
  const packages: { loaded: PluginPackage; effectsOnly: boolean }[] = [];
  const byName = new Map<string, PluginPackage>();
  for (const entry of entries) {
    const loaded = await readPluginPackage(root, entry, dependencies);
    const previous = byName.get(loaded.name);
    if (previous)
      throw new SetcastError(
        `plugins lists package "${loaded.name}" twice: as ${previous.entry} and as ${entry}.`,
        'List each package once, either by its installed name or by its path.',
      );
    byName.set(loaded.name, loaded);
    packages.push({ loaded, effectsOnly: false });
  }
  return packages;
}

/** The root's effect packages, read from the root, with path entries named from `root`. */
async function readEffectPackages(
  root: string,
  effectPackages: EffectPackages | undefined,
  dependencies?: Set<string>,
) {
  if (!effectPackages) return [];
  const from = relative(await realpath(root), await realpath(effectPackages.from));
  const packages = [];
  for (const entry of effectPackages.entries) {
    const loaded = await readPluginPackage(effectPackages.from, entry, dependencies);
    const named = rebasePluginEntry(entry, from.split(sep).join('/'), '.');
    packages.push({ loaded: { ...loaded, entry: named }, effectsOnly: true });
  }
  return packages;
}

/** Adds a package's plugins to the catalogs and describes each; `effectsOnly` skips visualizers. */
function addPackage(
  catalogs: PluginCatalogs,
  loaded: PluginPackage,
  effectsOnly: boolean,
): ResolvedPlugin[] {
  const shared = {
    package: loaded.name,
    version: loaded.version,
    digest: loaded.digest,
    resolveFrom: '.',
    entry: loaded.entry,
  };
  const visualizerDefinitions = effectsOnly ? [] : (loaded.definition.visualizers ?? []);
  const visualizerPlugins = visualizerDefinitions.map((definition): ResolvedPlugin => {
    const spec = addVisualizer(catalogs.visualizers, loaded.name, definition);
    requireAssetFields(definition, 'visualizer', loaded.name);
    return {
      ...shared,
      kind: 'visualizer',
      name: spec.name,
      assets: definition.assets ?? [],
      wholeSet: spec.wholeSet === true,
      audio: spec.audio !== false,
    };
  });
  const effectPlugins = (loaded.definition.effects ?? []).map((definition): ResolvedPlugin => {
    const spec = addEffect(catalogs.effects, loaded.name, definition);
    requireAssetFields(definition, 'effect', loaded.name);
    return {
      ...shared,
      kind: 'effect',
      name: spec.name,
      assets: definition.assets ?? [],
      layers: spec.layers === true,
      travel: spec.travel === true,
    };
  });
  return [...visualizerPlugins, ...effectPlugins];
}

/**
 * The effect catalog `scene` was resolved with, rebuilt from the packages this process loaded for
 * it: the built-ins, then its package effects.
 */
export function sceneEffectCatalog(scene: { plugins?: readonly ResolvedPlugin[] }) {
  const { effects: catalog } = builtInCatalogs();
  for (const plugin of scene.plugins ?? []) {
    if (plugin.kind !== 'effect') continue;
    const definition = definitions
      .get(definitionKey(plugin.package, plugin.digest))
      ?.effects?.find((effect) => effect.name === plugin.name);
    if (!definition)
      throw new Error(
        `sceneEffectCatalog(): effect "${plugin.name}" of package "${plugin.package}" was not loaded by this process. Load the scene with loadProject or loadLiveProject first.`,
      );
    catalog.add(effectPluginSpec(plugin.package, definition));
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
  definition: VisualizerDefinition,
) {
  const { name, schema, wholeSet, audio } = definition;
  requireVisualizerSchema(definition, packageName);
  if (catalog.has(name))
    throw new SetcastError(
      `Plugin "${packageName}" provides visualizer "${name}", which is already a visualizer.`,
      `Rename the package's visualizer, or remove one of the packages that provide "${name}". Visualizers: ${catalog.names().join(', ')}.`,
    );
  return catalog.add({ name, schema, wholeSet, audio });
}

function addEffect(
  catalog: Registry<EffectSpec>,
  packageName: string,
  definition: EffectDefinition,
) {
  const conflict = effectNameConflict(catalog.names(), definition.name);
  if (conflict)
    throw new SetcastError(
      `Plugin "${packageName}" provides effect "${definition.name}", but ${conflict}.`,
      `Rename the effect. It must differ from every other effect, and neither name may be the other followed by a hyphen. Effects: ${catalog.names().join(', ')}.`,
    );
  return catalog.add(effectPluginSpec(packageName, definition));
}

function requireVisualizerSchema({ name, schema }: VisualizerSpec, packageName: string) {
  const input = visualizerJsonSchema(packageName, name, schema);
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

/**
 * The schema as JSON Schema. Configured visualizers are printed back as YAML and parsed again, so
 * the schema must parse its own output unchanged: no transforms and no `catch`.
 */
function visualizerJsonSchema(packageName: string, name: string, schema: z.ZodType) {
  try {
    const input = z.toJSONSchema(schema, { io: 'input' });
    z.toJSONSchema(schema, { io: 'output' });
    rejectValueChanges(schema, 'visualizer');
    return input;
  } catch (cause) {
    throw new SetcastError(
      `Plugin "${packageName}" has a visualizer schema for "${name}" that JSON Schema cannot represent: ${(cause as Error).message}`,
      'Use JSON-compatible Zod types (objects, numbers, strings, booleans, enums, arrays) without functions or transforms.',
      { cause },
    );
  }
}

function requireAssetFields(
  definition: VisualizerDefinition | EffectDefinition,
  kind: 'visualizer' | 'effect',
  packageName: string,
) {
  const input = z.toJSONSchema(definition.schema, { io: 'input' });
  for (const field of definition.assets ?? []) {
    if (!input.properties || !Object.hasOwn(input.properties, field))
      throw new SetcastError(
        `Plugin "${packageName}" declares unknown asset field "${field}" for ${kind} "${definition.name}".`,
        `Include each declared media field in the ${kind} schema, such as ${field}: z.string().optional().`,
      );
  }
}

/**
 * Every plugin a project and its scenes load, once each, for one browser bundle. The first record
 * wins: the project's, whose entry resolves the package from the root, before a scene's record of
 * the same package, which may resolve from a directory that sees another install.
 */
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
    if (previous) continue;
    if (plugin.kind === 'effect') requireBundleEffectName(provided, plugin);
    provided.set(key, plugin);
  }
  return [...provided.values()].sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name),
  );
}

/**
 * One bundle imports each package once, and a saved scene's manifest records one version of it,
 * even when a renamed plugin lets two versions avoid a name conflict.
 */
function requireOneVersion(installed: Map<string, ResolvedPlugin>, plugin: ResolvedPlugin) {
  const previous = installed.get(plugin.package);
  if (previous && previous.digest !== plugin.digest)
    throw new SetcastError(
      `Plugin "${plugin.package}" has different contents in the project and one of its scenes: ${listing(previous)} and ${listing(plugin)}.`,
      'Load one copy of the package wherever the project and its scenes list it: install one version, or list the same directory.',
    );
  installed.set(plugin.package, plugin);
}

/** Where a record's package was listed, for an error that must tell two listings apart. */
function listing(plugin: ResolvedPlugin): string {
  const where = plugin.resolveFrom === '.' ? 'the project' : plugin.resolveFrom;
  return `${plugin.entry} in ${where}, version ${plugin.version}`;
}

function differentContents(previous: PluginPackage, next: PluginPackage) {
  return new SetcastError(
    `Plugin "${next.name}" has different contents in the project and one of its scenes (${previous.entry}, version ${previous.version}, and ${next.entry}, version ${next.version}).`,
    'Load one copy of the package wherever the project and its scenes list it: install one version, or list the same directory.',
  );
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

/**
 * A `plugins:` entry that names, from directory `to`, the package that `entry` names from
 * directory `from`. Both directories are relative to one root, and `to` lies inside it; package
 * names never change. The result does not depend on the working directory.
 */
export function rebasePluginEntry(entry: string, from: string, to: string): string {
  if (!isPackagePath(entry)) return entry;
  const target = segments(posix.join(from, entry));
  const base = segments(to);
  while (target.length && base.length && target[0] === base[0]) {
    target.shift();
    base.shift();
  }
  if (base.includes('..'))
    throw new RangeError(
      `rebasePluginEntry(): directory ${JSON.stringify(to)} leaves the root that ${JSON.stringify(from)} is relative to. Pass two directories relative to one root, the second inside it.`,
    );
  const path = [...base.map(() => '..'), ...target].join('/');
  if (path.startsWith('../')) return path;
  return `./${path}`;
}

/** A relative path's segments, normalized: leading `..` kept, `.` and empty segments dropped. */
function segments(path: string): string[] {
  return posix
    .normalize(path)
    .split('/')
    .filter((segment) => segment && segment !== '.');
}

/** The real directories of the local packages among `plugins`, whose `resolveFrom` is relative to `root`. */
export async function localPackageDirectories(
  root: string,
  plugins: readonly ResolvedPlugin[],
): Promise<string[]> {
  const local = plugins.filter((plugin) => isPackagePath(plugin.entry));
  const directories = local.map((plugin) =>
    realpath(resolve(root, plugin.resolveFrom, plugin.entry)),
  );
  return [...new Set(await Promise.all(directories))];
}

/**
 * The real directories of the local packages a `plugins:` list in `directory` names, including
 * packages that provide only themes and importers, which leave no plugin record.
 */
export async function localEntryDirectories(
  directory: string,
  entries: readonly unknown[],
): Promise<string[]> {
  const paths = entries.filter(
    (entry): entry is string => typeof entry === 'string' && isPackagePath(entry),
  );
  return Promise.all(paths.map((entry) => realpath(resolve(directory, entry))));
}

/**
 * A copy of a scene at `destination` must load the same installed packages as the scene at
 * `directory`. Copies leave `node_modules` out and sit elsewhere in the project, so a package the
 * scene finds in its own `node_modules`, or in one between the scene and the project, would load
 * another install, or none.
 */
export async function requireProjectInstalls(
  directory: string,
  destination: string,
  entries: readonly string[],
  scene: string,
) {
  const fromScene = createRequire(join(await realpath(directory), 'package.json'));
  const fromCopy = createRequire(join(destination, 'package.json'));
  for (const entry of entries) {
    if (isPackagePath(entry)) continue;
    const file = await resolvedRealFile(fromScene, `${entry}/setcast`);
    const copied = await resolvedRealFile(fromCopy, `${entry}/setcast`);
    if (file === copied) continue;
    throw new SetcastError(
      `Scene ${scene} loads plugin package "${entry}" from ${file ?? 'nowhere'}, but its copy would load ${copied ?? 'nothing'}, because copies leave node_modules out.`,
      `Install "${entry}" once in the project that contains the scene, rather than in a node_modules inside or above the scene's directory, so the scene and its copy find the same package.`,
    );
  }
}

async function resolvedRealFile(require: NodeJS.Require, specifier: string) {
  const file = resolvedFile(require, specifier);
  return file ? realpath(file) : null;
}

/** The file Node resolves `specifier` to, or null when it resolves to nothing. */
function resolvedFile(require: NodeJS.Require, specifier: string): string | null {
  try {
    return require.resolve(specifier);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'MODULE_NOT_FOUND' || code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') return null;
    throw error;
  }
}

/** The `plugins:` list that names a scene's packages from directory `to`, each package once. */
export function pluginEntries(plugins: readonly ResolvedPlugin[], to: string): string[] {
  const entries = new Map<string, string>();
  for (const plugin of plugins) {
    if (!entries.has(plugin.package))
      entries.set(plugin.package, rebasePluginEntry(plugin.entry, plugin.resolveFrom, to));
  }
  return [...entries.values()];
}

/** Browser module declarations and registrations, evaluated before the host mounts its scene. */
export async function pluginRegistration(root: string, plugins: ResolvedPlugin[]) {
  const react = fileURLToPath(import.meta.resolve('@setcast/core/react'));
  const lines = [`import { definePlugins } from ${JSON.stringify(react)};`];
  const packageRoots: string[] = [];
  for (const [index, group] of packageGroups(plugins).entries()) {
    const [first] = group;
    const loaded = await readPluginPackage(resolve(root, first!.resolveFrom), first!.entry);
    if (loaded.digest !== first!.digest) throw pluginChanged(first!.package);
    packageRoots.push(loaded.root);
    lines.push(`import definition${index} from ${JSON.stringify(loaded.schema)};`);
    lines.push(`import * as browser${index} from ${JSON.stringify(loaded.browser)};`);
    const selection = JSON.stringify(await registeredPlugins(loaded, group));
    lines.push(
      `definePlugins(${JSON.stringify(loaded.name)}, definition${index}, browser${index}.default, ${selection});`,
    );
  }
  return { source: lines.join('\n'), packageRoots };
}

/** The records of each package, in first-seen order. */
function packageGroups(plugins: readonly ResolvedPlugin[]): ResolvedPlugin[][] {
  const groups = new Map<string, ResolvedPlugin[]>();
  for (const plugin of plugins) {
    const key = definitionKey(plugin.package, plugin.digest);
    groups.set(key, [...(groups.get(key) ?? []), plugin]);
  }
  return [...groups.values()];
}

/** The package's recorded plugins by kind and name, each with its layered stylesheet or null. */
async function registeredPlugins(loaded: PluginPackage, group: readonly ResolvedPlugin[]) {
  const selection = {
    visualizers: {} as Record<string, string | null>,
    effects: {} as Record<string, string | null>,
  };
  for (const plugin of group) {
    const kind = plugin.kind === 'visualizer' ? 'visualizers' : 'effects';
    const definition = loaded.definition[kind]?.find((entry) => entry.name === plugin.name);
    const file = definition ? await pluginStylesheet(loaded, definition) : null;
    selection[kind][plugin.name] = file ? await layeredStylesheet(file) : null;
  }
  return selection;
}
