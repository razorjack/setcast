import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vite-plus/test';
import { extendTheme, type Theme } from '../theme.ts';
import { retargetThemeClass, themeStylesheet } from './themes.ts';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

test('retargeting replaces the class selector, also inside a string', () => {
  const css = `.setcast.theme-rust .sc-title { color: red; }\n.sc-panel::after { content: ".theme-rust"; }`;
  expect(retargetThemeClass(css, 'rust', 'iron')).toBe(
    `.setcast.theme-iron .sc-title { color: red; }\n.sc-panel::after { content: ".theme-iron"; }`,
  );
});

test("retargeting leaves longer class names alone, so a child may extend its parent's name", () => {
  const css = '.theme-rust .a {} .theme-rusty .b {} .theme-rust-dark .c {}';
  expect(retargetThemeClass(css, 'rust', 'rust-dark')).toBe(
    '.theme-rust-dark .a {} .theme-rusty .b {} .theme-rust-dark .c {}',
  );
});

test("a bare spelling of the parent's class is refused with the form found", () => {
  for (const [css, form] of [
    [".setcast[class~='theme-rust'] { color: red; }", ".setcast[class~='theme-rust']"],
    ['.a { content: "theme-rust"; }', '"theme-rust"'],
  ])
    expect(() => retargetThemeClass(css!, 'rust', 'iron')).toThrow(
      `Theme "iron" extends "rust", whose stylesheet names its class as ${JSON.stringify(form)}.`,
    );
  expect(retargetThemeClass('.a { background: url(theme-rusty.png); }', 'rust', 'iron')).toBe(
    '.a { background: url(theme-rusty.png); }',
  );
});

test("a chain composes each ancestor's stylesheet first, retargeted to the derived theme", async () => {
  const root = await mkdtemp(join(tmpdir(), 'setcast-themes-'));
  roots.push(root);
  const theme = async (name: string, css: string, parent?: Theme): Promise<Theme> => {
    await writeFile(join(root, `${name}.css`), css);
    const own: Theme = { name, cssFile: join(root, `${name}.css`), modulation: [] };
    return parent ? extendTheme(parent, own) : own;
  };
  const base = await theme('base', '.theme-base { --a: 1; }');
  const middle = await theme('middle', '.theme-middle { --b: 2; }', base);
  const leaf = await theme('leaf', '.theme-leaf { --c: 3; }', middle);
  expect(await themeStylesheet(leaf)).toBe(
    '.theme-leaf { --a: 1; }\n.theme-leaf { --b: 2; }\n.theme-leaf { --c: 3; }',
  );
});

test('extendTheme appends routes and inherits each default the child leaves undefined', () => {
  const parent: Theme = {
    name: 'parent',
    description: 'Parent',
    cssFile: '/parent.css',
    modulation: [{ source: 'bass', target: 'glow' }],
    visualizer: { name: 'radial' },
    effects: [{ name: 'grain' }],
    tracklist: { after: 2 },
  };
  const child = extendTheme(parent, {
    name: 'child',
    cssFile: '/child.css',
    modulation: [{ source: 'highs', target: 'glow' }],
    visualizer: [],
  });
  expect(child).toEqual({
    name: 'child',
    cssFile: '/child.css',
    modulation: [
      { source: 'bass', target: 'glow' },
      { source: 'highs', target: 'glow' },
    ],
    visualizer: [],
    effects: [{ name: 'grain' }],
    tracklist: { after: 2 },
    parent,
  });
  expect(child.description).toBeUndefined();
  expect(
    extendTheme(parent, { name: 'quiet', cssFile: '/quiet.css', modulation: [], tracklist: false })
      .tracklist,
  ).toBe(false);
});
