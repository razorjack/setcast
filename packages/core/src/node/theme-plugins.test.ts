import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, test } from 'vite-plus/test';
import { parse } from 'yaml';
import type { Theme } from '../theme.ts';
import { loadLiveProject } from './live.ts';
import { loadPlugins } from './plugins.ts';
import { loadProject } from './project.ts';
import { saveScene } from './save-scene.ts';
import { themeCatalog } from './themes.ts';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const zod = JSON.stringify(import.meta.resolve('zod'));

async function writeFiles(directory: string, files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(directory, name)), { recursive: true });
    await writeFile(join(directory, name), text);
  }
}

/** A built-in table with one theme, as `@setcast/themes` provides them. */
async function workspace() {
  const root = await mkdtemp(join(tmpdir(), 'setcast-theme-plugins-'));
  roots.push(root);
  const project = join(root, 'project');
  await writeFiles(root, {
    'steel/theme.css': '.setcast.theme-steel { --accent: grey; }',
    'project/master.wav': '',
  });
  const steel: Theme = {
    name: 'steel',
    description: 'Brushed steel',
    cssFile: join(root, 'steel/theme.css'),
    modulation: [{ source: 'bass', target: 'glow', range: [0, 1] }],
    visualizer: { name: 'radial' },
    effects: [{ name: 'grain' }],
    tracklist: { after: 2 },
  };
  const themes = { steel };
  const load = (config: string, options: { theme?: string; effects?: string[] } = {}) =>
    writeFile(join(project, 'setcast.yaml'), config).then(() =>
      loadProject(project, { themes, probeDuration: async () => 10, ...options }),
    );
  return { root, project, themes, load };
}

const recorded = (lines: string) =>
  `audio: master.wav\nplays: [{ at: 0, title: A }]\n${lines.trim()}\n`;

/** A package with only a ./setcast entry, so it can provide themes and importers alone. */
async function themePackage(directory: string, name: string, themes: string, files = {}) {
  await writeFiles(directory, {
    'package.json': JSON.stringify({
      name,
      type: 'module',
      exports: { './setcast': './schema.js' },
    }),
    'schema.js': `export default { apiVersion: 1, themes: ${themes} };`,
    'theme.css': `.theme-${name} { --own: 1; }`,
    ...files,
  });
}

test('a package theme extends a built-in: retargeted CSS, inherited defaults, no browser entry', async () => {
  const { project, load } = await workspace();
  await themePackage(
    join(project, 'plugins/foundry'),
    'foundry',
    `[{ name: 'foundry', description: 'Cast iron', css: './foundry.css', extends: 'steel',
        modulation: [{ source: 'highs', target: 'glow', range: [0, 2] }] }]`,
    { 'foundry.css': '.setcast.theme-foundry { --accent: orange; }' },
  );
  const loaded = await load(recorded('theme: foundry\nplugins: [./plugins/foundry]'));
  expect(loaded.project.theme).toBe('foundry');
  expect(loaded.project.css).toContain(
    '.setcast.theme-foundry { --accent: grey; }\n.setcast.theme-foundry { --accent: orange; }',
  );
  expect(loaded.project.css).not.toContain('theme-steel');
  expect(loaded.project.visualizers.map((block) => block.name)).toEqual(['radial']);
  expect(loaded.project.effects.map((block) => block.name)).toEqual(['grain']);
  expect(loaded.project.tracklist).toEqual({ before: 2, after: 2 });
  expect(loaded.project.modulation.filter((route) => route.target === 'glow')).toMatchObject([
    { source: 'bass', range: [0, 1] },
    { source: 'highs', range: [0, 2] },
  ]);
  expect(loaded.project.plugins).toBeUndefined();
  expect(loaded.packageThemes).toEqual([
    { name: 'foundry', description: 'Cast iron', package: 'foundry' },
  ]);
});

test("a child's defaults replace its parent's, an empty list and false included", async () => {
  const { project, load } = await workspace();
  await themePackage(
    join(project, 'plugins/bare'),
    'bare',
    `[{ name: 'bare', css: './theme.css', extends: 'steel', visualizer: [], effects: [], tracklist: false }]`,
  );
  const { project: loaded } = await load(recorded('theme: bare\nplugins: [./plugins/bare]'));
  expect(loaded.visualizers).toEqual([]);
  expect(loaded.effects).toEqual([]);
  expect(loaded.tracklist).toBeNull();
});

test('extends reaches a theme of another package in any listing order, through a chain', async () => {
  const { project, load } = await workspace();
  await themePackage(
    join(project, 'plugins/cinder'),
    'cinder',
    `[{ name: 'cinder', css: './theme.css', extends: 'foundry' }]`,
  );
  await themePackage(
    join(project, 'plugins/foundry'),
    'foundry',
    `[{ name: 'foundry', css: './theme.css', extends: 'steel', effects: [] }]`,
  );
  const { project: loaded } = await load(
    recorded('theme: cinder\nplugins: [./plugins/cinder, ./plugins/foundry]'),
  );
  expect(loaded.css).toContain(
    '.setcast.theme-cinder { --accent: grey; }\n.theme-cinder { --own: 1; }\n.theme-cinder { --own: 1; }',
  );
  expect(loaded.effects).toEqual([]);
  expect(loaded.visualizers.map((block) => block.name)).toEqual(['radial']);
});

test('a cycle and an unknown parent fail when the theme is named; a reserved or taken name at once', async () => {
  const { project, themes } = await workspace();
  const theme = (name: string, extend?: string) => ({
    package: `pkg-${name}`,
    cssFile: join(project, 'x.css'),
    definition: { name, css: './x.css', ...(extend ? { extends: extend } : {}) },
  });
  const find = (themeList: ReturnType<typeof theme>[], name: string) =>
    themeCatalog(themes, themeList).find(name);
  expect(() => find([theme('a', 'b'), theme('b', 'a')], 'b')).toThrow(
    'Theme "a" from pkg-a extends "b", which leads back to it: b extends a extends b.',
  );
  expect(() => find([theme('a', 'a')], 'a')).toThrow(
    'Theme "a" from pkg-a extends "a", which leads back to it: a extends a.',
  );
  expect(find([theme('constructor')], 'constructor')).toMatchObject({
    name: 'constructor',
    package: 'pkg-constructor',
  });
  expect(find([theme('a')], 'toString')).toBeUndefined();
  expect(() => find([theme('a', 'toString')], 'a')).toThrow(
    'Theme "a" from pkg-a extends "toString", which is not a theme.',
  );
  expect(() => find([theme('a', 'nope')], 'a')).toThrow(
    expect.objectContaining({
      message: 'Theme "a" from pkg-a extends "nope", which is not a theme.',
      hint: 'Name a built-in theme or a theme of a package listed in plugins:. Themes: steel, a.',
    }),
  );
  expect(find([theme('a', 'nope'), theme('b', 'steel')], 'b')).toMatchObject({
    name: 'b',
    parent: { name: 'steel' },
  });
  expect(() => themeCatalog(themes, [theme('all')])).toThrow(
    'Plugin "pkg-all" provides theme "all", a name Setcast reserves: setcast still --theme all selects every theme.',
  );
  expect(() => themeCatalog(themes, [theme('steel')])).toThrow(
    'Plugin "pkg-steel" provides theme "steel", which is already a built-in theme.',
  );
  expect(() => themeCatalog(themes, [theme('a'), { ...theme('a'), package: 'other' }])).toThrow(
    'Plugin "other" provides theme "a", which is already a theme of "pkg-a".',
  );
});

test('a theme default may name a plugin of another listed package; a missing one names the theme', async () => {
  const { project, load } = await workspace();
  await writeFiles(join(project, 'plugins/embers'), {
    'package.json': JSON.stringify({
      name: 'embers',
      type: 'module',
      exports: { './setcast': './schema.js', './setcast/browser': './browser.js' },
    }),
    'schema.js': `import { z } from ${zod};
      export default { apiVersion: 1, visualizers: [{ name: 'embers', audio: false, schema: z.strictObject({ name: z.literal('embers') }) }] };`,
    'browser.js': 'export default { visualizers: {} };',
  });
  await themePackage(
    join(project, 'plugins/foundry'),
    'foundry',
    `[{ name: 'foundry', css: './theme.css', visualizer: [{ name: 'embers' }] }]`,
  );
  const { project: loaded } = await load(
    recorded('theme: foundry\nplugins: [./plugins/foundry, ./plugins/embers]'),
  );
  expect(loaded.visualizers.map((block) => block.name)).toEqual(['embers']);
  expect(loaded.plugins?.map((plugin) => plugin.package)).toEqual(['embers']);
  await expect(
    load(recorded('theme: foundry\nplugins: [./plugins/foundry]')),
  ).rejects.toMatchObject({
    message: expect.stringMatching(
      /^Theme "foundry" from foundry has an invalid default visualizer: visualizer\[0\]\.name Unknown visualizer "embers"/,
    ),
    hint: 'List the plugin package that provides visualizer "embers" in plugins:, or set visualizer: in the project to replace the theme\'s default.',
  });
});

test("a theme's stylesheet passes the plugin stylesheet checks, worded for a theme", async () => {
  const { project } = await workspace();
  const cases: [string, string, Record<string, string>, string][] = [
    [
      'missing',
      `[{ name: 'missing' }]`,
      {},
      "themes[0].css: css must be the path of the theme's stylesheet",
    ],
    [
      'outside',
      `[{ name: 'outside', css: '../x.css' }]`,
      {},
      'gives theme outside the stylesheet "../x.css", which is outside the package.',
    ],
    [
      'loud',
      `[{ name: 'loud', css: './theme.css' }]`,
      { 'theme.css': '.a { color: red !important; }' },
      'gives theme loud the stylesheet "./theme.css", which contains !important.',
    ],
    [
      'imports',
      `[{ name: 'imports', css: './theme.css' }]`,
      { 'theme.css': '@import "./b.css";' },
      'which contains @import.',
    ],
    [
      'extra',
      `[{ name: 'extra', css: './theme.css', colour: 'red' }]`,
      {},
      'themes[0]: Unknown key "colour". A plugin takes: name, description, css, extends, modulation, visualizer, effects, tracklist.',
    ],
    [
      'upper',
      `[{ name: 'Upper', css: './theme.css' }]`,
      {},
      'themes[0].name: Names start with a lowercase letter',
    ],
  ];
  for (const [name, themes, files, message] of cases) {
    await themePackage(join(project, `plugins/${name}`), name, themes, files);
    await expect(loadPlugins(project, [`./plugins/${name}`])).rejects.toThrow(message);
  }
  await expect(loadPlugins(project, ['./plugins/loud'])).rejects.toMatchObject({
    hint: "An important declaration in a theme would beat the project's css: file, which must win over the theme. Remove !important; raise specificity instead.",
  });
});

test('an invalid route in a package theme names the theme and its package', async () => {
  const { project, load } = await workspace();
  await themePackage(
    join(project, 'plugins/foundry'),
    'foundry',
    `[{ name: 'foundry', css: './theme.css', modulation: [{ source: 'nope', target: 'glow' }] }]`,
  );
  await expect(load(recorded('theme: foundry\nplugins: [./plugins/foundry]'))).rejects.toThrow(
    /^Theme "foundry" from foundry has an invalid modulation route: \[0\]\.source/,
  );
});

test('an invalid default that a derived theme inherits names the ancestor that declares it', async () => {
  const { project, load } = await workspace();
  let packages = 0;
  /** A load of foundry, which extends cast; each case gets its own package directories. */
  const loadFoundry = async (
    castDefaults: string,
    foundryRoutes = "[{ source: 'bass', target: 'glow' }]",
  ) => {
    packages += 1;
    await themePackage(
      join(project, `plugins/cast-${packages}`),
      'cast',
      `[{ name: 'cast', css: './theme.css', ${castDefaults} }]`,
    );
    await themePackage(
      join(project, `plugins/foundry-${packages}`),
      'foundry',
      `[{ name: 'foundry', css: './theme.css', extends: 'cast', modulation: ${foundryRoutes} }]`,
    );
    return load(
      recorded(
        `theme: foundry\nplugins: [./plugins/foundry-${packages}, ./plugins/cast-${packages}]`,
      ),
    );
  };
  await expect(loadFoundry(`visualizer: [{ name: 'nope' }]`)).rejects.toThrow(
    /^Theme "cast" from cast has an invalid default visualizer: visualizer\[0\]\.name Unknown visualizer "nope"/,
  );
  await expect(loadFoundry(`effects: [{ name: 'nope' }]`)).rejects.toThrow(
    /^Theme "cast" from cast has an invalid default effect/,
  );
  await expect(loadFoundry(`tracklist: { before: -1 }`)).rejects.toThrow(
    'Theme "cast" from cast has an invalid default tracklist: before before must be a whole number of listings from 0 to 99. The theme declares {"before":-1}.',
  );
  await expect(
    loadFoundry(`modulation: [{ source: 'bass', target: 'a' }, { source: 'nope', target: 'b' }]`),
  ).rejects.toThrow(/^Theme "cast" from cast has an invalid modulation route: \[1\]\.source/);
  await expect(
    loadFoundry(
      `modulation: [{ source: 'bass', target: 'a' }]`,
      "[{ source: 'bass', target: 'b' }, { source: 'nope', target: 'c' }]",
    ),
  ).rejects.toThrow(/^Theme "foundry" from foundry has an invalid modulation route: \[1\]\.source/);
});

test('the unknown-theme error lists package themes; --theme selects one', async () => {
  const { project, load } = await workspace();
  await themePackage(
    join(project, 'plugins/foundry'),
    'foundry',
    `[{ name: 'foundry', css: './theme.css' }]`,
  );
  await expect(load(recorded('theme: neon\nplugins: [./plugins/foundry]'))).rejects.toMatchObject({
    hint: expect.stringContaining('Themes: steel, foundry.'),
  });
  const chosen = await load(recorded('theme: steel\nplugins: [./plugins/foundry]'), {
    theme: 'foundry',
  });
  expect(chosen.project.theme).toBe('foundry');
});

test('a live project names a package theme; a scene saved under it loads without the package', async () => {
  const { project, themes } = await workspace();
  await themePackage(
    join(project, 'plugins/foundry'),
    'foundry',
    `[{ name: 'foundry', css: './theme.css', extends: 'steel', visualizer: [] }]`,
  );
  await writeFile(join(project, 'live.yaml'), 'theme: foundry\nplugins: [./plugins/foundry]\n');
  const live = await loadLiveProject(project, { themes });
  expect(live.project.theme).toBe('foundry');
  expect(live.packageThemes.map((theme) => theme.name)).toEqual(['foundry']);
  const saved = await saveScene(project, live.project, { theme: 'foundry', art: 'project' });
  const written = parse(await readFile(join(project, saved.directory, 'live.yaml'), 'utf8'));
  expect(written.theme).toBe('./foundry.css');
  expect(written.plugins).toBeUndefined();
  await rm(join(project, 'plugins/foundry'), { recursive: true });
  const restored = await loadLiveProject(join(project, saved.directory));
  expect(restored.project.theme).toBe('foundry');
  expect(restored.project.css).toContain('.setcast.theme-foundry { --accent: grey; }');
  expect(restored.project.css).not.toContain('theme-steel');
});

test("a scene saved under a mixed package's theme whose parent comes from a theme-only package reloads", async () => {
  const { project, themes } = await workspace();
  await writeFiles(join(project, 'plugins/forge'), {
    'package.json': JSON.stringify({
      name: 'forge',
      type: 'module',
      exports: { './setcast': './schema.js', './setcast/browser': './browser.js' },
    }),
    'schema.js': `import { z } from ${zod};
      export default { apiVersion: 1,
        visualizers: [{ name: 'sparks', audio: false, schema: z.strictObject({ name: z.literal('sparks') }) }],
        themes: [{ name: 'foundry', css: './theme.css', extends: 'slate', visualizer: [{ name: 'sparks' }] }] };`,
    'browser.js': 'export default { visualizers: {} };',
    'theme.css': '.theme-foundry { --own: 1; }',
  });
  await themePackage(
    join(project, 'plugins/slate'),
    'slate',
    `[{ name: 'slate', css: './theme.css', extends: 'steel' }]`,
  );
  await writeFile(
    join(project, 'live.yaml'),
    'theme: foundry\nplugins: [./plugins/forge, ./plugins/slate]\n',
  );
  const live = await loadLiveProject(project, { themes });
  const saved = await saveScene(project, live.project, { theme: 'foundry', art: 'project' });
  const scene = join(project, saved.directory);
  expect(parse(await readFile(join(scene, 'live.yaml'), 'utf8')).plugins).toEqual([
    '../plugins/forge',
  ]);
  await rm(join(project, 'plugins/slate'), { recursive: true });
  const restored = await loadLiveProject(scene, { themes });
  expect(restored.project.theme).toBe('foundry');
  expect(restored.project.visualizers.map((block) => block.name)).toEqual(['sparks']);
  await writeFile(join(scene, 'live.yaml'), 'theme: foundry\nplugins: [../plugins/forge]\n');
  await expect(loadLiveProject(scene, { themes })).rejects.toThrow(
    'Theme "foundry" from forge extends "slate", which is not a theme.',
  );
});

test("a scene that loads a root package for its effects gains none of the package's themes", async () => {
  const { project, themes } = await workspace();
  await writeFiles(join(project, 'plugins/kit'), {
    'package.json': JSON.stringify({
      name: 'kit',
      type: 'module',
      exports: { './setcast': './schema.js', './setcast/browser': './browser.js' },
    }),
    'schema.js': `import { effectSchema } from ${JSON.stringify(import.meta.resolve('../index.ts'))};
      export default { apiVersion: 1, effects: [{ name: 'kit-tint', schema: effectSchema('kit-tint', 1, {}) }],
        themes: [{ name: 'kit', css: './theme.css' }] };`,
    'browser.js': 'export default { effects: {} };',
    'theme.css': '.theme-kit {}',
  });
  await writeFiles(project, { 'scene/live.yaml': 'theme: kit\n' });
  await expect(
    loadLiveProject(join(project, 'scene'), {
      themes,
      effectPackages: { from: project, entries: ['./plugins/kit'] },
    }),
  ).rejects.toThrow('Unknown theme "kit"');
});

test("a scene's theme-only copy of a package may differ from the root's copy that provides effects", async () => {
  const { project, themes } = await workspace();
  await writeFiles(join(project, 'plugins/kit'), {
    'package.json': JSON.stringify({
      name: 'kit',
      type: 'module',
      exports: { './setcast': './schema.js', './setcast/browser': './browser.js' },
    }),
    'schema.js': `import { effectSchema } from ${JSON.stringify(import.meta.resolve('../index.ts'))};
      export default { apiVersion: 1, effects: [{ name: 'kit-tint', schema: effectSchema('kit-tint', 1, {}) }] };`,
    'browser.js': 'export default { effects: {} };',
  });
  await themePackage(
    join(project, 'scene/plugins/kit'),
    'kit',
    `[{ name: 'kit', css: './theme.css' }]`,
  );
  await writeFiles(project, { 'scene/live.yaml': 'theme: kit\nplugins: [./plugins/kit]\n' });
  const scene = await loadLiveProject(join(project, 'scene'), {
    themes,
    effectPackages: { from: project, entries: ['./plugins/kit'] },
  });
  expect(scene.project.theme).toBe('kit');
  expect(scene.project.plugins?.map((plugin) => plugin.name)).toEqual(['kit-tint']);

  await writeFile(
    join(project, 'setcast.yaml'),
    recorded('theme: steel\nplugins: [./plugins/kit]\nscenes: [{ at: 1, preset: scene }]'),
  );
  const effects = ['kit-tint'];
  const { project: root } = await loadProject(project, {
    themes,
    effects,
    probeDuration: async () => 10,
  });
  await expect(
    saveScene(project, root, { theme: root.theme, art: 'project', effects }),
  ).rejects.toMatchObject({
    message:
      'Scene scene lists package "kit" as ./plugins/kit, but the effect "kit-tint" selected for every scene comes from the project\'s copy of it (../plugins/kit from the scene). A saved scene can list only one copy of a package.',
    hint: 'Switch off effect "kit-tint" before saving, or let the project and the scene use the same copy of "kit".',
  });
});

test('a copied scene leaves out a theme-only local package it lists and still names it', async () => {
  const { project, themes } = await workspace();
  await themePackage(
    join(project, 'scenes/a/plugins/foundry'),
    'foundry',
    `[{ name: 'foundry', css: './theme.css', extends: 'steel' }]`,
  );
  await writeFiles(project, {
    'scenes/a/live.yaml': 'theme: foundry\nplugins: [./plugins/foundry]\n',
    'setcast.yaml': recorded('theme: steel\nscenes: [{ at: 1, preset: scenes/a }]'),
  });
  const options = { themes, probeDuration: async () => 10 };
  const { project: loaded } = await loadProject(project, options);
  const saved = await saveScene(project, loaded, { theme: loaded.theme, art: 'project' });
  const copy = join(project, saved.directory, 'scenes/0');
  await expect(readFile(join(copy, 'plugins/foundry/schema.js'))).rejects.toMatchObject({
    code: 'ENOENT',
  });
  expect(parse(await readFile(join(copy, 'live.yaml'), 'utf8')).plugins).toEqual([
    '../../../scenes/a/plugins/foundry',
  ]);
  const restored = await loadProject(join(project, saved.directory), options);
  expect(restored.project.scenes?.[0]?.scene.theme).toBe('foundry');
});

test("a saved scene's manifest records an installed theme-only package that a copied scene names", async () => {
  const { project, themes } = await workspace();
  await themePackage(
    join(project, 'node_modules/slate'),
    'slate',
    `[{ name: 'slate', css: './theme.css' }]`,
    {
      'package.json': JSON.stringify({
        name: 'slate',
        version: '1.2.3',
        type: 'module',
        exports: { './setcast': './schema.js' },
      }),
    },
  );
  await writeFiles(project, {
    'scenes/a/live.yaml': 'theme: slate\nplugins: [slate]\n',
    'setcast.yaml': recorded('theme: steel\nscenes: [{ at: 1, preset: scenes/a }]'),
  });
  const options = { themes, probeDuration: async () => 10 };
  const { project: loaded } = await loadProject(project, options);
  const saved = await saveScene(project, loaded, { theme: loaded.theme, art: 'project' });
  const manifest = JSON.parse(
    await readFile(join(project, saved.directory, 'package.json'), 'utf8'),
  );
  expect(manifest.dependencies).toEqual({ slate: '1.2.3' });
});
