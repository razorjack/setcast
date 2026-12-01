import { z } from 'zod';
import type { VisualizerSpec, VisualizerConfig, VisualizerInput } from './visualizers.ts';
import type { EffectConfig, EffectInput } from './effects.ts';
import type { ModRouteInput } from './modulation.ts';
import type { TracklistCountsInput } from './mix/tracklist.ts';
import type { Importer } from './importers/importer.ts';

const packageName = /^(?:@[a-z0-9-][a-z0-9._-]*\/[a-z0-9_-][a-z0-9._-]*|[a-z0-9-][a-z0-9._-]*)$/;
const packagePath = /^\.\.?\/[^\\]*$/;

/**
 * npm's rules for new package names: lowercase and URL-safe without ~'!()*, at most 214
 * characters, not starting with . or _ (a scoped package's own name may start with _), and not a
 * reserved name.
 */
export function validPackageName(name: string): boolean {
  if (name.length > 214 || !packageName.test(name)) return false;
  return name !== 'node_modules' && name !== 'favicon.ico';
}

/** Whether a `plugins:` entry is a path to a local package directory rather than a package name. */
export const isPackagePath = (entry: string): boolean =>
  entry.startsWith('./') || entry.startsWith('../');

const entryError = (input: unknown) =>
  `plugins entry ${JSON.stringify(input) ?? String(input)} is neither an installed package name nor a local package path. Write a package name such as setcast-fx-leak, or a path to a local package directory that starts with ./ or ../ and uses forward slashes, such as ./plugins/leak. Absolute paths, ~, backslashes, URLs and name@version are not accepted.`;

const PluginEntrySchema = z
  .string({ error: (issue) => entryError(issue.input) })
  .refine((entry) => validPackageName(entry) || packagePath.test(entry), {
    error: (issue) => entryError(issue.input),
  });

export const PluginsSchema = z
  .array(PluginEntrySchema, {
    error:
      'plugins must be a list of installed package names or ./ and ../ paths to local package directories.',
  })
  .superRefine((entries, context) => {
    const repeated = entries.find((entry, index) => entries.indexOf(entry) !== index);
    if (repeated !== undefined)
      context.addIssue({
        code: 'custom',
        message: `plugins lists ${JSON.stringify(repeated)} more than once. List each package once.`,
      });
  });

/** A visualizer as its package defines it. */
export interface VisualizerDefinition extends VisualizerSpec {
  /** Top-level config fields containing optional project-relative media paths. */
  assets?: string[];
  /** A stylesheet relative to the package root, applied while a scene draws the visualizer. */
  css?: string;
}

/** An effect as its package defines it; `effectPluginSpec` checks it and fills the defaults. */
export interface EffectDefinition {
  name: string;
  /** Parses an `effects:` entry; `{ name }` alone must parse with an `amount` from 0 to 1. */
  schema: z.ZodType;
  /** Default routes on `fx-<name>` and `fx-<name>-<reaction>`, with defaults omitted. */
  routes?: ModRouteInput[];
  /** Draws `Under` or `Over` layers, which a transparent output omits. */
  layers?: boolean;
  /** Reads `project.travel`, which recorded commands then read from the whole set first. */
  travel?: boolean;
  /** Top-level config fields containing optional project-relative media paths. */
  assets?: string[];
  /** A stylesheet relative to the package root, applied while a scene draws the effect. */
  css?: string;
}

/** A theme as its package defines it; projects use it by name, like a built-in theme. */
export interface ThemeDefinition {
  name: string;
  /** One line on how the theme looks, shown beside its name in the player. */
  description?: string;
  /** The theme's stylesheet, relative to the package root. */
  css: string;
  /** A built-in theme or a theme of any package the project lists. */
  extends?: string;
  /** Default routes, as in `modulation:`, after the parent's. */
  modulation?: ModRouteInput[];
  /** Drawn when the project has no `visualizer:` key; otherwise the parent's default applies. */
  visualizer?: VisualizerInput | VisualizerInput[];
  /** Applied when the project has no `effects:` key; otherwise the parent's default applies. */
  effects?: EffectInput | EffectInput[];
  /** Tracklist counts when the project has no `tracklist:` key; `false` turns a parent's off. */
  tracklist?: TracklistCountsInput | false;
}

/**
 * A tracklist importer as its package defines it: `test` and `parse` are pure functions of the
 * file, run in Node from the isomorphic entry.
 */
export type ImporterDefinition = Importer;

/** The default export of a plugin package's isomorphic `./setcast` entry. */
export interface PackageDefinition {
  apiVersion: 1;
  visualizers?: VisualizerDefinition[];
  effects?: EffectDefinition[];
  themes?: ThemeDefinition[];
  importers?: ImporterDefinition[];
}

interface ResolvedPackage {
  package: string;
  version: string;
  digest: string;
  /** Directory of the configuration file that listed the package, relative to the project. */
  resolveFrom: string;
  /** The `plugins:` entry as listed: a package name, or a path relative to `resolveFrom`. */
  entry: string;
  name: string;
  assets: string[];
}

export interface ResolvedVisualizerPlugin extends ResolvedPackage {
  kind: 'visualizer';
  wholeSet: boolean;
  audio: boolean;
}

export interface ResolvedEffectPlugin extends ResolvedPackage {
  kind: 'effect';
  layers: boolean;
  travel: boolean;
}

/** One visualizer or effect of a package that a scene loaded; the browser bundle imports it. */
export type ResolvedPlugin = ResolvedVisualizerPlugin | ResolvedEffectPlugin;

type PluginKind = ResolvedPlugin['kind'];
type PluginOf<Kind extends PluginKind> = Extract<ResolvedPlugin, { kind: Kind }>;

/** The package of `scene` that provides the visualizer or effect `name`, if one does. */
export function findPlugin<Kind extends PluginKind>(
  scene: { plugins?: readonly ResolvedPlugin[] },
  kind: Kind,
  name: string,
): PluginOf<Kind> | undefined {
  return scene.plugins?.find(
    (plugin): plugin is PluginOf<Kind> => plugin.kind === kind && plugin.name === name,
  );
}

type PluginScene = {
  plugins?: readonly ResolvedPlugin[];
  visualizers: VisualizerConfig[];
  effects?: EffectConfig[];
};

/** One declared media field of a configured package visualizer or effect. */
export interface PluginAsset {
  config: Record<string, unknown>;
  field: string;
  /** Where the value sits in the YAML, such as `effects[1].image`. */
  path: string;
  kind: PluginKind;
  /** The block's position in `visualizer:` or `effects:`. */
  index: number;
  value: unknown;
}

export function pluginAssets(scene: PluginScene): PluginAsset[] {
  if (!scene.plugins?.length) return [];
  return [
    ...blockAssets(scene, 'visualizer', scene.visualizers),
    ...blockAssets(scene, 'effect', scene.effects ?? []),
  ];
}

function blockAssets(
  scene: PluginScene,
  kind: PluginKind,
  configs: readonly (VisualizerConfig | EffectConfig)[],
): PluginAsset[] {
  const key = kind === 'visualizer' ? 'visualizer' : 'effects';
  return configs.flatMap((config, index) =>
    (findPlugin(scene, kind, config.name)?.assets ?? []).map((field) => ({
      config,
      field,
      path: `${key}[${index}].${field}`,
      kind,
      index,
      value: config[field],
    })),
  );
}
