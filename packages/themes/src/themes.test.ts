import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vite-plus/test';
import { extendTheme } from '@setcast/core';
import { composeCss } from '@setcast/core/node';
import { themes } from './index.ts';

test('every built-in theme names its class only as .theme-<name>, so each one can be extended', async () => {
  const root = await mkdtemp(join(tmpdir(), 'setcast-built-in-themes-'));
  try {
    await writeFile(join(root, 'child.css'), '');
    const child = { name: 'child', cssFile: join(root, 'child.css'), modulation: [] };
    for (const theme of Object.values(themes)) {
      const css = await composeCss(extendTheme(theme, child), null);
      expect(css, theme.name).toContain('.theme-child');
      expect(css, theme.name).not.toMatch(new RegExp(`theme-${theme.name}(?![\\w-])`));
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
