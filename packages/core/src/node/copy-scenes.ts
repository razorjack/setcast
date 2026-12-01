import { existsSync } from 'node:fs';
import { copyFile, cp, lstat, mkdir, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pluginAssets } from '../plugins.ts';
import type { SceneProject } from '../project.ts';
import { SetcastError } from '../errors.ts';

export async function sceneDirectory(root: string, preset: string): Promise<string> {
  const source = await realpath(resolve(root, preset));
  const inside = relative(await realpath(root), source);
  if (!inside || isAbsolute(preset) || outside(inside))
    throw new SetcastError(
      `Scene directory leaves the project or names its root: ${preset}`,
      'Keep each saved scene in its own directory inside the project.',
    );
  return source;
}

/**
 * Presets contain copied media, so links are unnecessary and must not escape on relocation.
 * `node_modules` and the `packages` directories (local plugin packages, which the copied YAML
 * keeps naming in place) are left out, except the `media` files the scene uses from them.
 */
export async function copySceneDirectory(
  source: string,
  target: string,
  { packages = [], media = [] }: { packages?: readonly string[]; media?: readonly string[] } = {},
) {
  if (!outside(relative(source, target)))
    throw new SetcastError(
      'Cannot copy a scene into itself.',
      'Choose a separate saved-scene directory.',
    );
  await cp(source, target, {
    recursive: true,
    filter: async (path) => {
      if (basename(path) === 'node_modules' || (await listedPackage(path, packages))) return false;
      const info = await lstat(path);
      if (!info.isFile() && !info.isDirectory())
        throw new SetcastError(
          `Cannot copy scene entry ${path}.`,
          'Replace symbolic links and special files with regular files.',
        );
      return true;
    },
  });
  await copyLeftOutMedia(source, target, media);
}

/** Media files inside the scene that the copy left out with a package directory. */
async function copyLeftOutMedia(source: string, target: string, media: readonly string[]) {
  for (const file of media) {
    const inside = relative(source, await realpath(file));
    if (outside(inside)) continue;
    const destination = join(target, inside);
    if (existsSync(destination)) continue;
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(file, destination);
  }
}

/** The media files a loaded scene uses, as absolute paths; its paths are relative to `root`. */
export function sceneMedia(root: string, scene: Omit<SceneProject, 'scenes'>): string[] {
  const paths = [scene.background, scene.branding?.logo];
  for (const asset of pluginAssets(scene)) paths.push(asset.value as string | undefined);
  const files = paths.filter((path): path is string => typeof path === 'string');
  return files.map((path) => resolve(root, path));
}

/** Whether `path`, or the directory a link at `path` names, is one of the `packages`. */
async function listedPackage(path: string, packages: readonly string[]): Promise<boolean> {
  if (!packages.length) return false;
  const real = await realpath(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  return real !== null && packages.includes(real);
}

function outside(path: string) {
  return path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path);
}
