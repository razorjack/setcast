import { projectPlugins, assertPluginSet, sceneEffectCatalog } from '@setcast/core/node';
import {
  effectNames,
  resolveEffectConfig,
  SetcastError,
  type ExportSettings,
  type ResolvedProject,
  type SceneProject,
} from '@setcast/core';
import { bundlePlayer } from '../bundle.ts';
import { canonicalEffects } from '../effect-selection.ts';
import { serveCapture } from '../server.ts';
import { PreviewJobs } from './jobs.ts';
import { PreviewJobApi } from './jobs-http.ts';
import type { PreviewExportOptions } from './jobs-contract.ts';
export type { PreviewExportOptions } from './jobs-contract.ts';

export interface PreviewRevision {
  revision: number;
  project: ResolvedProject;
  error: string | null;
  /** The current revision with the named effects in place of its selection; null is the project. */
  resolve: (effects: readonly string[] | null) => Promise<ResolvedProject>;
  /** Whether `resolve` accepts selections, which needs `loadWithEffects`. */
  selectsEffects: boolean;
}

export interface PreviewOptions {
  projectDir: string;
  port?: number;
  exports?: PreviewExportOptions;
  /**
   * Loads the project as its files stand, with the named effects in place of its selection. Without
   * it, the preview offers only the project's own effects.
   */
  loadWithEffects?: (effects: readonly string[]) => Promise<ResolvedProject>;
}

export async function preview(project: ResolvedProject, options: PreviewOptions) {
  const plugins = projectPlugins(project);
  const variants = new Map<string, Promise<ResolvedProject>>();
  const state: PreviewRevision = {
    revision: 0,
    project,
    error: null,
    selectsEffects: options.loadWithEffects !== undefined,
    resolve: (effects) => {
      if (effects === null) return Promise.resolve(state.project);
      const selection = canonicalEffects(effects, effectNames(state.project));
      return resolveVariant(variants, selection, state.project, options.loadWithEffects);
    },
  };
  const jobs = options.exports
    ? new PreviewJobs(state, { ...options.exports, projectDir: options.projectDir })
    : undefined;
  const server = await serveCapture(project, {
    projectDir: options.projectDir,
    port: options.port,
    files: await previewFiles(options.projectDir, plugins),
    preview: state,
    exports: jobs ? new PreviewJobApi(jobs) : undefined,
  });
  return {
    ...server,
    async close() {
      try {
        await server.close();
      } finally {
        await jobs?.close();
      }
    },
    update(next: ResolvedProject, settings?: ExportSettings) {
      assertPluginSet(plugins, projectPlugins(next));
      jobs?.invalidate('The project changed. Create a new export from the current preview.');
      if (settings) jobs?.updateSettings(settings);
      variants.clear();
      state.project = next;
      state.revision++;
      state.error = null;
    },
    report(message: string) {
      jobs?.invalidate('Project reload failed. Fix the reported error before exporting again.');
      state.error = message;
    },
  };
}

/** The preview page, with the export frame driver it shows each frame in under `/frame`. */
async function previewFiles(projectDir: string, plugins: ReturnType<typeof projectPlugins>) {
  const [controls, capture] = await Promise.all([
    bundlePlayer('preview.tsx'),
    bundlePlayer('export.tsx', projectDir, plugins),
  ]);
  for (const [path, bytes] of capture) controls.set(`/frame${path}`, bytes);
  controls.set(
    '/frame.html',
    Buffer.from(
      `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/frame/player.css"></head><body><div id="player"></div><script type="module" src="/frame/player.js"></script></body></html>`,
    ),
  );
  return controls;
}

/** Each effect selection loads once per revision; `update` clears the map. */
function resolveVariant(
  variants: Map<string, Promise<ResolvedProject>>,
  effects: readonly string[],
  project: ResolvedProject,
  load: PreviewOptions['loadWithEffects'],
): Promise<ResolvedProject> {
  if (!load) {
    return Promise.reject(
      new SetcastError(
        "This preview shows only the project's own effects.",
        'Remove effects from the address, or open the project with setcast preview.',
      ),
    );
  }
  const key = effects.join(',');
  const loaded = variants.get(key);
  if (loaded) return loaded;
  const loading = load(effects).then((variant) => requireRevision(variant, project));
  variants.set(key, loading);
  loading.catch(() => {
    if (variants.get(key) === loading) variants.delete(key);
  });
  return loading;
}

/**
 * A variant loads the files as they stand, which can hold an edit the watcher has not published
 * yet. Apart from its effects it must equal the revision it is shown and exported with, and each
 * effect must have the parameters that revision configures, or its defaults.
 */
function requireRevision(variant: ResolvedProject, project: ResolvedProject): ResolvedProject {
  const unchanged =
    JSON.stringify(withoutEffects(variant)) === JSON.stringify(withoutEffects(project));
  const scenes = variant.scenes ?? [];
  const configured =
    selectedFrom(variant, project) &&
    scenes.every(({ scene }, index) => selectedFrom(scene, project.scenes?.[index]?.scene));
  if (unchanged && configured) return variant;
  throw new SetcastError(
    'The project changed while these effects loaded.',
    'Wait for the preview to reload the project; it shows the effects again with the new revision.',
  );
}

function selectedFrom(variant: SceneProject, published: SceneProject | undefined): boolean {
  if (!published) return false;
  const catalog = sceneEffectCatalog(variant);
  return variant.effects.every((config) => {
    const own = published.effects.find((entry) => entry.name === config.name);
    const expected = own ?? resolveEffectConfig({ name: config.name }, 'effects', catalog);
    return JSON.stringify(config) === JSON.stringify(expected);
  });
}

/**
 * Everything an effect selection leaves unchanged: not its routes, nor the whole-set reads, nor
 * the effect packages a recorded scene loads to apply a selected package effect.
 */
function withoutEffects({ scenes, ...project }: ResolvedProject) {
  return {
    ...appearanceWithoutEffects(project),
    scenes: scenes?.map(({ at, scene }) => ({ at, scene: appearanceWithoutEffects(scene) })),
  };
}

function appearanceWithoutEffects<Scene extends Omit<SceneProject, 'scenes'>>({
  effects: _effects,
  envelope: _envelope,
  travel: _travel,
  modulation,
  plugins,
  ...scene
}: Scene) {
  const routes = effectDefaultRoutes({ plugins });
  return {
    ...scene,
    modulation: modulation.filter((route) => !routes.has(JSON.stringify(route))),
    plugins: plugins?.filter((plugin) => plugin.kind !== 'effect'),
  };
}

function effectDefaultRoutes(scene: Pick<SceneProject, 'plugins'>) {
  const catalog = sceneEffectCatalog(scene);
  const routes = catalog.names().flatMap((name) => catalog.get(name).routes);
  return new Set(routes.map((route) => JSON.stringify(route)));
}
