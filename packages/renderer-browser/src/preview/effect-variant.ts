import { sceneEffectCatalog } from '@setcast/core/node';
import {
  resolveEffectConfig,
  SetcastError,
  type ResolvedPlugin,
  type ResolvedProject,
  type SceneProject,
} from '@setcast/core';

/**
 * A variant loads the files as they stand, which can hold an edit the watcher has not published
 * yet. Apart from its effects it must equal the revision it is shown and exported with, and each
 * effect must have the parameters that revision configures, or its defaults.
 */
export function requireRevision(
  variant: ResolvedProject,
  project: ResolvedProject,
): ResolvedProject {
  const rootEffects = effectPackageIds(project);
  const unchanged =
    JSON.stringify(withoutEffects(variant, rootEffects)) ===
    JSON.stringify(withoutEffects(project, rootEffects));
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

/** The root's effect packages, which a recorded scene loads when a selection names their effect. */
function effectPackageIds(project: ResolvedProject): Set<string> {
  const ids = (project.plugins ?? []).filter((plugin) => plugin.kind === 'effect').map(packageId);
  return new Set(ids);
}

function packageId(plugin: ResolvedPlugin): string {
  return `${plugin.kind}:${plugin.package}:${plugin.digest}`;
}

/**
 * Everything an effect selection leaves unchanged: not its routes, nor the whole-set reads, nor
 * the root's effect packages that a recorded scene loads to apply a selected package effect. The
 * root keeps its own packages, identities included, so a package that changed is noticed.
 */
function withoutEffects({ scenes, ...project }: ResolvedProject, rootEffects: Set<string>) {
  return {
    ...appearanceWithoutEffects(project),
    plugins: project.plugins ?? [],
    scenes: scenes?.map(({ at, scene }) => ({
      at,
      scene: {
        ...appearanceWithoutEffects(scene),
        plugins: (scene.plugins ?? []).filter((plugin) => !rootEffects.has(packageId(plugin))),
      },
    })),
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
  };
}

function effectDefaultRoutes(scene: Pick<SceneProject, 'plugins'>) {
  const catalog = sceneEffectCatalog(scene);
  const routes = catalog.names().flatMap((name) => catalog.get(name).routes);
  return new Set(routes.map((route) => JSON.stringify(route)));
}
