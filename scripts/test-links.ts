import { symlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { TestContext } from 'vite-plus/test';

// Windows junctions exercise directory links without requiring Developer Mode.
export function linkDirectory(target: string, link: string) {
  if (process.platform === 'win32')
    return symlink(resolve(dirname(link), target), link, 'junction');
  return symlink(target, link, 'dir');
}

export async function linkFile(target: string, link: string, context: TestContext) {
  try {
    await symlink(target, link, 'file');
  } catch (error) {
    if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EPERM')
      throw error;
    context.skip(
      'Creating file symlinks requires Developer Mode or symlink privileges on Windows.',
    );
  }
}
