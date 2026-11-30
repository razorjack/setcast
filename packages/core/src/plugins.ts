import { z } from 'zod';
import type { VisualizerSpec, VisualizerConfig } from './visualizers.ts';
import type { EffectConfig } from './effects.ts';
import type { ModRouteInput } from './modulation.ts';

const packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const packageError =
  'plugins entries must be installed npm package names, such as setcast-viz-example. Remove paths, URLs and version suffixes.';
export const PluginsSchema = z
  .array(z.string({ error: packageError }).regex(packageName, { error: packageError }), {
    error: 'plugins must be a list of installed npm package names.',
  })
  .refine((names) => new Set(names).size === names.length, {
    error: 'plugins contains a repeated package. List each package once.',
  });

/** The default export of a visualizer package's isomorphic /setcast entry. */
export interface VisualizerPlugin {
  apiVersion: 1;
  visualizer: VisualizerSpec;
  /** Top-level config fields containing optional project-relative media paths. */
  assets?: string[];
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
}

/** The default export of an effect package's isomorphic /setcast entry. */
export interface EffectPlugin {
  apiVersion: 1;
  effect: EffectDefinition;
  /** Top-level config fields containing optional project-relative media paths. */
  assets?: string[];
}

export type SetcastPlugin = VisualizerPlugin | EffectPlugin;

interface ResolvedPackage {
  package: string;
  version: string;
  digest: string;
  /** Directory from which to resolve the installed package, relative to the project. */
  resolveFrom: string;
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
