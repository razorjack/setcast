import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import { loadCss } from './css.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'setcast-css-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test('inlines file URLs without resolving comments, strings, fragments, or schemes', async () => {
  await mkdir(join(dir, 'fonts'));
  await writeFile(join(dir, 'fonts/x.woff2'), 'font');
  await writeFile(join(dir, 'fonts/cover (final).png'), 'image');
  await writeFile(join(dir, 'filters.svg'), '<svg/>');
  const file = join(dir, 'theme.css');
  await writeFile(
    file,
    [
      '/* url(missing.png) */',
      '.quote::after { content: "url(missing.png)" }',
      '@font-face { src: url(fonts/x.woff2) }',
      '.art { background: URL("fonts/cover (final).png?v=2#cover") }',
      '.clip { clip-path: url(#shape) }',
      '.filter { filter: url(filters.svg?v=2#grain) }',
      '.remote { background: url(blob:example) }',
      '.data { background: url("data:image/svg+xml,<svg viewBox=(0)></svg>") }',
    ].join('\n'),
  );

  const css = await loadCss(file);
  expect(css).toContain('data:font/woff2;base64,');
  expect(css).toContain('data:image/png;base64,');
  expect(css).toContain('url(#shape)');
  expect(css).toContain('url("data:image/svg+xml;base64,PHN2Zy8+#grain")');
  expect(css).toContain('url(blob:example)');
  expect(css).toContain('data:image/svg+xml,<svg viewBox=(0)></svg>');
  expect(css).toContain('content: "url(missing.png)"');
});

test('names a missing file referenced by the stylesheet', async () => {
  const file = join(dir, 't.css');
  await writeFile(file, '@font-face { src: url(nope.woff2) }');

  await expect(loadCss(file)).rejects.toMatchObject({
    message: 't.css references nope.woff2, which does not exist',
    hint: `url() paths are relative to the stylesheet. Expected it at ${join(dir, 'nope.woff2')}.`,
    cause: expect.objectContaining({ code: 'ENOENT' }),
  });
});
