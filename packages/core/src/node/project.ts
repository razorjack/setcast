import {
  builtInCatalogs,
  loadPlugins,
  projectPlugins,
  type PackageTheme,
  type PluginCatalogs,
  type PluginLoadOptions,
} from './plugins.ts';
import { pluginAssets, type ResolvedPlugin } from '../plugins.ts';
import { access, readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml, YAMLParseError } from 'yaml';
import { ProjectConfigSchema, type ProjectConfig, type ProjectConfigInput } from '../config.ts';
import { backgroundWarnings, hasImageBackground } from '../background.ts';
import { isVideoFile } from '../export/file-types.ts';
import { logoEnlargement, type Announcement, type Branding } from '../branding.ts';
import { ConfigError, SetcastError, describeValue, zodIssues } from '../errors.ts';
import { CONFIG_FILE, requireConfigName } from '../config-file.ts';
import { compileMix, mixWarnings } from '../mix/mix.ts';
import { Timeline } from '../mix/timeline.ts';
import type { Annotation } from '../mix/mix-schema.ts';
import {
  ModPatchSchema,
  isAudioSource,
  parseSource,
  type ModRoute,
  type ParsedSource,
} from '../modulation.ts';
import type { ResolvedProject, SceneAppearance } from '../project.ts';
import type { Theme } from '../theme.ts';
import {
  TracklistCountsSchema,
  resolveTracklist,
  type TracklistInput,
  type TracklistCounts,
} from '../mix/tracklist.ts';
import { resolveVisualizerConfigs, type VisualizerConfig } from '../visualizers.ts';
import {
  effectRoutes,
  effectTraits,
  resolveEffectConfigs,
  selectEffects,
  type EffectConfig,
  type EffectSpec,
} from '../effects.ts';
import type { Registry } from '../registry.ts';
import { loadCss } from './css.ts';
import { themeCatalog, themeLabel, themeStylesheet, type ThemeCatalog } from './themes.ts';
import { readImageSize } from './image-size.ts';
import { loadScenes } from './scenes.ts';
import { toSeconds } from '../time.ts';

export { CONFIG_FILE } from '../config-file.ts';
/** The label under which issues of a configuration passed as an object are reported. */
export const CONFIG_OBJECT = 'config';
/** Where a theme that replaces the configuration's `theme:` was named, as errors say it. */
export const THEME_OPTION = 'the theme option';
const BASE_CSS = fileURLToPath(new URL('../../css/base.css', import.meta.url));

export interface LoadedProject {
  dir: string;
  /** The configuration file read, by name in `dir`, or null for a project loaded from `config`. */
  configFile: string | null;
  config: ProjectConfig;
  project: ResolvedProject;
  /** The themes of the project's plugin packages, which it can name beside the built-ins. */
  packageThemes: PackageThemeListing[];
  warnings: string[];
}

/** A package theme as a theme menu lists it. */
export interface PackageThemeListing {
  name: string;
  description?: string;
  package: string;
}

export interface LoadOptions {
  /** Receives every input path, including missing inputs, for preview reloads. */
  dependencies?: Set<string>;
  /** Caller-owned audio probe, called before finite timeline normalization. */
  probeDuration: (audio: string, root: string) => Promise<number>;
  /**
   * Built-in themes by name. The themes of the project's plugin packages are added to them, and
   * `theme: ./x.css` paths work without any table.
   */
  themes?: Record<string, Theme>;
  /** A theme to use instead of the one `setcast.yaml` names, such as the CLI's `--theme`. */
  theme?: string;
  /**
   * The names of the effects to apply instead of the project's selection, as a viewer toggles them
   * in the player, in the project and each recorded scene. Effects the project, a scene or a theme
   * configures keep their parameters (`selectEffects`).
   */
  effects?: readonly string[];
  /**
   * The configuration file to read instead of `setcast.yaml`: the name of a `.yaml` or `.yml` file
   * in the project directory, without a directory part. Excludes `config`.
   */
  configFile?: string;
  /**
   * A configuration in authoring form to use instead of a file, validated by the same schema and
   * reported under the label `config`. Its paths and plugin entries resolve from the project
   * directory. Excludes `configFile`.
   */
  config?: unknown;
}

export async function loadProject(dir: string, options: LoadOptions): Promise<LoadedProject> {
  const root = resolve(dir);
  const source = configSource(options);
  try {
    return await loadFrom(root, source, options);
  } catch (error) {
    throw reportedAgainst(error, source.label);
  }
}

/** Where a project's configuration comes from: a file in the project directory, or an object. */
type ConfigSource = { label: string; file: string | null; config?: unknown };

function configSource({ configFile, config }: LoadOptions): ConfigSource {
  if (configFile !== undefined && config !== undefined)
    throw new TypeError(
      'loadProject() received both configFile and config. Pass configFile to read a file in the project directory, or config to use an object, not both.',
    );
  if (config !== undefined) return { label: CONFIG_OBJECT, file: null, config };
  const file = configFile === undefined ? CONFIG_FILE : requireConfigName(configFile);
  return { label: file, file };
}

/**
 * Pure resolution (visualizer and effect blocks, the mix) reports its issues against
 * `setcast.yaml`; the user reads them against the configuration actually loaded.
 */
export function reportedAgainst(error: unknown, label: string): unknown {
  if (!(error instanceof ConfigError) || error.file !== CONFIG_FILE || label === CONFIG_FILE)
    return error;
  return new ConfigError(label, error.issues);
}

async function loadFrom(
  root: string,
  source: ConfigSource,
  {
    themes = {},
    theme: themeOverride,
    effects: effectsOverride,
    probeDuration,
    dependencies = new Set<string>(),
  }: LoadOptions,
): Promise<LoadedProject> {
  if (source.file) dependencies.add(join(root, source.file));
  const { config, input } = await readProjectConfig(root, source);
  const packages = await loadConfigPlugins(root, config.plugins, themes, { dependencies });
  const { plugins, catalogs, packageThemes } = packages;
  const themeName = themeOverride ?? config.theme;
  trackDependencies(root, config, themeName, dependencies);
  const themeSource = themeOverride === undefined ? source.label : THEME_OPTION;
  const theme = await resolveTheme(themeName, root, packages.themes, themeSource);

  requireThemeImage(theme, config);
  await requireAssets(root, config, source.label);
  const mix = compileMix(config, await probeDuration(config.audio, root));
  requireAnnouncements(config.announcements, toSeconds(mix.duration));
  const userCssFile = config.css ? await requireFile(root, config.css, 'css', source.label) : null;

  const project = resolveProject(config, theme, mix, {
    css: await composeCss(theme, userCssFile, dependencies),
    catalogs,
    effects: effectsOverride,
  });
  if (plugins.length) project.plugins = plugins;
  await requirePluginAssets(root, project, dependencies, source.label);
  if (config.scenes && themeOverride === undefined)
    project.scenes = await loadScenes(root, config, toSeconds(mix.duration), {
      themes,
      dependencies,
      effects: effectsOverride,
      effectPackages: { from: root, entries: selectedEffectPackages(plugins, effectsOverride) },
    });
  projectPlugins(project);
  return {
    dir: root,
    configFile: source.file,
    config,
    project,
    packageThemes,
    warnings: await loadWarnings(root, project, { config, input, label: source.label }),
  };
}

export function requireThemeImage(
  theme: Theme,
  config: { background?: string; plays?: readonly { background?: string }[] },
) {
  if (theme.requiresImage && !hasImageBackground(config.background, config.plays)) {
    throw new SetcastError(
      `${themeLabel(theme)} requires a still image background.`,
      'Set background to an image file and use images for any per-play backgrounds.',
    );
  }
}

async function loadWarnings(
  root: string,
  project: ResolvedProject,
  { config, input, label }: { config: ProjectConfig; input: ProjectConfigInput; label: string },
): Promise<string[]> {
  return [
    ...projectWarnings(project, input),
    ...mixWarnings(project.mix),
    ...(await artWarnings(root, config)),
    ...(await brandingWarnings(root, config.branding, config.output, label)),
  ];
}

/**
 * The packages one configuration file lists: their catalogs and plugin records, and every theme the
 * configuration can name, the built-ins first.
 */
export async function loadConfigPlugins(
  root: string,
  entries: readonly string[] | undefined,
  builtInThemes: Record<string, Theme>,
  options: { dependencies?: Set<string> } & PluginLoadOptions,
) {
  const loaded = await loadPlugins(root, entries, options.dependencies, options);
  const catalogs: PluginCatalogs = { visualizers: loaded.visualizers, effects: loaded.effects };
  return {
    plugins: loaded.plugins,
    catalogs,
    themes: themeCatalog(builtInThemes, loaded.themes),
    packageThemes: themeListings(loaded.themes),
  };
}

function themeListings(themes: readonly PackageTheme[]): PackageThemeListing[] {
  return themes.map(({ package: packageName, definition: { name, description } }) => ({
    name,
    description,
    package: packageName,
  }));
}

function resolveProject(
  config: ProjectConfig,
  theme: Theme,
  mix: ResolvedProject['mix'],
  {
    css,
    catalogs,
    effects,
  }: { css: string; catalogs: PluginCatalogs; effects?: readonly string[] },
): ResolvedProject {
  let presentation = config.presentation.mode;
  if (presentation === 'auto') presentation = new Timeline(mix).overlaps ? 'dj' : 'playlist';
  const project: ResolvedProject = {
    ...resolveAppearance(config, theme, {
      css,
      visualizers: resolveVisualizers(config.visualizer, theme, catalogs.visualizers),
      effects: resolveEffects(config.effects, theme, effects, catalogs.effects),
      effectCatalog: catalogs.effects,
    }),
    clockOffset: config.clockOffset,
    clockTotal: config.clockTotal ?? null,
    audio: config.audio,
    width: config.output.width,
    height: config.output.height,
    fps: config.output.fps,
    mix,
    presentation,
    envelope: null,
    travel: null,
    panel: config.panel === false ? null : config.panel,
    tracklist: resolveProjectTracklist(config.tracklist, theme),
    announcements: config.announcements,
    performance: config.performance,
    automation: config.automation,
  };
  if (config.output.transparent) project.transparent = true;
  return project;
}

type AppearanceSettings = Pick<
  ProjectConfig,
  'title' | 'background' | 'backgroundFit' | 'modulation' | 'bpm' | 'beatOffset' | 'branding'
>;

/** What a scene draws, resolved from its YAML and its theme. */
export interface SceneDrawing {
  css: string;
  visualizers: VisualizerConfig[];
  effects: EffectConfig[];
  /** The scene's effect catalog, which holds the effects' default routes. */
  effectCatalog: Registry<EffectSpec>;
}

/**
 * The entries of the root's packages that provide an effect a viewer switched on. Recorded scenes
 * load their effects beside their own plugins, so a selection that applies to every scene can name
 * a package effect.
 */
function selectedEffectPackages(
  plugins: readonly ResolvedPlugin[],
  selected: readonly string[] | undefined,
): string[] {
  if (!selected) return [];
  const chosen = plugins.filter(
    (plugin) => plugin.kind === 'effect' && selected.includes(plugin.name),
  );
  return [...new Set(chosen.map((plugin) => plugin.entry))];
}

/**
 * A scene's appearance from its YAML, its theme and what it draws. The effects' default routes
 * follow the theme's and precede the project's, so `modulation:` can re-route them.
 */
export function resolveAppearance(
  config: AppearanceSettings,
  theme: Theme,
  { css, visualizers, effects, effectCatalog }: SceneDrawing,
): SceneAppearance {
  return {
    title: config.title,
    background: config.background ?? null,
    backgroundFit: config.backgroundFit,
    theme: theme.name,
    css,
    visualizers,
    effects,
    modulation: [
      ...themeRoutes(theme),
      ...effectRoutes(effects, effectCatalog),
      ...config.modulation,
    ],
    bpm: config.bpm ?? null,
    beatOffset: config.beatOffset,
    branding: config.branding ?? null,
  };
}

function trackDependencies(
  root: string,
  config: ProjectConfig,
  theme: string,
  dependencies: Set<string>,
) {
  const paths = [
    config.audio,
    config.css,
    config.branding?.logo,
    ...backgroundPaths(config).keys(),
  ];
  for (const path of paths) {
    if (path) dependencies.add(resolve(root, path));
  }
  if (theme.endsWith('.css')) dependencies.add(resolve(root, theme));
}

function projectWarnings(project: ResolvedProject, input: ProjectConfigInput): string[] {
  const routeWarnings = modulationWarnings(project.modulation, {
    annotations: project.mix.annotations,
    bpm: project.bpm,
    controls: setControls(project),
  });
  return [
    ...routeWarnings,
    ...sceneModulationWarnings(project, routeWarnings),
    ...panelWarnings(project, input),
    ...transparentEffectWarnings(project),
  ];
}

/**
 * A transparent output keeps the foreground's alpha, so effects draw no full-frame layers. Recorded
 * scenes inherit the output, so their effects count too.
 */
export function transparentEffectWarnings(
  project: Pick<ResolvedProject, 'effects' | 'transparent' | 'scenes' | 'plugins'>,
): string[] {
  if (!project.transparent) return [];
  const scenes = [project, ...(project.scenes ?? []).map(({ scene }) => scene)];
  const layered = scenes.flatMap((scene) =>
    scene.effects.filter((config) => effectTraits(scene, config.name).layers),
  );
  if (layered.length === 0) return [];
  const names = [...new Set(layered.map((config) => config.name))].join(', ');
  return [
    `output.transparent keeps the foreground's alpha, so ${names} draw no layers; filters still apply to the foreground. Remove output.transparent to see the layers.`,
  ];
}

function panelWarnings(project: ResolvedProject, input: ProjectConfigInput): string[] {
  if (!project.panel) return uncreditedWarnings(project);
  const fadeWritten = typeof input.panel === 'object' && input.panel.fade !== undefined;
  if (project.panel.dwell === 0 && project.panel.fade > 0 && fadeWritten)
    return ['panel.fade has no effect when panel.dwell is 0.'];
  return [];
}

/** Without panels only the tracklist credits plays, and it lists only plays with an `at` time. */
function uncreditedWarnings({ tracklist, mix }: ResolvedProject): string[] {
  if (!tracklist)
    return [
      'panel is false and the tracklist is off, so the video credits no plays. Set tracklist: true to list them.',
    ];
  const listed = new Set(mix.listings.map((listing) => listing.play));
  const unlisted = mix.plays.filter((play) => !listed.has(play.id));
  if (unlisted.length === 0) return [];

  const recordings = new Map(mix.recordings.map((recording) => [recording.id, recording]));
  const titles = unlisted.map(
    (play) => `plays[${play.order}] ${recordings.get(play.recording)!.title}`,
  );
  return [
    `panel is false, so plays without an at time are not credited: ${titles.join(', ')}. Give them at: to list them.`,
  ];
}

interface RouteFacts {
  annotations: readonly Annotation[];
  bpm: number | null;
  /** The controls that `performance.controls` or a shown `automation:` state gives a level. */
  controls: ReadonlySet<number>;
  hasDrop: boolean;
}

/**
 * Every control that `performance.controls` or a shown `automation:` state gives an entry. A ramp
 * without duration jumps to `to` at once, so its `from` is never shown; an entry that a later one
 * at the same time replaces, or that starts at the end of the recording, shows nothing.
 */
function setControls({ performance, automation = [], mix }: ResolvedProject): Set<number> {
  const end = toSeconds(mix.duration);
  let count = performance?.controls?.length ?? 0;
  for (const [index, { at, from, to, duration }] of automation.entries()) {
    if (at >= end || automation[index + 1]?.at === at) continue;
    const shownFrom = duration > 0 ? (from.controls?.length ?? 0) : 0;
    count = Math.max(count, shownFrom, to.controls?.length ?? 0);
  }
  return new Set(Array.from({ length: count }, (_, index) => index + 1));
}

function modulationWarnings(
  routes: readonly ModRoute[],
  facts: Omit<RouteFacts, 'hasDrop'>,
): string[] {
  const effectiveRoutes = [
    ...new Map(routes.map((route) => [`${route.scope}:${route.target}`, route])).values(),
  ];
  const hasDrop = facts.annotations.some((annotation) => annotation.kind === 'drop');
  return effectiveRoutes.flatMap((route) => routeWarnings(route, { ...facts, hasDrop }));
}

function routeWarnings(route: ModRoute, facts: RouteFacts): string[] {
  const source = parseSource(route.source);
  const audio = isAudioSource(source);
  const warnings: string[] = [];
  if (source.kind === 'tempo' && !facts.bpm) {
    warnings.push(
      `modulation route "${route.target}" uses ${route.source}, but the project has no bpm; its source stays at 0.`,
    );
  }
  if (!audio && route.smooth > 0) {
    warnings.push(
      `modulation route "${route.target}" sets smooth, but smooth only applies to audio sources.`,
    );
  }
  if ((audio || source.kind === 'control') && route.window !== 1) {
    warnings.push(
      `modulation route "${route.target}" sets window, but window only applies to timeline sources.`,
    );
  }
  if (route.when === 'drop' && !facts.hasDrop) {
    warnings.push(
      `modulation route "${route.target}" uses when: drop, but the set has no drop annotations; the route never fires.`,
    );
  }
  if (source.kind === 'control' && !facts.controls.has(source.control)) {
    warnings.push(
      `modulation route "${route.target}" reads ${route.source}, but neither performance.controls nor automation: sets control ${source.control}, so the route rests at range[0] (${route.range[0]}). Give control ${source.control} a level in performance: {controls: [...]}, control 1 first, or ramp it in automation:.`,
    );
  }
  warnings.push(...customKindWarnings(route, source, facts.annotations));
  return warnings;
}

/**
 * A route on a namespaced kind rests when the mix has no annotation in the route's scope that
 * could move it: a mix route reads mix annotations, a play route annotations scoped to plays.
 */
function customKindWarnings(
  route: ModRoute,
  source: ParsedSource,
  annotations: readonly Annotation[],
): string[] {
  const custom = source.kind === 'span' || (source.kind === 'timeline' && source.custom);
  if (!custom) return [];
  const kind = source.annotation;
  const span = source.kind === 'span';
  const scoped = route.scope === 'mix' ? 'mix-scoped' : 'play-scoped';
  const matching = annotations.filter(
    (annotation) =>
      annotation.kind === kind && (annotation.scope === 'mix') === (route.scope === 'mix'),
  );
  const rest = `the route rests at range[0] (${route.range[0]})`;
  if (matching.length === 0)
    return [
      `modulation route "${route.target}" reads ${route.source}, but no ${scoped} annotation in the mix has kind ${kind}, so ${rest}. Add one to annotations: (${exampleAnnotation(kind, route.scope, span)}) or correct the kind.`,
    ];
  if (
    span &&
    !matching.some((annotation) => 'until' in annotation && annotation.until !== undefined)
  )
    return [
      `modulation route "${route.target}" reads ${route.source}, but no ${scoped} ${kind} annotation has until, so none is ever active and ${rest}. Give the annotations until: to make them spans, or read since:${kind} instead.`,
    ];
  return [];
}

/** An annotation that would move a route on `kind`, as YAML, and what the user replaces in it. */
function exampleAnnotation(kind: string, scope: ModRoute['scope'], span: boolean): string {
  const until = span ? ', until: 1:30' : '';
  const written = `kind: ${JSON.stringify(kind)}, data: {}`;
  if (scope === 'play')
    return `for example {at: 1:00${until}, ${written}, scope: {plays: [first]}}, with your own times and play id`;
  return `for example {at: 1:00${until}, ${written}}, with your own times`;
}

/**
 * A recorded scene's routes run over the project's mix, so they are checked against it. A warning
 * that several scenes share is printed once, naming them all; one the project gives already is
 * not repeated.
 */
function sceneModulationWarnings(project: ResolvedProject, projectWarnings: string[]): string[] {
  const scenesByWarning = new Map<string, string[]>();
  for (const [index, { scene }] of (project.scenes ?? []).entries()) {
    const facts = {
      annotations: project.mix.annotations,
      bpm: scene.bpm,
      controls: setControls(project),
    };
    for (const warning of modulationWarnings(scene.modulation, facts)) {
      if (projectWarnings.includes(warning)) continue;
      scenesByWarning.set(warning, [...(scenesByWarning.get(warning) ?? []), `scenes[${index}]`]);
    }
  }
  return [...scenesByWarning].map(([warning, scenes]) => `${scenes.join(', ')}: ${warning}`);
}

/** Every media path a project names has to exist and stay inside the project directory. */
async function requireAssets(root: string, config: ProjectConfig, source: string): Promise<void> {
  await requireFile(root, config.audio, 'audio', source);
  if (config.background) await requireFile(root, config.background, 'background', source);
  for (const [index, play] of config.plays.entries()) {
    if (play.background)
      await requireFile(root, play.background, `plays[${index}].background`, source);
  }
  if (config.branding?.logo) await requireFile(root, config.branding.logo, 'branding.logo', source);
}

/** An announcement after the recording ends would never show. */
function requireAnnouncements(announcements: readonly Announcement[], duration: number): void {
  const index = announcements.findIndex((announcement) => announcement.at >= duration);
  if (index === -1) return;
  throw new SetcastError(
    `announcements[${index}].at is ${announcements[index]!.at} s, but the recording ends at ${duration.toFixed(3)} s.`,
    'Use a time inside the recording or remove the announcement.',
  );
}

/** Branding that shows nothing, and a logo the frame enlarges until it looks soft. */
export async function brandingWarnings(
  root: string,
  branding: Branding | undefined,
  frame: { width: number; height: number },
  configFile = CONFIG_FILE,
): Promise<string[]> {
  if (!branding) return [];
  const { logo, name, event, episode, messages } = branding;
  if (!logo && !name && !event && !episode && !messages?.lines.length)
    return [
      `branding in ${configFile} has no logo, name, event, episode or messages.lines, so it shows nothing. Add a logo or name, or remove branding.`,
    ];
  if (!logo) return [];
  const image = await readImageSize(join(root, logo));
  if (!image) return [];
  const scale = logoEnlargement(image, frame, branding.size);
  if (scale <= 1.5) return [];
  return [
    `branding.logo ${logo} is ${image.width}×${image.height}, so size ${branding.size} enlarges it ${scale.toFixed(1)}× and it will look soft. Use a larger image or an SVG.`,
  ];
}

/** Art that will look soft, or that `backgroundFit: auto` shows whole, before anything renders. */
async function artWarnings(root: string, config: ProjectConfig): Promise<string[]> {
  const frame = { width: config.output.width, height: config.output.height };
  const warnings: string[] = [];
  for (const [path, key] of backgroundPaths(config)) {
    if (isVideoFile(path)) continue;
    const size = await readImageSize(join(root, path));
    if (!size) continue;
    warnings.push(...backgroundWarnings(`${key} ${path}`, size, frame, config.backgroundFit));
  }
  return warnings;
}

/** Each background file once, with the first key that names it. */
function backgroundPaths(config: ProjectConfig): Map<string, string> {
  const paths = new Map<string, string>();
  if (config.background) paths.set(config.background, 'background');
  for (const [index, play] of config.plays.entries()) {
    if (play.background && !paths.has(play.background)) {
      paths.set(play.background, `plays[${index}].background`);
    }
  }
  return paths;
}

/**
 * Base CSS, then the theme with its fonts inlined (a derived theme's starting with its parent's,
 * retargeted), then the user's overrides, in that order.
 */
export async function composeCss(
  theme: Theme,
  userCssFile: string | null,
  dependencies?: Set<string>,
): Promise<string> {
  dependencies?.add(BASE_CSS);
  const base = await readFile(BASE_CSS, 'utf8');
  const themeCss = await themeStylesheet(theme, dependencies);
  const userCss = userCssFile ? await loadCss(userCssFile, dependencies) : '';
  return [base, themeCss, userCss].join('\n');
}

/** The configuration file `configFile` (default `setcast.yaml`) in `root`, validated. */
export async function readConfig(root: string, configFile = CONFIG_FILE): Promise<ProjectConfig> {
  const file = requireConfigName(configFile);
  const { config } = await readProjectConfig(root, { label: file, file });
  return config;
}

async function readProjectConfig(root: string, source: ConfigSource) {
  const raw = source.file
    ? parseConfigYaml(await requireConfigText(root, source.file), source.file)
    : source.config;

  const parsed = ProjectConfigSchema.safeParse(raw ?? {});
  if (!parsed.success) throw new ConfigError(source.label, zodIssues(parsed.error));
  return { config: parsed.data, input: raw as ProjectConfigInput };
}

async function requireConfigText(root: string, name: string): Promise<string> {
  const text = await readConfigText(root, name);
  if (text === null) throw missingConfig(root, name);
  return text;
}

/**
 * The text of the configuration file `name` in `root`, or null when there is none. Every reader of
 * a configuration file goes through this, so a directory of that name is reported the same way.
 */
export async function readConfigText(root: string, name: string): Promise<string | null> {
  const file = join(root, name);
  try {
    if (name !== CONFIG_FILE && name !== 'live.yaml') await requireInsideProject(root, file, name);
    return await readFile(file, 'utf8');
  } catch (cause) {
    if (isEnoent(cause)) return null;
    throw unreadableConfig(cause, root, name);
  }
}

/** A selected variant must sit in the project, so a link to a file elsewhere is not followed. */
async function requireInsideProject(root: string, file: string, name: string): Promise<void> {
  if (!escapesRoot(await realpath(root), await realpath(file))) return;
  throw new SetcastError(
    `${name} in ${root} links to a file outside the project directory.`,
    `Move the configuration into the project directory and select it by name, because its paths are relative to that directory.`,
  );
}

/** A read failure the user can fix, said in Setcast's terms; anything else passes through. */
function unreadableConfig(cause: unknown, root: string, name: string): unknown {
  const code = (cause as NodeJS.ErrnoException).code;
  const hints: Record<string, [string, string]> = {
    EISDIR: [
      `${name} in ${root} is a directory, not a configuration file.`,
      `Name a YAML file in the project directory, or rename the ${name} directory.`,
    ],
    EACCES: [
      `Cannot read ${name} in ${root}: permission denied.`,
      `Give your user read access to ${name}, or select another configuration.`,
    ],
    ENAMETOOLONG: [
      `${name} is too long for a file name on this system.`,
      'Rename the configuration to a shorter name and select it by that name.',
    ],
  };
  const known = hints[code === 'EPERM' ? 'EACCES' : (code ?? '')];
  if (!known) return cause;
  return new SetcastError(known[0], known[1], { cause });
}

/** The default file is missing in a directory that is not a project yet; a named one is a typo. */
export function missingConfig(root: string, name: string): SetcastError {
  if (name === CONFIG_FILE)
    return new SetcastError(
      `No ${CONFIG_FILE} found in ${root}`,
      'Run `setcast init` here to scaffold a project, or cd into a project directory.',
    );
  return new SetcastError(
    `No ${name} found in ${root}`,
    `A configuration is read from the project directory. Check the name, or create ${name} there (a copy of setcast.yaml is a good start).`,
  );
}

export function parseConfigYaml(text: string, file = CONFIG_FILE): unknown {
  try {
    return parseYaml(text, { version: '1.2' });
  } catch (error) {
    throw new SetcastError(
      `${file} is not valid YAML${yamlLine(error)}: ${firstLine(error)}`,
      'Check indentation and quoting; YAML keys need a space after the colon.',
    );
  }
}

const yamlLine = (error: unknown) =>
  error instanceof YAMLParseError && error.linePos?.[0] ? ` (line ${error.linePos[0].line})` : '';

const firstLine = (error: unknown) => (error as Error).message.split('\n')[0];

/**
 * The theme `name`. `source` says where the name was written, a configuration file or "the theme
 * option" for an override, so the error points at the place to change.
 */
export async function resolveTheme(
  name: string,
  root: string,
  themes: ThemeCatalog,
  source = CONFIG_FILE,
): Promise<Theme> {
  if (name.endsWith('.css')) {
    const cssFile = await requireFile(root, name, 'theme', source);
    return { name: themeName(name), cssFile, modulation: [] };
  }
  const theme = themes.find(name);
  if (theme) return theme;
  throw new SetcastError(
    `Unknown theme "${name}" in ${source}`,
    `Themes: ${themes.names.join(', ') || '(none)'}. A theme from a plugin package needs the package in plugins:. A path to a .css file (e.g. "./my-theme.css") is also a valid theme.`,
  );
}

/** The file's base name, made safe for the `theme-<name>` class on the stage root. */
const themeName = (file: string) =>
  file
    .replace(/.*[\\/]/, '')
    .replace(/\.css$/, '')
    .replace(/[^\w-]+/g, '-');

/** A theme is a plugin: its default patch goes through the same schema as the project's routes. */
export function themeRoutes(theme: Theme): ModRoute[] {
  const parsed = ModPatchSchema.safeParse(theme.modulation);
  if (parsed.success) return parsed.data;
  const issue = zodIssues(parsed.error)[0]!;
  const [, index = '0', rest = issue.path] = /^\[(\d+)\](.*)$/.exec(issue.path) ?? [];
  const owner = routeOwner(theme, Number(index));
  throw new SetcastError(
    `${themeLabel(owner.theme)} has an invalid modulation route: [${owner.index}]${rest} ${issue.message}`,
    "A theme's default patch uses the same route schema as modulation: in setcast.yaml.",
  );
}

/**
 * The theme that declared route `index` of `theme`'s flattened patch, and the route's index in
 * that theme's own list: a derived theme's patch is its parent's routes, then its own.
 */
function routeOwner(theme: Theme, index: number): { theme: Theme; index: number } {
  let owner = theme;
  let at = index;
  while (owner.parent) {
    const inherited = owner.parent.modulation.length;
    if (at >= inherited) return { theme: owner, index: at - inherited };
    owner = owner.parent;
  }
  return { theme: owner, index: at };
}

/** The theme that declared `theme`'s default for `key`: a derived theme inherits it unchanged. */
function declaringTheme(theme: Theme, key: 'visualizer' | 'effects' | 'tracklist'): Theme {
  let owner = theme;
  while (owner.parent && owner.parent[key] === owner[key]) owner = owner.parent;
  return owner;
}

/** The project's `visualizer:` when it has one, otherwise the theme's default, otherwise a spectrum. */
export function resolveVisualizers(
  written: unknown,
  theme: Theme,
  catalog = builtInCatalogs().visualizers,
): VisualizerConfig[] {
  if (written !== undefined) return resolveVisualizerConfigs(written, catalog);
  try {
    return resolveVisualizerConfigs(theme.visualizer ?? {}, catalog);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    throw invalidDefault(theme, 'visualizer', error);
  }
}

/**
 * The project's `effects:` when it has one, otherwise the theme's default, otherwise none; `selected`
 * names replace that selection, keeping the parameters of the effects it configures.
 */
export function resolveEffects(
  written: unknown,
  theme: Theme,
  selected: readonly string[] | undefined,
  catalog: Registry<EffectSpec>,
): EffectConfig[] {
  const configured = configuredEffects(written, theme, catalog);
  return selected ? selectEffects(configured, selected, catalog) : configured;
}

function configuredEffects(written: unknown, theme: Theme, catalog: Registry<EffectSpec>) {
  if (written !== undefined) return resolveEffectConfigs(written, catalog);
  try {
    return resolveEffectConfigs(theme.effects ?? [], catalog);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    throw invalidDefault(theme, 'effect', error);
  }
}

/**
 * A theme default the project's catalog rejects. A missing plugin cannot be traced to a package,
 * because a plugin name does not identify one, so the hint asks for the package to be listed.
 */
function invalidDefault(theme: Theme, kind: 'visualizer' | 'effect', error: ConfigError) {
  const issue = error.issues[0]!;
  const key = kind === 'visualizer' ? 'visualizer' : 'effects';
  const missing = new RegExp(`^Unknown ${kind} "([^"]+)"`).exec(issue.message)?.[1];
  const hint = missing
    ? `List the plugin package that provides ${kind} "${missing}" in plugins:, or set ${key}: in the project to replace the theme's default.`
    : `A theme's default ${key} uses the same blocks as ${key}: in setcast.yaml.`;
  return new SetcastError(
    `${themeLabel(declaringTheme(theme, key))} has an invalid default ${kind}: ${issue.path} ${issue.message}`,
    hint,
    { cause: error },
  );
}

/** The project's `tracklist:` over the theme's default, which is reported under the theme's name. */
function resolveProjectTracklist(
  written: TracklistInput | undefined,
  theme: Theme,
): TracklistCounts | null {
  const counts = theme.tracklist === false ? undefined : theme.tracklist;
  const parsed = TracklistCountsSchema.optional().safeParse(counts);
  if (parsed.success) return resolveTracklist(written, parsed.data);
  const issue = zodIssues(parsed.error)[0]!;
  throw new SetcastError(
    `${themeLabel(declaringTheme(theme, 'tracklist'))} has an invalid default tracklist: ${issue.path} ${issue.message} The theme declares ${describeValue(counts)}.`,
    "A theme's default tracklist uses the same keys as tracklist: in setcast.yaml.",
  );
}

export async function requireFile(
  root: string,
  path: string,
  purpose: string,
  configFile = CONFIG_FILE,
): Promise<string> {
  const absolute = resolve(root, path);
  if (escapesRoot(root, absolute)) {
    throw new SetcastError(
      `${purpose} path leaves the project directory: ${path}`,
      `Use a path inside ${root} (e.g. "assets/mix.wav"), not an absolute path or "..".`,
    );
  }
  if (isAbsolute(path)) {
    throw new SetcastError(
      `${purpose} requires a project-relative path: ${path}`,
      `Use ${JSON.stringify(relative(root, absolute).split(sep).join('/'))} in ${configFile}.`,
    );
  }
  try {
    await access(absolute);
  } catch (cause) {
    if (!isEnoent(cause)) throw cause;
    throw new SetcastError(
      `${purpose} file not found: ${path}`,
      `Expected it at ${absolute}. Paths in ${configFile} are relative to the project directory and must stay inside it.`,
      { cause },
    );
  }
  return absolute;
}

/** The renderer serves the project directory as its public root; nothing outside it is reachable. */
function escapesRoot(root: string, absolute: string): boolean {
  const fromRoot = relative(root, absolute);
  return fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot);
}

const isEnoent = (error: unknown): error is NodeJS.ErrnoException =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT';

export async function requirePluginAssets(
  root: string,
  project: Pick<ResolvedProject, 'plugins' | 'visualizers' | 'effects'>,
  dependencies?: Set<string>,
  file = CONFIG_FILE,
) {
  for (const asset of pluginAssets(project)) {
    if (asset.value === undefined || asset.value === null) continue;
    if (typeof asset.value !== 'string' || !asset.value)
      throw new ConfigError(file, [
        {
          path: asset.path,
          message:
            'Plugin media must be a nonempty project-relative file path. Remove the field or supply a local file.',
        },
      ]);
    const absolute = await requireFile(root, asset.value, asset.path, file);
    const actual = await realpath(absolute);
    if (escapesRoot(await realpath(root), actual) || !(await stat(actual)).isFile())
      throw new SetcastError(
        `${asset.path} is not a file inside the project: ${asset.value}.`,
        'Use a regular media file inside the project, without links to outside files.',
      );
    dependencies?.add(absolute);
  }
}
