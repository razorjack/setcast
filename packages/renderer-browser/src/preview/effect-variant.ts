import { posix } from 'node:path';
import { sceneEffectCatalog } from '@setcast/core/node';
import {
  effectRoutes,
  resolveEffectConfig,
  SetcastError,
  type EffectConfig,
  type ModRoute,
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

/** Whether the variant has the revision's effect parameters and routes, apart from the selection. */
function selectedFrom(variant: SceneProject, published: SceneProject | undefined): boolean {
  if (!published) return false;
  const catalog = sceneEffectCatalog(variant);
  const parameters = variant.effects.every((config) => {
    const own = published.effects.find((entry) => entry.name === config.name);
    const expected = own ?? defaultConfig(variant, config.name, catalog);
    return JSON.stringify(config) === JSON.stringify(expected);
  });
  return parameters && sameRoutes(variant, published);
}

/**
 * The effect switched on by name alone, with its default media rebased the way the loader rebases
 * a recorded scene's media: a scene's packages resolve from the scene's directory.
 */
function defaultConfig(
  scene: SceneProject,
  name: string,
  catalog: ReturnType<typeof sceneEffectCatalog>,
): EffectConfig {
  const config = resolveEffectConfig({ name }, 'effects', catalog);
  const plugin = scene.plugins?.find((entry) => entry.kind === 'effect' && entry.name === name);
  for (const field of plugin?.assets ?? []) {
    const path = config[field];
    if (typeof path === 'string') config[field] = posix.join(plugin!.resolveFrom, path);
  }
  return config;
}

/**
 * The loader writes the theme's routes, then the effects' default routes, then the project's. The
 * two sides match when replacing one side's block of effect routes with the other's, at the same
 * position, makes them equal; removing every route that equals a default would also remove an
 * authored route the revision does not have yet.
 */
function sameRoutes(variant: SceneProject, published: SceneProject): boolean {
  const variantRoutes = variant.modulation.map(routeKey);
  const publishedRoutes = published.modulation.map(routeKey);
  const variantBlock = effectRoutes(variant.effects, sceneEffectCatalog(variant)).map(routeKey);
  const publishedBlock = effectRoutes(published.effects, sceneEffectCatalog(published)).map(
    routeKey,
  );
  const shared = Math.min(
    variantRoutes.length - variantBlock.length,
    publishedRoutes.length - publishedBlock.length,
  );
  for (let start = 0; start <= shared; start += 1) {
    const variantRest = withoutBlock(variantRoutes, variantBlock, start);
    const publishedRest = withoutBlock(publishedRoutes, publishedBlock, start);
    if (variantRest !== null && variantRest === publishedRest) return true;
  }
  return false;
}

function withoutBlock(routes: string[], block: string[], start: number): string | null {
  const found = block.every((route, offset) => routes[start + offset] === route);
  if (!found) return null;
  return JSON.stringify(routes.toSpliced(start, block.length));
}

const routeKey = (route: ModRoute) => JSON.stringify(route);

/** The root's effect packages, which a recorded scene loads when a selection names their effect. */
function effectPackageIds(project: ResolvedProject): Set<string> {
  const ids = (project.plugins ?? []).filter((plugin) => plugin.kind === 'effect').map(packageId);
  return new Set(ids);
}

function packageId(plugin: ResolvedPlugin): string {
  return `${plugin.kind}:${plugin.package}:${plugin.digest}`;
}

/**
 * Everything an effect selection leaves unchanged: not its parameters or routes (`selectedFrom`
 * checks those), nor the whole-set reads, nor the root's effect packages that a recorded scene
 * loads to apply a selected package effect. The root keeps its own packages, identities included,
 * so a package that changed is noticed.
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
  modulation: _modulation,
  plugins: _plugins,
  ...scene
}: Scene) {
  return scene;
}
