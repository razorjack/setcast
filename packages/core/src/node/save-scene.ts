import {
  localEntryDirectories,
  localPackageDirectories,
  pluginEntries,
  rebasePluginEntry,
  requireProjectInstalls,
} from './plugins.ts';
import { isPackagePath, pluginAssets } from '../plugins.ts';
import { copySceneDirectory, sceneDirectory, sceneMedia } from './copy-scenes.ts';
import { readPluginPackage } from './plugin-package.ts';
import { constants } from 'node:fs';
import { copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { stringify } from 'yaml';
import { SceneSelectionSchema, type SceneSelection } from '../live/scene-selection.ts';
import { sceneAppearance, type SceneAppearance, type SceneProject } from '../project.ts';
import { PANEL_DEFAULTS } from '../config.ts';
import { TRACKLIST_DEFAULTS } from '../mix/tracklist.ts';
import { SetcastError, describeValue } from '../errors.ts';
import { missingConfig, parseConfigYaml, readConfigText } from './project.ts';
import { CONFIG_FILE, requireConfigName } from '../config-file.ts';

type YamlConfig = Record<string, unknown>;

export interface SaveSceneOptions {
  kind?: 'scene' | 'journal';
  /**
   * The recorded project's configuration file in `root`, which the saved scene starts from
   * (default `setcast.yaml`). The saved scene's own configuration is always `setcast.yaml`, or
   * `live.yaml` for a live project, so its directory loads without one.
   */
  configFile?: string;
}

/** Saves a self-contained copy; source YAML and media are never changed. */
export async function saveScene(
  root: string,
  project: SceneProject,
  selection: SceneSelection,
  options: SaveSceneOptions = {},
) {
  const { kind = 'scene', configFile = CONFIG_FILE } = requireSaveOptions(options);
  root = await realpath(root);
  SceneSelectionSchema.parse(selection);
  const configName = project.mix ? CONFIG_FILE : 'live.yaml';
  const sourceName = project.mix ? requireConfigName(configFile) : configName;
  const config = await sourceConfig(root, sourceName);
  const output = await mkdtemp(join(root, kind === 'journal' ? 'journal-scene-' : 'saved-scene-'));
  try {
    const selected = selectedConfig(config, project, selection, basename(output));
    await copyMedia(root, output, selected);
    await copyPluginMedia(root, output, selected, project);
    const sceneInstalls = await copyScenes(root, output, { config: selected, selection, project });
    await writeFile(join(output, `${project.theme}.css`), project.css);
    await writeFile(join(output, configName), stringify(selected));
    await writeManifest(output, project, sceneInstalls);
    return { directory: basename(output), config: configName };
  } catch (error) {
    await rm(output, { recursive: true, force: true });
    throw error;
  }
}

/** The fourth argument was the kind until it became an options object; a string now fails loudly. */
function requireSaveOptions(options: unknown): SaveSceneOptions {
  if (typeof options === 'object' && options !== null) return options;
  throw new TypeError(
    `saveScene() takes { kind, configFile } as its fourth argument; received ${describeValue(options)}. Pass { kind: ${describeValue(options)} } instead.`,
  );
}

/** An installed package and its exact version. */
interface Install {
  package: string;
  version: string;
}

/**
 * The installed packages that the project or any scene lists by name, with their exact versions:
 * those with plugin records, and those a copied scene's YAML names (a theme-only package, say).
 * Local packages are referenced by path instead. A package listed both ways is still a dependency.
 */
async function writeManifest(output: string, project: SceneProject, sceneInstalls: Install[]) {
  const scenes = [project, ...(project.scenes ?? []).map(({ scene }) => scene)];
  const installed = scenes
    .flatMap((scene) => scene.plugins ?? [])
    .filter((plugin) => !isPackagePath(plugin.entry));
  const all = [...installed, ...sceneInstalls];
  if (!all.length) return;
  const dependencies = Object.fromEntries(all.map((install) => [install.package, install.version]));
  await writeFile(
    join(output, 'package.json'),
    JSON.stringify({ private: true, dependencies }, null, 2) + '\n',
  );
}

/**
 * A copied scene lists the root's packages of the selected effects beside its own, and one list
 * names each package once. A scene that lists another copy of such a package (a copy that provides
 * only themes or importers) cannot list both.
 */
async function requireOneCopy(
  source: string,
  written: readonly string[],
  resolved: SceneProject | undefined,
  scene: string,
) {
  const listed = new Map<string, string>();
  for (const entry of written) listed.set((await readPluginPackage(source, entry)).name, entry);
  for (const plugin of resolved?.plugins ?? []) {
    const own = listed.get(plugin.package);
    if (own === undefined || written.includes(plugin.entry)) continue;
    throw new SetcastError(
      `Scene ${scene} lists package "${plugin.package}" as ${own}, but the ${plugin.kind} "${plugin.name}" selected for every scene comes from the project's copy of it (${plugin.entry} from the scene). A saved scene can list only one copy of a package.`,
      `Switch off ${plugin.kind} "${plugin.name}" before saving, or let the project and the scene use the same copy of "${plugin.package}".`,
    );
  }
}

/** The installed packages a scene's YAML lists by name. */
async function sceneInstalls(source: string, written: readonly string[]): Promise<Install[]> {
  const installs = [];
  for (const entry of written) {
    if (isPackagePath(entry)) continue;
    const { name, version } = await readPluginPackage(source, entry);
    installs.push({ package: name, version });
  }
  return installs;
}

async function sourceConfig(root: string, name: string): Promise<YamlConfig> {
  const text = await readConfigText(root, name);
  if (text === null && name === 'live.yaml') return {};
  if (text === null) throw missingConfig(root, name);
  return (parseConfigYaml(text, name) ?? {}) as YamlConfig;
}

/** Live setup and keys a saved scene must not carry over from the project it was saved from. */
const SETUP_KEYS = ['css', 'sequence', 'projection', 'testPattern', 'beatTracking', 'midi'];

/** The source YAML with the selected appearance, art and credits written over it. */
function selectedConfig(
  config: YamlConfig,
  project: SceneProject,
  selected: SceneSelection,
  directory: string,
): YamlConfig {
  const kept = Object.fromEntries(
    Object.entries(config).filter(
      ([key]) => !SETUP_KEYS.includes(key) && (key !== 'scenes' || project.scenes),
    ),
  );
  return {
    ...kept,
    ...appearanceConfig(selectedAppearance(project, selected), directory),
    performance: selected.performance ?? project.performance,
    output: {
      ...(config.output as object),
      width: project.width,
      height: project.height,
      fps: project.fps,
    },
    ...selectedArt(kept, selected),
    ...selectedCredits(project, selected),
  };
}

/**
 * A scene appearance as `setcast.yaml` / `live.yaml` keys, with its CSS saved as `<theme>.css`.
 * `directory` is where the YAML is written, relative to the directory the appearance's package
 * paths are relative to, so path entries keep naming the same package directories.
 */
export function appearanceConfig(appearance: SceneAppearance, directory = '.'): YamlConfig {
  return {
    theme: `./${appearance.theme}.css`,
    title: appearance.title,
    background: appearance.background ?? undefined,
    backgroundFit: appearance.backgroundFit,
    branding: appearance.branding ?? undefined,
    bpm: appearance.bpm ?? undefined,
    beatOffset: appearance.beatOffset,
    visualizer: structuredClone(appearance.visualizers),
    effects: structuredClone(appearance.effects),
    plugins: appearance.plugins ? pluginEntries(appearance.plugins, directory) : undefined,
    modulation: appearance.modulation,
  };
}

/** The project's appearance with the player's title, tempo and branding; null removes a value. */
function selectedAppearance(project: SceneProject, selected: SceneSelection): SceneAppearance {
  const appearance = sceneAppearance(project);
  return {
    ...appearance,
    title: selected.title ?? appearance.title,
    bpm: selected.bpm === undefined ? appearance.bpm : selected.bpm,
    beatOffset: selected.beatOffset ?? appearance.beatOffset,
    branding: selected.branding === undefined ? appearance.branding : selected.branding,
  };
}

/** Art chosen in the player replaces the project's art and every play's own. */
function selectedArt(config: YamlConfig, selected: SceneSelection): YamlConfig {
  if (selected.art === 'project') return {};
  if (selected.art === 'file' && !selected.artwork)
    throw new Error('Upload the artwork before saving the scene.');
  const background = selected.art === 'file' ? selected.artwork : undefined;
  if (!Array.isArray(config.plays)) return { background };
  const plays = config.plays.map(({ background: _background, ...play }) => play);
  return { background, plays };
}

function selectedCredits(project: SceneProject, selected: SceneSelection): YamlConfig {
  if (!project.mix) {
    return {
      clock: selected.clock ?? project.live.clock,
      input: selected.input ?? project.live.input,
    };
  }
  if (!selected.credits) {
    return { panel: project.panel ?? false, tracklist: project.tracklist ?? false };
  }
  return {
    panel: selected.credits === 'tracklist' ? false : (project.panel ?? PANEL_DEFAULTS),
    tracklist: selected.credits === 'panels' ? false : (project.tracklist ?? TRACKLIST_DEFAULTS),
  };
}

async function copyMedia(root: string, output: string, config: YamlConfig) {
  const copied = new Map<string, string>();
  await mkdir(join(output, 'assets'), { recursive: true });
  const copy = async (path: unknown) => {
    if (typeof path !== 'string') return undefined;
    const cached = copied.get(path);
    if (cached) return cached;
    const source = await realpath(resolve(root, path));
    const inside = relative(root, source);
    if (
      isAbsolute(path) ||
      inside === '..' ||
      inside.startsWith(`..${sep}`) ||
      isAbsolute(inside)
    ) {
      throw new SetcastError(
        `Cannot save asset outside the project: ${path}`,
        'Choose artwork inside the project or upload a file in the player.',
      );
    }
    const destination = `assets/${copied.size}${extname(path)}`;
    await copyFile(source, join(output, destination), constants.COPYFILE_FICLONE);
    copied.set(path, destination);
    return destination;
  };
  config.audio = await copy(config.audio);
  config.background = await copy(config.background);
  const branding = config.branding as { logo?: string } | undefined;
  if (branding?.logo) config.branding = { ...branding, logo: await copy(branding.logo) };
  if (Array.isArray(config.plays)) {
    for (const play of config.plays) play.background = await copy(play.background);
  }
}

async function copyScenes(
  root: string,
  output: string,
  {
    config,
    selection,
    project,
  }: { config: YamlConfig; selection: SceneSelection; project: SceneProject },
) {
  if (!Array.isArray(config.scenes)) return [];
  const scenes = [];
  const installs: Install[] = [];
  for (const [index, entry] of config.scenes.entries()) {
    const source = await sceneDirectory(root, entry.preset);
    const preset = `scenes/${index}`;
    const resolved = project.scenes?.[index]?.scene;
    const listed = (await sourceConfig(source, 'live.yaml')).plugins;
    const written: string[] = Array.isArray(listed) ? listed : [];
    await requireProjectInstalls(source, join(output, preset), written, entry.preset);
    if (selection.effects) await requireOneCopy(source, written, resolved, entry.preset);
    installs.push(...(await sceneInstalls(source, written)));
    const packages = [
      ...(await localPackageDirectories(root, resolved?.plugins ?? [])),
      ...(await localEntryDirectories(source, written)),
    ];
    const media = resolved ? sceneMedia(root, resolved) : [];
    await copySceneDirectory(source, join(output, preset), { packages, media });
    await rewriteScene(root, selection, {
      resolved,
      preset: entry.preset,
      from: relative(root, source).split(sep).join('/'),
      to: posix.join(basename(output), preset),
    });
    scenes.push({ ...entry, preset });
  }
  config.scenes = scenes;
  return installs;
}

/**
 * A copied scene whose package paths name the same directories from its new place, with the art
 * and the effects chosen in the player, which apply to every scene. `from` and `to` are the
 * scene's old real and new directories relative to `root`; `preset` is its directory as the
 * project names it, which its loaded media paths start with.
 */
async function rewriteScene(
  root: string,
  selection: SceneSelection,
  { resolved, preset, from, to }: SceneMove,
) {
  const directory = join(root, to);
  const scene = await sourceConfig(directory, 'live.yaml');
  const written = Array.isArray(scene.plugins) ? (scene.plugins as string[]) : [];
  const unchanged = selection.art === 'project' && !selection.effects;
  if (unchanged && !written.some(isPackagePath)) return;
  const own = written.map((entry) => rebasePluginEntry(entry, from, to));
  if (own.length) scene.plugins = own;
  if (selection.art !== 'project') {
    const art = { background: selection.art === 'file' ? selection.artwork : undefined };
    await copyMedia(root, directory, art);
    scene.background = art.background;
  }
  if (selection.effects) {
    scene.effects = resolved ? sceneEffects(resolved, preset) : [];
    const packages = [...own, ...selectedPackages(written, resolved, to)];
    if (packages.length) scene.plugins = packages;
  }
  await writeFile(join(directory, 'live.yaml'), stringify(scene));
}

interface SceneMove {
  resolved: SceneProject | undefined;
  preset: string;
  from: string;
  to: string;
}

/** The scene's selected effects with their media paths relative to its own directory again. */
function sceneEffects(scene: SceneProject, preset: string) {
  const effects = structuredClone(scene.effects);
  for (const asset of pluginAssets({ plugins: scene.plugins, visualizers: [], effects })) {
    if (typeof asset.value === 'string')
      asset.config[asset.field] = posix.relative(preset, asset.value);
  }
  return effects;
}

/**
 * The root's effect packages that the scene loaded for the selected effects and does not list
 * itself, named from the scene's new directory `to`.
 */
function selectedPackages(
  written: readonly string[],
  resolved: SceneProject | undefined,
  to: string,
): string[] {
  const plugins = resolved?.plugins ?? [];
  const own = new Set(
    plugins.filter((plugin) => written.includes(plugin.entry)).map((plugin) => plugin.package),
  );
  return pluginEntries(
    plugins.filter((plugin) => !own.has(plugin.package)),
    to,
  );
}

async function copyPluginMedia(
  root: string,
  output: string,
  config: YamlConfig,
  project: SceneProject,
) {
  const scene = {
    plugins: project.plugins,
    visualizers: config.visualizer as SceneProject['visualizers'],
    effects: config.effects as SceneProject['effects'],
  };
  for (const asset of pluginAssets(scene)) {
    if (typeof asset.value !== 'string') continue;
    const media = { background: asset.value };
    const prefix = asset.kind === 'effect' ? 'effects-' : '';
    const directory = `plugin-assets/${prefix}${asset.index}-${asset.field}`;
    await copyMedia(root, join(output, directory), media);
    asset.config[asset.field] = `${directory}/${media.background}`;
  }
}
