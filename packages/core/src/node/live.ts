import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ConfigError, SetcastError, zodIssues } from '../errors.ts';
import { LiveConfigSchema, type LiveConfig } from '../live/live-config.ts';
import { isAudioSource, parseSource, type ModRoute } from '../modulation.ts';
import type { Theme } from '../theme.ts';
import type { ResolvedLiveProject } from '../project.ts';
import type { EffectPackages } from './plugins.ts';
import type { VisualizerSpec } from '../visualizers.ts';
import type { Registry } from '../registry.ts';
import {
  brandingWarnings,
  requirePluginAssets,
  composeCss,
  parseConfigYaml,
  requireFile,
  resolveTheme,
  resolveEffects,
  resolveVisualizers,
  resolveAppearance,
  loadConfigPlugins,
  type LoadOptions,
  type PackageThemeListing,
  type SceneDrawing,
} from './project.ts';

const LIVE_CONFIG = 'live.yaml';

export interface LoadedLiveProject {
  dir: string;
  project: ResolvedLiveProject;
  /** The themes of the live project's plugin packages, which it can name beside the built-ins. */
  packageThemes: PackageThemeListing[];
  warnings: string[];
}

export interface LiveLoadOptions extends Pick<
  LoadOptions,
  'themes' | 'theme' | 'effects' | 'dependencies'
> {
  /** The root's packages whose effects a viewer switched on for every recorded scene. */
  effectPackages?: EffectPackages;
}

/** Missing live.yaml uses defaults; an existing file is always validated. No audio is probed. */
export async function loadLiveProject(
  dir: string,
  options: LiveLoadOptions = {},
): Promise<LoadedLiveProject> {
  const root = resolve(dir);
  await requireDirectory(root);
  const config = await readLiveFile(root);
  const { plugins, catalogs, themes, packageThemes } = await loadConfigPlugins(
    root,
    config.plugins,
    options.themes ?? {},
    options,
  );
  await requireSequencePresets(root, config);
  const theme = await resolveTheme(options.theme ?? config.theme, root, themes, LIVE_CONFIG);
  if (config.background) await requireFile(root, config.background, 'background', LIVE_CONFIG);
  if (config.branding?.logo)
    await requireFile(root, config.branding.logo, 'branding.logo', LIVE_CONFIG);
  const css = config.css ? await requireFile(root, config.css, 'css', LIVE_CONFIG) : null;
  const selected = resolveLiveVisualizers(config, theme, catalogs.visualizers);
  const warnings: string[] = [];
  const available = selected.filter((entry) => !catalogs.visualizers.get(entry.name).wholeSet);
  if (available.length !== selected.length) {
    warnings.push(
      'Whole-set visualizers are omitted live because the performance has no known endpoint.',
    );
  }
  const project = resolveLiveProject(config, theme, {
    css: await composeCss(theme, css),
    visualizers: available,
    effects: liveYaml(() =>
      resolveEffects(config.effects, theme, options.effects, catalogs.effects),
    ),
    effectCatalog: catalogs.effects,
  });
  if (plugins.length) project.plugins = plugins;
  await requirePluginAssets(root, project, options.dependencies, LIVE_CONFIG);
  warnings.push(...liveWarnings(project, config));
  warnings.push(...(await brandingWarnings(root, config.branding, config.output, LIVE_CONFIG)));
  return { dir: root, project, packageThemes, warnings };
}

async function requireSequencePresets(root: string, config: LiveConfig) {
  for (const [index, scene] of (config.sequence?.scenes ?? []).entries())
    await requireFile(
      root,
      `${scene.preset}/live.yaml`,
      `sequence.scenes[${index}].preset`,
      LIVE_CONFIG,
    );
}

function resolveLiveProject(
  config: LiveConfig,
  theme: Theme,
  drawing: SceneDrawing,
): ResolvedLiveProject {
  return {
    ...resolveAppearance(config, theme, drawing),
    audio: null,
    mix: null,
    clockOffset: 0,
    clockTotal: null,
    ...config.output,
    presentation: 'playlist',
    envelope: null,
    travel: null,
    panel: null,
    tracklist: null,
    performance: config.performance,
    live: {
      input: config.input,
      clock: config.clock,
      sequence: config.sequence,
      projection: config.projection,
      testPattern: config.testPattern,
      beatTracking: config.beatTracking,
      midi: config.midi,
    },
  };
}

function resolveLiveVisualizers(
  config: LiveConfig,
  theme: Theme,
  catalog: Registry<VisualizerSpec>,
) {
  return liveYaml(() => resolveVisualizers(config.visualizer, theme, catalog));
}

/** Reports a block's issues against live.yaml rather than setcast.yaml. */
function liveYaml<T>(resolve: () => T): T {
  try {
    return resolve();
  } catch (error) {
    if (error instanceof ConfigError) throw new ConfigError(LIVE_CONFIG, error.issues);
    throw error;
  }
}

function liveWarnings(project: ResolvedLiveProject, config: LiveConfig): string[] {
  const warnings: string[] = [];
  if (config.modulation.some((route) => !reactsLive(route))) {
    warnings.push(
      'Live input has no tracks or annotations. Unconditional audio, manual tempo and control routes can react; other routes stay at their resting values.',
    );
  }
  if (
    !project.bpm &&
    config.modulation.some((route) => parseSource(route.source).kind === 'tempo')
  ) {
    warnings.push(
      'Live beat/bar routes rest until tempo is set. Add bpm: to live.yaml or use the Tempo controls.',
    );
  }
  if (/var\(\s*--travel-/.test(project.css)) {
    warnings.push(
      'This CSS uses --travel-* from whole-set analysis. Live input does not provide those variables; add CSS fallbacks.',
    );
  }
  return warnings;
}

/**
 * Live input has no plays, sections or annotations, so only unconditional audio, tempo and control
 * routes move. The operator sets a control from the panel or MIDI, so a control route needs nothing
 * else in live.yaml.
 */
function reactsLive(route: ModRoute): boolean {
  if (route.scope === 'play' || route.when) return false;
  const source = parseSource(route.source);
  return isAudioSource(source) || source.kind === 'tempo' || source.kind === 'control';
}

/** live.yaml in `dir`, validated; a missing file gives the defaults that `setcast live` uses. */
export async function readLiveConfig(dir: string): Promise<LiveConfig> {
  const root = resolve(dir);
  await requireDirectory(root);
  return readLiveFile(root);
}

async function readLiveFile(root: string): Promise<LiveConfig> {
  let text: string;
  try {
    text = await readFile(join(root, LIVE_CONFIG), 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return LiveConfigSchema.parse({});
    }
    throw error;
  }
  const parsed = LiveConfigSchema.safeParse(parseConfigYaml(text, LIVE_CONFIG) ?? {});
  if (!parsed.success) throw new ConfigError(LIVE_CONFIG, zodIssues(parsed.error));
  return parsed.data;
}

async function requireDirectory(root: string) {
  try {
    if ((await stat(root)).isDirectory()) return;
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  throw new SetcastError(
    `Live project directory does not exist or is not a directory: ${root}`,
    'Choose an existing directory for live.yaml and your artwork, or omit dir to use the current directory.',
  );
}
