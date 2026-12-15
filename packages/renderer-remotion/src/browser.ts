import { randomUUID } from 'node:crypto';
import { symlink, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { openBrowser } from '@remotion/renderer';
import type { GraphicsBackend } from '@setcast/core';
import { graphicsOptions } from './graphics.ts';

// Deep pnpm installs can exceed MAX_PATH. An extended executable path lets
// Windows spawn Chrome, but Chrome still fails to find its adjacent ICU data.
export async function launchChrome(path: string | null, gl?: GraphicsBackend, quiet = false) {
  let link: string | undefined;
  if (process.platform === 'win32' && path && path.length >= 260) {
    link = join(tmpdir(), `setcast-chrome-${randomUUID()}`);
    await symlink(dirname(path), link, 'junction');
    path = join(link, basename(path));
  }
  try {
    const browser = await openBrowser('chrome', {
      browserExecutable: path,
      chromiumOptions: graphicsOptions(gl),
      logLevel: quiet ? 'error' : undefined,
    });
    const close = async () => {
      try {
        await browser.close({ silent: true });
      } finally {
        if (link) await unlink(link);
      }
    };
    let closing: Promise<void> | undefined;
    return { browser, close: () => (closing ??= close()) };
  } catch (error) {
    if (link) await unlink(link);
    throw error;
  }
}
