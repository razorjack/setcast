import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { SetcastError, zodIssues } from '../errors.ts';
import { isPackagePath, validPackageName, type PackageDefinition } from '../plugins.ts';
import { shareHostPeers } from './host-peers.ts';
import { cssAssets, loadCss } from './css.ts';

/** A plugin package as one `plugins:` entry located it, with its checked definition. */
export interface PluginPackage {
  name: string;
  version: string;
  digest: string;
  /** The package directory, with links resolved. */
  root: string;
  /** The `plugins:` entry as listed. */
  entry: string;
  /** The resolved `./setcast` file. */
  schema: string;
  /** The resolved `./setcast/browser` file; packages without visualizers or effects have none. */
  browser: string | null;
  definition: PackageDefinition;
}

const loaded = new Map<string, { digest: string; definition: PackageDefinition }>();

/** Reads the package that `entry` names from the directory `root` of the configuration file. */
export async function readPluginPackage(
  root: string,
  entry: string,
  dependencies?: Set<string>,
): Promise<PluginPackage> {
  const located = isPackagePath(entry)
    ? await localPackage(root, entry)
    : await installedPackage(root, entry);
  await requireModuleFile(located, located.schema, './setcast');
  const digest = await packageDigest(located.root, dependencies);
  const cached = loaded.get(located.schema);
  if (cached && cached.digest !== digest) throw pluginChanged(located.name);
  shareHostPeers(located.root);
  const definition = cached?.definition ?? (await importDefinition(located.schema, located.name));
  loaded.set(located.schema, { digest, definition });
  const plugins = [...(definition.visualizers ?? []), ...(definition.effects ?? [])];
  for (const plugin of plugins) await pluginStylesheet(located, plugin);
  for (const theme of definition.themes ?? []) await pluginStylesheet(located, theme, 'theme');
  const browser = plugins.length ? located.resolve(`${located.name}/setcast/browser`) : null;
  if (browser) await requireModuleFile(located, browser, './setcast/browser');
  return { ...located, entry, digest, definition, browser };
}

interface LocatedPackage {
  name: string;
  version: string;
  root: string;
  schema: string;
  resolve: (specifier: string) => string;
}

/**
 * An entry file must be a plain JavaScript ES module inside the package. Without "exports", Node's
 * self-reference falls through to node_modules, where another package of the same name can answer.
 */
async function requireModuleFile(located: LocatedPackage, file: string, subpath: string) {
  const real = await realpath(file);
  if (!insidePackage(located.root, real))
    throw new SetcastError(
      `Plugin "${located.name}" resolves ${subpath} to ${real}, which is outside the package (${located.root}) or in its node_modules.`,
      `Add "exports": { "./setcast": "./schema.js", "./setcast/browser": "./browser.js" } to its package.json, pointing each at a file inside the package.`,
    );
  const extension = extname(real);
  if (extension === '.mjs' || (extension === '.js' && (await moduleScope(located.root, real))))
    return;
  throw new SetcastError(
    `Plugin "${located.name}" resolves ${subpath} to ${real}, which is not a JavaScript ES module.`,
    'Point the export at a .mjs file, or at a .js file with "type": "module" in package.json. Setcast loads plain ES modules only, not TypeScript or CommonJS.',
  );
}

/** Whether Node loads `file`'s .js files as ES modules: the nearest package.json decides. */
async function moduleScope(root: string, file: string): Promise<boolean> {
  let directory = dirname(file);
  while (directory !== root && directory.startsWith(root + sep)) {
    const manifest = await readManifest(directory);
    if (manifest) return manifest.type === 'module';
    directory = dirname(directory);
  }
  return (await readManifest(root))?.type === 'module';
}

async function installedPackage(root: string, name: string): Promise<LocatedPackage> {
  const require = createRequire(join(resolve(root), 'package.json'));
  const resolveExport = (specifier: string) =>
    resolveOrExplain(
      require,
      specifier,
      (cause) =>
        new SetcastError(
          `Cannot resolve plugin "${name}" from ${root}.`,
          'Install the package in this project and expose its /setcast and /setcast/browser ESM entries.',
          { cause },
        ),
    );
  const schema = resolveExport(`${name}/setcast`);
  const manifest = await installedManifest(schema, name);
  return {
    name,
    version: manifest.version,
    root: manifest.root,
    schema,
    resolve: resolveExport,
  };
}

async function installedManifest(entry: string, name: string) {
  let root = dirname(await realpath(entry));
  while (dirname(root) !== root) {
    const manifest = await readManifest(root);
    if (manifest?.name === name && typeof manifest.version === 'string')
      return { root, version: manifest.version };
    root = dirname(root);
  }
  throw new SetcastError(
    `Plugin "${name}" has no matching package.json with a version.`,
    'Use a packaged npm plugin whose package.json has a name and a version.',
  );
}

async function localPackage(root: string, entry: string): Promise<LocatedPackage> {
  const directory = await localDirectory(root, entry);
  const manifest = await readManifest(directory);
  if (!manifest)
    throw new SetcastError(
      `Plugin package ${entry} has no package.json.`,
      'Add a package.json with "name", "type": "module" and "exports" for ./setcast and ./setcast/browser (see docs/plugins.md).',
    );
  const { name } = manifest;
  if (typeof name !== 'string' || !validPackageName(name))
    throw new SetcastError(
      `Plugin package ${entry} has ${name === undefined ? 'no name' : `an invalid name ${JSON.stringify(name)}`} in its package.json.`,
      'Give it an npm package name: lowercase letters, digits, hyphens, dots and underscores, optionally under a @scope/, such as "logo-pulse".',
    );
  const version = typeof manifest.version === 'string' ? manifest.version : '0.0.0';
  const require = createRequire(join(directory, 'package.json'));
  const resolveExport = (specifier: string) =>
    resolveOrExplain(
      require,
      specifier,
      (cause) =>
        new SetcastError(
          `Plugin package ${entry} ("${name}") does not export ${exportTarget(manifest.exports, `.${specifier.slice(name.length)}`)}.`,
          'Add "exports": { "./setcast": "./schema.js", "./setcast/browser": "./browser.js" } to its package.json, pointing each at an existing file inside the package with a path that starts with ./.',
          { cause },
        ),
    );
  return {
    name,
    version,
    root: directory,
    schema: resolveExport(`${name}/setcast`),
    resolve: resolveExport,
  };
}

/** The subpath, and the target package.json gives it when there is one, for an error message. */
function exportTarget(exports: unknown, subpath: string): string {
  if (typeof exports !== 'object' || exports === null || !Object.hasOwn(exports, subpath))
    return subpath;
  const target = (exports as Record<string, unknown>)[subpath];
  return `${subpath} (its exports map it to ${JSON.stringify(target) ?? String(target)})`;
}

/** The directory a path entry names; it must be a directory that does not contain the project. */
async function localDirectory(root: string, entry: string): Promise<string> {
  const directory = resolve(root, entry);
  const info = await stat(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  });
  if (!info)
    throw new SetcastError(
      `Plugin package ${entry} does not exist (expected a directory at ${directory}).`,
      'Paths in plugins: are relative to the directory of the file that lists them. Create the package directory or correct the path.',
    );
  if (!info.isDirectory())
    throw new SetcastError(
      `Plugin package ${entry} is not a directory (${directory}).`,
      'List the package directory, the one that holds its package.json, not a file inside it.',
    );
  const real = await realpath(directory);
  const project = await realpath(root);
  if (project === real || project.startsWith(real + sep))
    throw new SetcastError(
      `Plugin package ${entry} is the project directory or contains it (${real}).`,
      'Setcast hashes the whole package directory, so keep the package in its own directory, such as ./plugins/leak.',
    );
  return real;
}

async function readManifest(directory: string): Promise<Record<string, unknown> | null> {
  const file = join(directory, 'package.json');
  try {
    const manifest: unknown = JSON.parse(await readFile(file, 'utf8'));
    if (typeof manifest === 'object' && manifest !== null && !Array.isArray(manifest))
      return manifest as Record<string, unknown>;
    throw new SetcastError(
      `${file} is ${jsonKind(manifest)}, not a JSON object.`,
      'Write package.json as an object with at least "name", such as { "name": "logo-pulse", "type": "module", "exports": { ... } }.',
    );
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return null;
    if (code === 'EISDIR')
      throw new SetcastError(
        `${file} is a directory, not a file.`,
        'Replace the directory with a package.json file that holds at least "name".',
        { cause: error },
      );
    if (error instanceof SyntaxError)
      throw new SetcastError(
        `${join(directory, 'package.json')} is not valid JSON: ${error.message}`,
        'Fix the package.json syntax.',
        { cause: error },
      );
    throw error;
  }
}

function jsonKind(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return typeof value;
}

const UNRESOLVED_EXPORT = [
  'MODULE_NOT_FOUND',
  'ERR_PACKAGE_PATH_NOT_EXPORTED',
  'ERR_INVALID_PACKAGE_TARGET',
  'ERR_INVALID_PACKAGE_CONFIG',
];

function resolveOrExplain(
  require: NodeJS.Require,
  specifier: string,
  explain: (cause: unknown) => SetcastError,
): string {
  try {
    return require.resolve(specifier);
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException).code ?? '';
    if (!UNRESOLVED_EXPORT.includes(code)) throw cause;
    throw explain(cause);
  }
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

export function pluginChanged(name: string) {
  return new SetcastError(
    `Plugin "${name}" changed after it was loaded.`,
    'Restart the command or preview to load the changed package and rebuild its browser code.',
  );
}

async function importDefinition(schema: string, name: string): Promise<PackageDefinition> {
  const module = await import(pathToFileURL(schema).href).catch((error: unknown) => {
    throw definitionLoadFailure(error, schema, name);
  });
  return checkDefinition(module.default, name);
}

/** Syntax errors and missing modules inside the package, in Setcast's terms; anything else as is. */
const UNLOADABLE = [
  'ERR_MODULE_NOT_FOUND',
  'ERR_UNSUPPORTED_DIR_IMPORT',
  'ERR_UNKNOWN_FILE_EXTENSION',
  'ERR_PACKAGE_IMPORT_NOT_DEFINED',
];

function definitionLoadFailure(error: unknown, schema: string, name: string): unknown {
  const code = (error as NodeJS.ErrnoException).code ?? '';
  if (error instanceof SetcastError) return error;
  if (!(error instanceof SyntaxError) && !UNLOADABLE.includes(code)) return error;
  return new SetcastError(
    `Plugin "${name}" cannot load its /setcast definition (${schema}): ${(error as Error).message}`,
    'Fix the module or the import it names. Plugin files are plain JavaScript ES modules; relative imports need their file extension, such as ./shared.js.',
    { cause: error },
  );
}

const pluginName = z.string({ error: 'name must be text.' }).regex(/^[a-z][a-z0-9-]*$/, {
  error: 'Names start with a lowercase letter and use only lowercase letters, digits and hyphens.',
});
const zodSchema = z.custom<z.ZodType>((schema) => schema instanceof z.ZodType, {
  error: 'schema must be a Zod schema built with the zod peer that Setcast provides.',
});
const flag = (key: string) => z.boolean({ error: `${key} must be true or false.` }).optional();
const assets = z
  .array(
    z
      .string({
        error: (issue) =>
          `assets lists top-level config field names, such as image; received ${received(issue.input)}.`,
      })
      .regex(/^[a-zA-Z][a-zA-Z0-9_]*$/, {
        error: (issue) =>
          `assets lists top-level config field names, such as image; received ${received(issue.input)}.`,
      }),
    { error: listError('assets must be a list of config field names, such as ["image"]') },
  )
  .refine((fields) => !fields.includes('name') && new Set(fields).size === fields.length, {
    error: 'assets lists each media field once and never name.',
  })
  .optional();
const css = z
  .string({ error: 'css must be a path relative to the package root, such as ./pulse.css.' })
  .optional();
const pluginError =
  (kind: string, keys: string[], example = '{ name, schema }') =>
  (issue: { code?: string; keys?: string[]; input?: unknown }): string | undefined => {
    if (issue.code === 'unrecognized_keys')
      return `Unknown key "${issue.keys?.[0]}". A plugin takes: ${keys.join(', ')}.`;
    if (issue.code === 'invalid_type')
      return `Each ${kind} must be an object such as ${example}; received ${received(issue.input)}.`;
    return undefined;
  };

/** The message for a value that is not a list, or none for an error inside the list. */
function listError(message: string) {
  return (issue: { code?: string; input?: unknown }) =>
    issue.code === 'invalid_type' ? `${message}; received ${received(issue.input)}.` : undefined;
}

/** A value as an error message shows it: JSON where it can, its type otherwise. */
function received(value: unknown): string {
  if (typeof value === 'function') return 'a function';
  if (value === undefined) return 'undefined';
  return JSON.stringify(value) ?? typeof value;
}
const VisualizerDefinitionSchema = z.strictObject(
  {
    name: pluginName,
    schema: zodSchema,
    wholeSet: flag('wholeSet'),
    audio: flag('audio'),
    assets,
    css,
  },
  { error: pluginError('visualizer', ['name', 'schema', 'wholeSet', 'audio', 'assets', 'css']) },
);
const EffectDefinitionSchema = z.strictObject(
  {
    name: pluginName,
    schema: zodSchema,
    routes: z
      .array(z.unknown(), { error: listError('routes must be a list of routes') })
      .optional(),
    layers: flag('layers'),
    travel: flag('travel'),
    assets,
    css,
  },
  {
    error: pluginError('effect', ['name', 'schema', 'routes', 'layers', 'travel', 'assets', 'css']),
  },
);
const optionalText = (message: string) =>
  z.string({ error: (issue) => `${message}; received ${received(issue.input)}.` }).optional();
const blocks = (key: string) =>
  z
    .unknown()
    .refine((value) => typeof value === 'object' && value !== null, {
      error: (issue) =>
        `${key} must be one block such as { name: 'spectrum' } or a list of blocks, as ${key}: in setcast.yaml; received ${received(issue.input)}.`,
    })
    .optional();
const THEME_KEYS = [
  'name',
  'description',
  'css',
  'extends',
  'modulation',
  'visualizer',
  'effects',
  'tracklist',
];
const ThemeDefinitionSchema = z.strictObject(
  {
    name: pluginName,
    description: optionalText('description must be text'),
    css: z.string({
      error: (issue) =>
        `css must be the path of the theme's stylesheet relative to the package root, such as ./theme.css; received ${received(issue.input)}.`,
    }),
    extends: optionalText('extends must name a theme, such as sterile-tech'),
    modulation: z
      .array(z.unknown(), { error: listError('modulation must be a list of routes') })
      .optional(),
    visualizer: blocks('visualizer'),
    effects: blocks('effects'),
    tracklist: z
      .unknown()
      .refine((value) => value === false || (typeof value === 'object' && value !== null), {
        error: (issue) =>
          `tracklist must be counts such as { before: 1, after: 3 }, or false; received ${received(issue.input)}.`,
      })
      .optional(),
  },
  { error: pluginError('theme', THEME_KEYS, '{ name, css }') },
);
const pure = (key: string) =>
  z.custom<(...args: unknown[]) => unknown>((value) => typeof value === 'function', {
    error: (issue) =>
      `${key} must be a function of the file, such as (source) => ${key === 'test' ? "source.text.startsWith('#')" : '[{ at: 0, title }]'}; received ${received(issue.input)}.`,
  });
const ImporterDefinitionSchema = z.strictObject(
  {
    name: pluginName,
    description: optionalText('description must be text'),
    test: pure('test'),
    parse: pure('parse'),
  },
  {
    error: pluginError(
      'importer',
      ['name', 'description', 'test', 'parse'],
      '{ name, test, parse }',
    ),
  },
);
const DEFINITION_KEYS = ['apiVersion', 'visualizers', 'effects', 'themes', 'importers'];
const DefinitionSchema = z.strictObject(
  {
    apiVersion: z.literal(1, {
      error: (issue) => `apiVersion must be 1; received ${received(issue.input)}.`,
    }),
    visualizers: z
      .array(VisualizerDefinitionSchema, { error: listError('visualizers must be a list') })
      .optional(),
    effects: z
      .array(EffectDefinitionSchema, { error: listError('effects must be a list') })
      .optional(),
    themes: z
      .array(ThemeDefinitionSchema, { error: listError('themes must be a list') })
      .optional(),
    importers: z
      .array(ImporterDefinitionSchema, { error: listError('importers must be a list') })
      .optional(),
  },
  {
    error: (issue) => {
      if (issue.code === 'unrecognized_keys')
        return `Unknown key "${issue.keys[0]}". A definition takes: ${DEFINITION_KEYS.join(', ')}.`;
      if (issue.code === 'invalid_type') return 'The default export must be an object.';
      return undefined;
    },
  },
);

function checkDefinition(definition: unknown, name: string): PackageDefinition {
  requireListForm(definition, name);
  const parsed = DefinitionSchema.safeParse(definition);
  if (!parsed.success) {
    const issue = zodIssues(parsed.error)[0]!;
    const at = issue.path ? `${issue.path}: ` : '';
    throw new SetcastError(
      `Plugin "${name}" has an invalid /setcast default export: ${at}${issue.message}`,
      'Export { apiVersion: 1, visualizers: [{ name, schema }], effects: [{ name, schema }], themes: [{ name, css }], importers: [{ name, test, parse }] } with every list optional, building schemas with the zod peer (see docs/plugins.md#the-definition).',
    );
  }
  const { visualizers = [], effects = [], themes = [], importers = [] } = parsed.data;
  if (visualizers.length + effects.length + themes.length + importers.length === 0)
    throw new SetcastError(
      `Plugin "${name}" provides no plugins: its /setcast default export has no visualizers, effects, themes or importers.`,
      'List at least one plugin, such as effects: [{ name: "leak", schema }] or themes: [{ name: "foundry", css: "./theme.css" }].',
    );
  return parsed.data as PackageDefinition;
}

const SINGLE_FORM_KEYS = ['visualizer', 'effect', 'assets'];

/** The single-plugin form of earlier development builds, reported with its rewrite. */
function requireListForm(definition: unknown, name: string) {
  if (typeof definition !== 'object' || definition === null) return;
  const present = SINGLE_FORM_KEYS.filter((key) => key in definition);
  if (!present.length) return;
  const message = `Plugin "${name}" uses the single-plugin definition form (${present.join(', ')} at the top level), which Setcast no longer reads.`;
  if ('visualizers' in definition || 'effects' in definition)
    throw new SetcastError(
      message,
      `Remove the top-level ${present.join(' and ')}. Put each plugin in visualizers or effects, and give a plugin that has media its own assets list, such as { name: 'logo-pulse', schema, assets: ['logo'] }.`,
    );
  throw new SetcastError(
    message,
    `List plugins per kind and move assets into the plugin:\n${listFormRewrite(definition as Record<string, unknown>)}`,
  );
}

/**
 * The same definition in the list form. Values JSON can show are kept; others, such as a schema,
 * become a placeholder comment, because their source cannot be recovered at runtime.
 */
function listFormRewrite(definition: Record<string, unknown>): string {
  const kind = 'effect' in definition ? 'effects' : 'visualizers';
  const plugin = { ...((definition.effect ?? definition.visualizer ?? {}) as object) };
  const entries = Object.entries(plugin);
  if ('assets' in definition) entries.push(['assets', definition.assets]);
  const members = entries.map(([key, value]) => `${key}: ${sourceOf(key, value)}`);
  return `export default {\n  apiVersion: 1,\n  ${kind}: [{ ${members.join(', ')} }],\n};`;
}

function sourceOf(key: string, value: unknown): string {
  if (isPlainJson(value)) return JSON.stringify(value);
  return `/* your ${key} */`;
}

/** Whether JSON shows `value` faithfully: arrays and plain objects of JSON values only, no cycles. */
function isPlainJson(value: unknown, enclosing: readonly object[] = []): boolean {
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return true;
  if (typeof value !== 'object' || enclosing.includes(value)) return false;
  const inside = [...enclosing, value];
  if (Array.isArray(value)) return value.every((member) => isPlainJson(member, inside));
  if (Object.getPrototypeOf(value) !== Object.prototype) return false;
  return Object.values(value).every((member) => isPlainJson(member, inside));
}

/**
 * Checks a plugin's `css`: a regular `.css` file inside the package, without @import or
 * !important. A theme's stylesheet passes the same checks; it is composed into the scene's CSS
 * instead of being layered.
 */
export async function pluginStylesheet(
  located: Pick<LocatedPackage, 'name' | 'root'>,
  plugin: { name: string; css?: string },
  kind: 'plugin' | 'theme' = 'plugin',
): Promise<string | null> {
  if (plugin.css === undefined) return null;
  const owner = kind === 'theme' ? `theme ${plugin.name}` : plugin.name;
  const label = `Plugin "${located.name}" gives ${owner} the stylesheet ${JSON.stringify(plugin.css)}`;
  const file = resolve(located.root, plugin.css);
  if (isAbsolute(plugin.css) || !insidePackage(located.root, file))
    throw new SetcastError(
      `${label}, which is outside the package.`,
      'Point css at a file inside the package, relative to its root, such as ./pulse.css.',
    );
  if (extname(file) !== '.css')
    throw new SetcastError(`${label}, which is not a .css file.`, 'Name a .css stylesheet.');
  const text = await readPackageFile(file);
  if (text === null)
    throw new SetcastError(
      `${label}, which does not exist (expected a file at ${file}).`,
      'Create the stylesheet or correct the css path.',
    );
  if (!insidePackage(located.root, await realpath(file)))
    throw new SetcastError(
      `${label}, which links to a file outside the package.`,
      'Ship the stylesheet as a regular file inside the package, outside node_modules.',
    );
  const forbidden = stylesheetViolation(text);
  if (forbidden)
    throw new SetcastError(
      `${label}, which contains ${forbidden}.`,
      forbiddenHints[kind][forbidden],
    );
  await requireStylesheetAssets(located.root, file, text, label);
  return file;
}

/**
 * Whether `file` lies inside the package directory `root`, outside its `node_modules`: Setcast
 * hashes everything else in the package, so a change there invalidates stored work.
 */
function insidePackage(root: string, file: string): boolean {
  const inside = relative(root, file);
  if (!inside || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside))
    return false;
  return !inside.split(sep).includes('node_modules');
}

async function readPackageFile(file: string): Promise<string | null> {
  return readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'EISDIR' || error.code === 'ENOTDIR') return null;
    throw error;
  });
}

/** Each relative `url()` of the stylesheet names an existing file inside the package. */
async function requireStylesheetAssets(root: string, file: string, css: string, label: string) {
  for (const { reference, path } of cssAssets(file, css)) {
    const real = await realpath(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
      throw error;
    });
    if (!real)
      throw new SetcastError(
        `${label}, which references url(${reference}), a file that does not exist (expected at ${path}).`,
        'url() paths are relative to the stylesheet. Add the file to the package or correct the path.',
      );
    if (!insidePackage(root, real))
      throw new SetcastError(
        `${label}, which references url(${reference}) outside the package (${real}).`,
        'Keep fonts and images a plugin stylesheet uses inside the package, outside node_modules.',
      );
    if (!(await stat(real)).isFile())
      throw new SetcastError(
        `${label}, which references url(${reference}), a directory rather than a file (${real}).`,
        'Point url() at a font or image file inside the package.',
      );
  }
}

const forbiddenHints: Record<'plugin' | 'theme', Record<string, string>> = {
  plugin: {
    '@import':
      'Setcast wraps a plugin stylesheet in @layer fallback, where @import cannot work. Copy the imported rules into the stylesheet.',
    '!important':
      'An important declaration in a layer would beat the theme and project rules that must win over plugin CSS. Remove !important; raise specificity or set the property inline instead.',
  },
  theme: {
    '@import':
      "Setcast places a theme's stylesheet after base.css in one composed stylesheet, where @import cannot load. Copy the imported rules into the stylesheet.",
    '!important':
      "An important declaration in a theme would beat the project's css: file, which must win over the theme. Remove !important; raise specificity instead.",
  },
};

/**
 * `@import` or `!important` outside comments, in any spelling CSS accepts, or null. Strings count,
 * and CSS escapes such as `\69` are decoded first, so `!\69mportant` is found too.
 */
export function stylesheetViolation(css: string): '@import' | '!important' | null {
  const code = decodeEscapes(withoutComments(css.replace(/\r\n?|\f/g, '\n')));
  if (/@import\b/i.test(code)) return '@import';
  if (/!\s*important\b/i.test(code)) return '!important';
  return null;
}

/** The stylesheet without its comments; comment-like text inside a string stays. */
function withoutComments(css: string): string {
  let code = '';
  let quote: string | null = null;
  for (let index = 0; index < css.length; index++) {
    const character = css[index]!;
    if (quote) {
      code += character;
      if (character === '\\') code += css[++index] ?? '';
      else if (character === quote) quote = null;
    } else if (character === '/' && css[index + 1] === '*') {
      const end = css.indexOf('*/', index + 2);
      index = end === -1 ? css.length : end + 1;
    } else if (character === '\\') {
      code += character + (css[++index] ?? '');
    } else {
      if (character === '"' || character === "'") quote = character;
      code += character;
    }
  }
  return code;
}

/** CSS escapes decoded: up to six hex digits and one optional space, or one escaped character. */
function decodeEscapes(css: string): string {
  return css.replace(/\\(?:([0-9a-fA-F]{1,6})\s?|([^\n0-9a-fA-F]))/g, (_, hex, character) => {
    if (!hex) return character;
    const point = Number.parseInt(hex, 16);
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '\ufffd';
  });
}

/** A plugin stylesheet as the browser applies it: url()s inlined, inside `@layer fallback`. */
export async function layeredStylesheet(file: string): Promise<string> {
  return `@layer fallback {\n${await loadCss(file)}\n}`;
}
