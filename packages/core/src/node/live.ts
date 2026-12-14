import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ConfigError, SetcastError, zodIssues } from '../errors.ts';
import { LiveConfigSchema, type LiveConfig } from '../live/live-config.ts';
import { parseSource, type ModRoute } from '../modulation.ts';
import { readCueKind } from '../live/cues.ts';
import type { Theme } from '../theme.ts';
import type { ResolvedLiveProject } from '../project.ts';
import type { EffectPackages } from './plugins.ts';
import type { VisualizerSpec } from '../visualizers.ts';
import type { Registry } from '../registry.ts';
import {
  brandingWarnings,
  requirePluginAssets,
  requireThemeImage,
  composeCss,
  parseConfigYaml,
  readConfigText,
  THEME_OPTION,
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
  const themeSource = options.theme === undefined ? LIVE_CONFIG : THEME_OPTION;
  const theme = await resolveTheme(options.theme ?? config.theme, root, themes, themeSource);
  requireThemeImage(theme, config);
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
  const uncarried = new Map<string, string>();
  for (const route of config.modulation) {
    const problem = route.scope === 'play' ? null : uncarriedKind(route);
    if (problem) uncarried.set(route.source, problem);
  }
  const resting = config.modulation.filter(
    (route) => !reactsLive(route) && !uncarried.has(route.source),
  );
  if (resting.length) {
    const sources = [...new Set(resting.map(describeRoute))].join(', ');
    warnings.push(
      `Live routes on ${sources} stay at their resting values. A live session has no plays, so scope: play routes rest; its cues are moments without an end or a known next one, so until: sources and in:<namespace>:<name> spans rest. Drive live routes from audio, tempo, controls, since:<cue kind> (a built-in cue or a namespaced kind such as vj:strobe) or in:<section>.`,
    );
  }
  for (const [source, problem] of uncarried)
    warnings.push(
      `Live route on ${source} stays at its resting value, because no cue can have that kind. ${problem}`,
    );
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
 * Whether a live route can move. A live session has no plays, and its cues have no end and no known
 * next one, so play routes, `until:` sources and namespaced spans rest. Cues set the sections and
 * `since:` history; the operator fires them, built-in or namespaced, from the panel, a MIDI mapping
 * that may live only in the browser's profile, or a later external source, so live.yaml cannot
 * prove that a kind is never fired. Controls come from the panel or MIDI likewise.
 */
function reactsLive(route: ModRoute): boolean {
  if (route.scope === 'play') return false;
  const source = parseSource(route.source);
  if (source.kind === 'timeline') return source.direction === 'since' && !uncarriedKind(route);
  return source.kind !== 'span';
}

/** Why no cue can have the kind of a `since:` route (`since:note`, `since:drop:x`), or null. */
function uncarriedKind(route: ModRoute): string | null {
  const source = parseSource(route.source);
  if (source.kind !== 'timeline' || source.direction !== 'since') return null;
  const read = readCueKind(source.annotation);
  return 'problem' in read ? read.problem : null;
}

const describeRoute = (route: ModRoute) =>
  route.scope === 'play' ? `${route.source} (scope: play)` : route.source;

/** live.yaml in `dir`, validated; a missing file gives the defaults that `setcast live` uses. */
export async function readLiveConfig(dir: string): Promise<LiveConfig> {
  const root = resolve(dir);
  await requireDirectory(root);
  return readLiveFile(root);
}

async function readLiveFile(root: string): Promise<LiveConfig> {
  const text = await readConfigText(root, LIVE_CONFIG);
  if (text === null) return LiveConfigSchema.parse({});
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
