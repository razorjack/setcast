import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, test } from 'vite-plus/test';
import { linkDirectory, linkFile } from '../../../../scripts/test-links.ts';
import { parse } from 'yaml';
import { loadPlugins, pluginRegistration, projectPlugins, rebasePluginEntry } from './plugins.ts';
import { stylesheetViolation } from './plugin-package.ts';
import { loadLiveProject } from './live.ts';
import { loadProject } from './project.ts';
import { saveScene } from './save-scene.ts';
import { PluginsSchema } from '../plugins.ts';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const zod = JSON.stringify(import.meta.resolve('zod'));
const core = JSON.stringify(import.meta.resolve('../index.ts'));

/** One visualizer and one effect, as the design's worked package. */
const pair = (css = '') => `
  import { z } from ${zod};
  import { effectSchema } from ${core};
  export default { apiVersion: 1,
    visualizers: [{ name: 'pair-pulse', audio: false, schema: z.strictObject({ name: z.literal('pair-pulse') }) ${css} }],
    effects: [{ name: 'pair-tint', schema: effectSchema('pair-tint', 1, {}) }] };
`;

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), 'setcast-plugin-packages-'));
  roots.push(root);
  const project = join(root, 'project');
  await mkdir(project);
  await writeFile(join(project, 'theme.css'), '.setcast { color: white; }');
  return { root, project };
}

async function writeFiles(directory: string, files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(directory, name)), { recursive: true });
    await writeFile(join(directory, name), text);
  }
}

const manifest = (fields: Record<string, unknown> = {}) =>
  JSON.stringify({
    name: 'pair',
    type: 'module',
    exports: { './setcast': './schema.js', './setcast/browser': './browser.js' },
    ...fields,
  });

async function localPackage(directory: string, schema = pair(), fields = {}) {
  await writeFiles(directory, {
    'package.json': manifest(fields),
    'schema.js': schema,
    'browser.js': 'export default {};',
  });
}

test('entries are installed package names or ./ and ../ paths with forward slashes', () => {
  const accepted = [
    'setcast-fx-leak',
    '@scope/pulse',
    '@scope/_pulse',
    './plugins/leak',
    '../house/leak',
  ];
  for (const entry of accepted) expect(PluginsSchema.safeParse([entry]).success).toBe(true);
  const rejected = [
    '/abs/leak',
    '~/leak',
    '.\\plugins\\leak',
    'https://example.com/leak',
    'leak@1.0.0',
    'plugins/leak',
    '..',
    'fx~leak',
    '_leak',
    '.leak',
    'node_modules',
    `${'a'.repeat(215)}`,
  ];
  for (const entry of rejected) {
    const parsed = PluginsSchema.safeParse([entry]);
    expect(parsed.error?.issues[0]?.message).toBe(
      `plugins entry ${JSON.stringify(entry)} is neither an installed package name nor a local package path. Write a package name such as setcast-fx-leak, or a path to a local package directory that starts with ./ or ../ and uses forward slashes, such as ./plugins/leak. Absolute paths, ~, backslashes, URLs and name@version are not accepted.`,
    );
  }
  expect(PluginsSchema.safeParse(['./a', './a']).error?.issues[0]?.message).toBe(
    'plugins lists "./a" more than once. List each package once.',
  );
});

test('a local package resolves from the listing file, inside or outside the project', async () => {
  const { root, project } = await workspace();
  await localPackage(join(project, 'plugins/pair'));
  await localPackage(join(root, 'house/shared'), pair(), { name: 'shared', version: '2.1.0' });
  const inside = await loadPlugins(project, ['./plugins/pair']);
  expect(inside.plugins).toEqual([
    expect.objectContaining({ kind: 'visualizer', name: 'pair-pulse', package: 'pair' }),
    expect.objectContaining({ kind: 'effect', name: 'pair-tint', package: 'pair' }),
  ]);
  expect(inside.plugins[0]).toMatchObject({ version: '0.0.0', entry: './plugins/pair' });
  expect(inside.visualizers.has('pair-pulse') && inside.effects.has('pair-tint')).toBe(true);
  const outside = await loadPlugins(project, ['../house/shared']);
  expect(outside.plugins[0]).toMatchObject({ package: 'shared', version: '2.1.0' });
});

test('a path entry must name a package directory that does not contain the project', async () => {
  const { root, project } = await workspace();
  await writeFile(join(project, 'file.js'), '');
  await mkdir(join(project, 'plugins/empty'), { recursive: true });
  await expect(loadPlugins(project, ['./plugins/missing'])).rejects.toMatchObject({
    message: expect.stringContaining('Plugin package ./plugins/missing does not exist'),
    hint: expect.stringContaining('relative to the directory of the file that lists them'),
  });
  await expect(loadPlugins(project, ['./file.js'])).rejects.toThrow(
    'Plugin package ./file.js is not a directory',
  );
  for (const entry of ['./', '../', '../project'])
    await expect(loadPlugins(project, [entry])).rejects.toThrow(
      `Plugin package ${entry} is the project directory or contains it`,
    );
  await expect(loadPlugins(project, ['./plugins/empty'])).rejects.toMatchObject({
    message: 'Plugin package ./plugins/empty has no package.json.',
  });
  await writeFiles(join(project, 'plugins/empty'), { 'package.json': '{"type":"module"}' });
  await expect(loadPlugins(project, ['./plugins/empty'])).rejects.toThrow(
    'Plugin package ./plugins/empty has no name in its package.json.',
  );
  await writeFiles(join(project, 'plugins/empty'), { 'package.json': '{"name":"Bad Name"}' });
  await expect(loadPlugins(project, ['./plugins/empty'])).rejects.toThrow(
    'Plugin package ./plugins/empty has an invalid name "Bad Name" in its package.json.',
  );
  await writeFiles(join(project, 'plugins/empty'), { 'package.json': '{"name":"empty"}' });
  await expect(loadPlugins(project, ['./plugins/empty'])).rejects.toMatchObject({
    message: 'Plugin package ./plugins/empty ("empty") does not export ./setcast.',
    hint: expect.stringContaining('"exports"'),
  });
  await localPackage(join(root, 'nobrowser'), pair(), {
    name: 'nobrowser',
    exports: { './setcast': './schema.js' },
  });
  await expect(loadPlugins(project, ['../nobrowser'])).rejects.toThrow(
    'Plugin package ../nobrowser ("nobrowser") does not export ./setcast/browser.',
  );
});

test('a local package without exports never loads another package of its name', async () => {
  const { project } = await workspace();
  await localPackage(join(project, 'node_modules/pair'), pair(), { version: '1.0.0' });
  await localPackage(join(project, 'plugins/pair'), pair(), { exports: undefined });
  await expect(loadPlugins(project, ['./plugins/pair'])).rejects.toMatchObject({
    message: expect.stringMatching(
      /^Plugin "pair" resolves \.\/setcast to .*node_modules.*outside the package/,
    ),
    hint: expect.stringContaining('"exports"'),
  });
});

test('entry files are plain JavaScript ES modules', async () => {
  const { project } = await workspace();
  await localPackage(join(project, 'plugins/pair'), pair(), { type: 'commonjs' });
  await expect(loadPlugins(project, ['./plugins/pair'])).rejects.toMatchObject({
    message: expect.stringMatching(
      /resolves \.\/setcast to .*schema\.js, which is not a JavaScript ES module\.$/,
    ),
    hint: expect.stringContaining('.mjs'),
  });
  await localPackage(join(project, 'plugins/ts'), pair(), {
    name: 'ts',
    exports: { './setcast': './schema.ts', './setcast/browser': './browser.js' },
  });
  await writeFile(join(project, 'plugins/ts/schema.ts'), pair());
  await expect(loadPlugins(project, ['./plugins/ts'])).rejects.toThrow(
    'which is not a JavaScript ES module.',
  );
  await localPackage(join(project, 'plugins/nested'), pair(), {
    name: 'nested',
    exports: { './setcast': './lib/schema.js', './setcast/browser': './browser.js' },
  });
  await writeFiles(join(project, 'plugins/nested/lib'), {
    'schema.js': pair(),
    'package.json': '{}',
  });
  await expect(loadPlugins(project, ['./plugins/nested'])).rejects.toThrow(
    join('lib', 'schema.js') + ', which is not a JavaScript ES module.',
  );
});

test("an entry file that links into the package's node_modules is not part of it", async (context) => {
  const { project } = await workspace();
  await localPackage(join(project, 'plugins/pair'));
  await writeFiles(join(project, 'plugins/pair/node_modules/dep'), { 'schema.js': pair() });
  await rm(join(project, 'plugins/pair/schema.js'));
  await linkFile('node_modules/dep/schema.js', join(project, 'plugins/pair/schema.js'), context);
  await expect(loadPlugins(project, ['./plugins/pair'])).rejects.toThrow(
    /node_modules[\\/]dep[\\/]schema\.js, which is outside the package .* or in its node_modules\./,
  );
});

test('a broken package boundary reports the package, the value and the fix', async () => {
  const { project } = await workspace();
  await writeFiles(join(project, 'plugins/null'), { 'package.json': 'null' });
  await expect(loadPlugins(project, ['./plugins/null'])).rejects.toMatchObject({
    message: expect.stringMatching(
      /plugins[\\/]null[\\/]package\.json is null, not a JSON object\.$/,
    ),
    hint: expect.stringContaining('"name"'),
  });
  await writeFiles(join(project, 'plugins/reserved'), {
    'package.json': '{"name":"node_modules"}',
  });
  await expect(loadPlugins(project, ['./plugins/reserved'])).rejects.toThrow(
    'has an invalid name "node_modules" in its package.json',
  );
  await writeFile(join(project, 'file.js'), '');
  await expect(loadPlugins(project, ['./file.js/child'])).rejects.toThrow(
    'Plugin package ./file.js/child does not exist',
  );
  await localPackage(join(project, 'plugins/target'), pair(), {
    name: 'target',
    exports: { './setcast': '../schema.js', './setcast/browser': './browser.js' },
  });
  await expect(loadPlugins(project, ['./plugins/target'])).rejects.toMatchObject({
    message:
      'Plugin package ./plugins/target ("target") does not export ./setcast (its exports map it to "../schema.js").',
    hint: expect.stringContaining('starts with ./'),
  });
  await mkdir(join(project, 'plugins/folder/package.json'), { recursive: true });
  await expect(loadPlugins(project, ['./plugins/folder'])).rejects.toMatchObject({
    message: expect.stringMatching(
      /plugins[\\/]folder[\\/]package\.json is a directory, not a file\.$/,
    ),
  });
});

test('two entries of one list may not name the same package', async () => {
  const { project } = await workspace();
  await localPackage(join(project, 'plugins/pair'));
  await localPackage(join(project, 'node_modules/pair'), pair(), { version: '1.0.0' });
  await expect(loadPlugins(project, ['./plugins/pair', 'pair'])).rejects.toMatchObject({
    message: 'plugins lists package "pair" twice: as ./plugins/pair and as pair.',
  });
});

test('a definition lists plugins per kind; the single-plugin form shows its rewrite', async () => {
  const { project } = await workspace();
  const definitions = {
    empty: 'export default { apiVersion: 1, visualizers: [], effects: [] };',
    single: `import { effectSchema } from ${core};
      export default { apiVersion: 1, assets: ['image'],
        effect: { name: 'leak', schema: effectSchema('leak', 1, {}), layers: true } };`,
    unknown: `import { effectSchema } from ${core};
      export default { apiVersion: 1, effects: [{ name: 'leak', schema: effectSchema('leak', 1, {}), colour: 'red' }] };`,
    themes: "export default { apiVersion: 1, theme: { name: 'foundry' } };",
    hollow: 'export default { apiVersion: 1, visualizer: undefined };',
    mixed: `import { effectSchema } from ${core};
      export default { apiVersion: 1, assets: ['image'], effects: [{ name: 'leak', schema: effectSchema('leak', 1, {}) }] };`,
    cyclic: `const routes = []; routes.push(routes);
      export default { apiVersion: 1, effect: { name: 'leak', routes } };`,
    version: 'export default { apiVersion: 2, effects: [] };',
    number: 'export default { apiVersion: 1, visualizers: [3] };',
    map: 'export default { apiVersion: 1, effects: {} };',
    fields: `import { effectSchema } from ${core};
      export default { apiVersion: 1, effects: [{ name: 'leak', schema: effectSchema('leak', 1, {}), assets: [7] }] };`,
    callable: `import { z } from ${zod};
      export default { apiVersion: 1, visualizers: [{ name: 'call', schema: z.strictObject({ name: z.literal('call'), run: z.function() }) }] };`,
    shifting: `import { z } from ${zod};
      export default { apiVersion: 1, visualizers: [{ name: 'shift', schema: z.strictObject({ name: z.literal('shift'), bars: z.number().transform((bars) => bars * 2) }) }] };`,
    forgiving: `import { z } from ${zod};
      export default { apiVersion: 1, visualizers: [{ name: 'forgive', schema: z.strictObject({ name: z.literal('forgive'), bars: z.number().catch(32) }) }] };`,
    rewriting: `import { z } from ${zod};
      export default { apiVersion: 1, visualizers: [{ name: 'rewrite', schema: z.strictObject({ name: z.literal('rewrite'), label: z.string().overwrite((label) => label + '!') }) }] };`,
  };
  for (const [name, schema] of Object.entries(definitions))
    await localPackage(join(project, `plugins/${name}`), schema, { name });
  await expect(loadPlugins(project, ['./plugins/empty'])).rejects.toMatchObject({
    message:
      'Plugin "empty" provides no plugins: its /setcast default export has no visualizers, effects, themes or importers.',
  });
  await expect(loadPlugins(project, ['./plugins/single'])).rejects.toMatchObject({
    message:
      'Plugin "single" uses the single-plugin definition form (effect, assets at the top level), which Setcast no longer reads.',
    hint: `List plugins per kind and move assets into the plugin:\nexport default {\n  apiVersion: 1,\n  effects: [{ name: "leak", schema: /* your schema */, layers: true, assets: ["image"] }],\n};`,
  });
  await expect(loadPlugins(project, ['./plugins/unknown'])).rejects.toThrow(
    'Plugin "unknown" has an invalid /setcast default export: effects[0]: Unknown key "colour". A plugin takes: name, schema, routes, layers, travel, assets, css.',
  );
  await expect(loadPlugins(project, ['./plugins/themes'])).rejects.toThrow(
    'Unknown key "theme". A definition takes: apiVersion, visualizers, effects, themes, importers.',
  );
  await expect(loadPlugins(project, ['./plugins/hollow'])).rejects.toThrow(
    'Plugin "hollow" uses the single-plugin definition form (visualizer at the top level)',
  );
  await expect(loadPlugins(project, ['./plugins/mixed'])).rejects.toMatchObject({
    message: expect.stringContaining('(assets at the top level)'),
    hint: expect.stringMatching(/^Remove the top-level assets\. Put each plugin in visualizers/),
  });
  await expect(loadPlugins(project, ['./plugins/cyclic'])).rejects.toMatchObject({
    hint: expect.stringContaining('effects: [{ name: "leak", routes: /* your routes */ }]'),
  });
  await expect(loadPlugins(project, ['./plugins/version'])).rejects.toThrow(
    'apiVersion: apiVersion must be 1; received 2.',
  );
  await expect(loadPlugins(project, ['./plugins/number'])).rejects.toThrow(
    'visualizers[0]: Each visualizer must be an object such as { name, schema }; received 3.',
  );
  await expect(loadPlugins(project, ['./plugins/map'])).rejects.toThrow(
    'effects: effects must be a list; received {}.',
  );
  await expect(loadPlugins(project, ['./plugins/fields'])).rejects.toThrow(
    'assets lists top-level config field names, such as image; received 7.',
  );
  await expect(loadPlugins(project, ['./plugins/callable'])).rejects.toThrow(
    'Plugin "callable" has a visualizer schema for "call" that JSON Schema cannot represent',
  );
  await expect(loadPlugins(project, ['./plugins/shifting'])).rejects.toThrow(
    'Plugin "shifting" has a visualizer schema for "shift" that JSON Schema cannot represent',
  );
  await expect(loadPlugins(project, ['./plugins/forgiving'])).rejects.toThrow(
    'Plugin "forgiving" has a visualizer schema for "forgive" that JSON Schema cannot represent: catch cannot appear in a visualizer schema',
  );
  await expect(loadPlugins(project, ['./plugins/rewriting'])).rejects.toThrow(
    'that JSON Schema cannot represent: overwrite (also trim, toLowerCase and toUpperCase) cannot appear in a visualizer schema',
  );
});

test('a plugin stylesheet is a .css file inside the package without @import or !important', async () => {
  const { project } = await workspace();
  const cases: Record<string, [string, string]> = {
    outside: ['../outside.css', 'which is outside the package'],
    missing: ['./missing.css', 'which does not exist'],
    text: ['./pulse.txt', 'which is not a .css file'],
    imports: ['./pulse.css', 'which contains @import'],
  };
  for (const [name, [css, message]] of Object.entries(cases)) {
    await localPackage(join(project, `plugins/${name}`), pair(`, css: '${css}'`), { name });
    await writeFiles(join(project, `plugins/${name}`), {
      'pulse.txt': '',
      'pulse.css': "@import url('other.css');",
    });
    await expect(loadPlugins(project, [`./plugins/${name}`])).rejects.toThrow(
      `Plugin "${name}" gives pair-pulse the stylesheet "${css}", ${message}`,
    );
  }
  const urls: Record<string, [string, string]> = {
    missingurl: [
      '.a { background: url(./gone.png); }',
      'references url(./gone.png), a file that does not exist',
    ],
    outsideurl: [
      '.a { background: url(../../theme.css); }',
      'references url(../../theme.css) outside the package',
    ],
    directoryurl: [
      '.a { background: url(./images); }',
      'references url(./images), a directory rather than a file',
    ],
  };
  for (const [name, [text, message]] of Object.entries(urls)) {
    await localPackage(join(project, `plugins/${name}`), pair(", css: './pulse.css'"), { name });
    await writeFiles(join(project, `plugins/${name}`), { 'pulse.css': text, 'images/a.png': '' });
    await expect(loadPlugins(project, [`./plugins/${name}`])).rejects.toThrow(message);
  }
  await localPackage(join(project, 'plugins/linked'), pair(", css: './node_modules/linked.css'"), {
    name: 'linked',
  });
  await writeFiles(project, { 'elsewhere/linked.css': '.a { color: red; }' });
  await linkDirectory(join(project, 'elsewhere'), join(project, 'plugins/linked/node_modules'));
  await expect(loadPlugins(project, ['./plugins/linked'])).rejects.toThrow(
    'gives pair-pulse the stylesheet "./node_modules/linked.css", which is outside the package',
  );
  await localPackage(join(project, 'plugins/fine'), pair(", css: './pulse.css'"), {
    name: 'fine',
  });
  await writeFiles(join(project, 'plugins/fine'), { 'pulse.css': '.pair-pulse { color: red; }' });
  await expect(loadPlugins(project, ['./plugins/fine'])).resolves.toBeDefined();
});

test('!important is found in every spelling CSS accepts, even inside a string', () => {
  for (const css of [
    'a { color: red !important; }',
    'a { color: red ! important; }',
    'a { color: red !IMPORTANT; }',
    'a { color: red !/* gap */important; }',
    'a::after { content: "!important"; }',
    'a::after { content: "/* !important */"; }',
    'a { color: red !\\69mportant; }',
    'a { color: red !\\49 MPORTANT; }',
    'a { color: red !imp\\ortant; }',
    'a { color: red !\\69\r\nmportant; }',
    'a { color: red !\\69\fmportant; }',
  ])
    expect(stylesheetViolation(css)).toBe('!important');
  expect(stylesheetViolation('@IMPORT "x.css";')).toBe('@import');
  expect(stylesheetViolation('@\\69mport "x.css";')).toBe('@import');
  expect(stylesheetViolation('/* !important @import */ a { color: red; }')).toBeNull();
});

test('path entries are rewritten when a scene is saved, and each package is written once', async () => {
  const { project } = await workspace();
  await localPackage(join(project, 'plugins/pair'));
  await writeFile(
    join(project, 'live.yaml'),
    'theme: ./theme.css\nplugins: [./plugins/pair]\nvisualizer: { name: pair-pulse }\neffects: [{ name: pair-tint }]\n',
  );
  const { project: live } = await loadLiveProject(project);
  const saved = await saveScene(
    project,
    live,
    { theme: live.theme, art: 'project' },
    {
      kind: 'journal',
    },
  );
  const config = parse(await readFile(join(project, saved.directory, 'live.yaml'), 'utf8'));
  expect(config.plugins).toEqual(['../plugins/pair']);
  expect(existsSync(join(project, saved.directory, 'package.json'))).toBe(false);
  const reloaded = await loadLiveProject(join(project, saved.directory));
  expect(reloaded.project.plugins?.map((plugin) => plugin.name)).toEqual([
    'pair-pulse',
    'pair-tint',
  ]);
});

test('a saved scene records an installed package that a scene also lists by path', async () => {
  const { project } = await workspace();
  await localPackage(join(project, 'node_modules/pair'), pair(), { version: '1.0.0' });
  await localPackage(join(project, 'plugins/pair'), pair(), { version: '1.0.0' });
  await writeFiles(project, {
    'master.wav': '',
    'scenes/a/theme.css': '.setcast { color: red; }',
    'scenes/a/live.yaml': 'theme: ./theme.css\nplugins: [../../plugins/pair]\n',
    'setcast.yaml':
      'theme: ./theme.css\naudio: master.wav\nplays: [{ at: 0, title: A }]\nplugins: [pair]\nscenes: [{ at: 1, preset: scenes/a }]\n',
  });
  const { project: loaded } = await loadProject(project, { probeDuration: async () => 10 });
  const saved = await saveScene(project, loaded, { theme: loaded.theme, art: 'project' });
  const written = JSON.parse(
    await readFile(join(project, saved.directory, 'package.json'), 'utf8'),
  );
  expect(written.dependencies).toEqual({ pair: '1.0.0' });
});

test('a copied scene leaves out its local packages and node_modules', async () => {
  const { project } = await workspace();
  await localPackage(join(project, 'scenes/a/local-plugin'));
  await writeFiles(project, {
    'master.wav': '',
    'scenes/a/theme.css': '.setcast { color: red; }',
    'scenes/a/live.yaml':
      'theme: ./theme.css\nbackground: local-plugin/bg.png\nplugins: [./local-plugin]\n',
    'scenes/a/local-plugin/bg.png': 'png',
    'scenes/a/node_modules/other/index.js': '',
    'setcast.yaml':
      'theme: ./theme.css\naudio: master.wav\nplays: [{ at: 0, title: A }]\nscenes: [{ at: 1, preset: scenes/a }]\n',
  });
  const { project: loaded } = await loadProject(project, { probeDuration: async () => 10 });
  const saved = await saveScene(project, loaded, { theme: loaded.theme, art: 'project' });
  const copy = join(project, saved.directory, 'scenes/0');
  expect(existsSync(join(copy, 'live.yaml'))).toBe(true);
  expect(existsSync(join(copy, 'node_modules'))).toBe(false);
  expect(existsSync(join(copy, 'local-plugin/bg.png'))).toBe(true);
  expect(existsSync(join(copy, 'local-plugin/schema.js'))).toBe(false);
  await expect(
    loadProject(join(project, saved.directory), { probeDuration: async () => 10 }),
  ).resolves.toBeDefined();
  const scene = parse(await readFile(join(copy, 'live.yaml'), 'utf8'));
  expect(scene.plugins).toEqual(['../../../scenes/a/local-plugin']);
});

test('a copied scene leaves out a link to its local package', async () => {
  const { project } = await workspace();
  await localPackage(join(project, 'shared/pair'));
  await writeFiles(project, {
    'master.wav': '',
    'scenes/a/theme.css': '.setcast { color: red; }',
    'scenes/a/live.yaml': 'theme: ./theme.css\nplugins: [./plugins/pair]\n',
    'setcast.yaml':
      'theme: ./theme.css\naudio: master.wav\nplays: [{ at: 0, title: A }]\nscenes: [{ at: 1, preset: scenes/a }]\n',
  });
  await mkdir(join(project, 'scenes/a/plugins'));
  await linkDirectory('../../../shared/pair', join(project, 'scenes/a/plugins/pair'));
  const { project: loaded } = await loadProject(project, { probeDuration: async () => 10 });
  const saved = await saveScene(project, loaded, { theme: loaded.theme, art: 'project' });
  const copy = join(project, saved.directory, 'scenes/0');
  expect(existsSync(join(copy, 'plugins/pair'))).toBe(false);
  const scene = parse(await readFile(join(copy, 'live.yaml'), 'utf8'));
  expect(scene.plugins).toEqual(['../../../scenes/a/plugins/pair']);
});

test('a scene that finds an installed package only in its own node_modules cannot be copied', async () => {
  const { project } = await workspace();
  await localPackage(join(project, 'scenes/a/node_modules/pair'), pair(), { version: '1.0.0' });
  await writeFiles(project, {
    'master.wav': '',
    'scenes/a/theme.css': '.setcast { color: red; }',
    'scenes/a/live.yaml': 'theme: ./theme.css\nplugins: [pair]\n',
    'setcast.yaml':
      'theme: ./theme.css\naudio: master.wav\nplays: [{ at: 0, title: A }]\nscenes: [{ at: 1, preset: scenes/a }]\n',
  });
  const { project: loaded } = await loadProject(project, { probeDuration: async () => 10 });
  const saving = saveScene(project, loaded, { theme: loaded.theme, art: 'project' });
  await expect(saving).rejects.toThrow(
    /^Scene scenes\/a loads plugin package "pair" from .*scenes[\\/]a[\\/]node_modules[\\/]pair[\\/]schema\.js, but its copy would load nothing, because copies leave node_modules out\.$/,
  );
  await expect(saving).rejects.toMatchObject({
    hint: expect.stringContaining('Install "pair" once in the project that contains the scene'),
  });
});

test('a scene that finds another version of a package above its directory cannot be copied', async () => {
  const { project } = await workspace();
  await localPackage(join(project, 'node_modules/pair'), pair(), { version: '2.0.0' });
  await localPackage(join(project, 'presets/node_modules/pair'), pair(), { version: '1.0.0' });
  await writeFiles(project, {
    'master.wav': '',
    'presets/a/theme.css': '.setcast { color: red; }',
    'presets/a/live.yaml': 'theme: ./theme.css\nplugins: [pair]\n',
    'setcast.yaml':
      'theme: ./theme.css\naudio: master.wav\nplays: [{ at: 0, title: A }]\nscenes: [{ at: 1, preset: presets/a }]\n',
  });
  const { project: loaded } = await loadProject(project, { probeDuration: async () => 10 });
  await expect(saveScene(project, loaded, { theme: loaded.theme, art: 'project' })).rejects.toThrow(
    /^Scene presets\/a loads plugin package "pair" from .*presets[\\/]node_modules[\\/]pair[\\/]schema\.js, but its copy would load .*project[\\/]node_modules[\\/]pair[\\/]schema\.js,/,
  );
});

test('a scene copied into a saved scene keeps naming its package directory', async () => {
  const { project } = await workspace();
  await localPackage(join(project, 'plugins/pair'));
  await writeFiles(project, {
    'master.wav': '',
    'scenes/a/theme.css': '.setcast { color: red; }',
    'scenes/a/live.yaml':
      'theme: ./theme.css\nplugins: [../../plugins/pair]\neffects: [{ name: pair-tint }]\n',
    'setcast.yaml':
      'theme: ./theme.css\naudio: master.wav\nplays: [{ at: 0, title: A }]\nplugins: [./plugins/pair]\nscenes: [{ at: 1, preset: scenes/a }]\n',
  });
  const options = { probeDuration: async () => 10 };
  const { project: recorded } = await loadProject(project, options);
  expect(projectPlugins(recorded).map((plugin) => plugin.name)).toEqual([
    'pair-tint',
    'pair-pulse',
  ]);
  const saved = await saveScene(project, recorded, { theme: recorded.theme, art: 'project' });
  const scene = parse(await readFile(join(project, saved.directory, 'scenes/0/live.yaml'), 'utf8'));
  expect(scene.plugins).toEqual(['../../../plugins/pair']);
  const root = parse(await readFile(join(project, saved.directory, 'setcast.yaml'), 'utf8'));
  expect(root.plugins).toEqual(['../plugins/pair']);
  await expect(loadProject(join(project, saved.directory), options)).resolves.toBeDefined();
});

test('an effect selection adds only the effects of a root package to recorded scenes', async () => {
  const { project } = await workspace();
  await localPackage(join(project, 'plugins/pair'));
  await writeFiles(project, {
    'master.wav': '',
    'scenes/a/theme.css': '.setcast { color: red; }',
    'scenes/a/live.yaml': 'theme: ./theme.css\n',
    'scenes/b/theme.css': '.setcast { color: red; }',
    'scenes/b/live.yaml': 'theme: ./theme.css\nplugins: [pair]\n',
    'node_modules/.keep': '',
    'setcast.yaml':
      'theme: ./theme.css\naudio: master.wav\nplays: [{ at: 0, title: A }]\nplugins: [./plugins/pair]\nscenes: [{ at: 1, preset: scenes/a }]\n',
  });
  const options = { probeDuration: async () => 10, effects: ['pair-tint'] };
  const { project: selected } = await loadProject(project, options);
  expect(selected.scenes![0]!.scene.plugins).toEqual([
    expect.objectContaining({ kind: 'effect', name: 'pair-tint', entry: '../../plugins/pair' }),
  ]);
  const saved = await saveScene(project, selected, {
    theme: selected.theme,
    art: 'project',
    effects: ['pair-tint'],
  });
  const scene = parse(await readFile(join(project, saved.directory, 'scenes/0/live.yaml'), 'utf8'));
  expect(scene.plugins).toEqual(['../../../plugins/pair']);
});

test('a selected root effect loads the root copy in a scene that sees another install', async () => {
  const { project } = await workspace();
  await localPackage(join(project, 'node_modules/pair'), pair(), { version: '1.0.0' });
  await localPackage(join(project, 'scenes/a/node_modules/pair'), pair('/* 2 */'), {
    version: '2.0.0',
  });
  await writeFiles(project, {
    'master.wav': '',
    'scenes/a/theme.css': '.setcast { color: red; }',
    'scenes/a/live.yaml': 'theme: ./theme.css\n',
    'setcast.yaml':
      'theme: ./theme.css\naudio: master.wav\nplays: [{ at: 0, title: A }]\nplugins: [pair]\nscenes: [{ at: 1, preset: scenes/a }]\n',
  });
  const options = { probeDuration: async () => 10, effects: ['pair-tint'] };
  const { project: loaded } = await loadProject(project, options);
  expect(loaded.scenes![0]!.scene.plugins).toEqual([
    expect.objectContaining({ name: 'pair-tint', version: '1.0.0', entry: 'pair' }),
  ]);
  const plugins = projectPlugins(loaded);
  expect(plugins.map((plugin) => plugin.resolveFrom)).toEqual(['.', '.']);
  await expect(pluginRegistration(project, plugins)).resolves.toBeDefined();
});

test('one package reached through two spellings counts once', async () => {
  const { project } = await workspace();
  await localPackage(join(project, 'plugins/pair'));
  await writeFiles(project, {
    'master.wav': '',
    'scenes/a/theme.css': '.setcast { color: red; }',
    'scenes/a/live.yaml': 'theme: ./theme.css\nplugins: [../../plugins/pair]\n',
    'setcast.yaml':
      'theme: ./theme.css\naudio: master.wav\nplays: [{ at: 0, title: A }]\nplugins: [./plugins/../plugins/pair]\nscenes: [{ at: 1, preset: scenes/a }]\n',
  });
  const options = { probeDuration: async () => 10, effects: ['pair-tint'] };
  const { project: loaded } = await loadProject(project, options);
  expect(loaded.scenes![0]!.scene.plugins?.map((plugin) => plugin.name)).toEqual([
    'pair-pulse',
    'pair-tint',
  ]);
  expect(projectPlugins(loaded)).toHaveLength(2);
});

test('a scene reached through a link resolves its packages from its real directory', async () => {
  const { project } = await workspace();
  await localPackage(join(project, 'plugins/pair'));
  await writeFiles(project, {
    'master.wav': '',
    'scene/theme.css': '.setcast { color: red; }',
    'scene/live.yaml': 'theme: ./theme.css\nplugins: [../plugins/pair]\n',
    'nested/.keep': '',
    'setcast.yaml':
      'theme: ./theme.css\naudio: master.wav\nplays: [{ at: 0, title: A }]\nscenes: [{ at: 1, preset: nested/link }]\n',
  });
  await linkDirectory('../scene', join(project, 'nested/link'));
  const { project: loaded } = await loadProject(project, { probeDuration: async () => 10 });
  expect(loaded.scenes![0]!.scene.plugins?.[0]?.resolveFrom).toBe('scene');
  const { packageRoots } = await pluginRegistration(project, projectPlugins(loaded));
  expect(packageRoots).toHaveLength(1);
});

test('saving selected effects through a linked scene keeps their media inside the scene', async () => {
  const { project } = await workspace();
  await localPackage(
    join(project, 'plugins/media'),
    `import { z } from ${zod}; import { effectSchema } from ${core};
    export default { apiVersion: 1, effects: [{ name: 'media-tint', assets: ['image'],
      schema: effectSchema('media-tint', 1, { image: z.string().optional() }) }] };`,
    { name: 'media' },
  );
  await writeFiles(project, {
    'master.wav': '',
    'deep/a/theme.css': '.setcast { color: red; }',
    'deep/a/bg.png': 'png',
    'deep/a/live.yaml':
      'theme: ./theme.css\nplugins: [../../plugins/media]\neffects: [{ name: media-tint, image: bg.png }]\n',
    'scenes/.keep': '',
    'setcast.yaml':
      'theme: ./theme.css\naudio: master.wav\nplays: [{ at: 0, title: A }]\nplugins: [./plugins/media]\nscenes: [{ at: 1, preset: scenes/alias }]\n',
  });
  await linkDirectory('../deep/a', join(project, 'scenes/alias'));
  const options = { probeDuration: async () => 10, effects: ['media-tint'] };
  const { project: loaded } = await loadProject(project, options);
  const saved = await saveScene(project, loaded, {
    theme: loaded.theme,
    art: 'project',
    effects: ['media-tint'],
  });
  const scene = parse(await readFile(join(project, saved.directory, 'scenes/0/live.yaml'), 'utf8'));
  expect(scene.effects).toEqual([expect.objectContaining({ image: 'bg.png' })]);
  expect(scene.plugins).toEqual(['../../../plugins/media']);
  await expect(loadProject(join(project, saved.directory), options)).resolves.toBeDefined();
});

test('rebasing an entry keeps naming the same directory; package names never change', () => {
  expect(rebasePluginEntry('./plugins/pair', '.', 'saved-scene-a')).toBe('../plugins/pair');
  expect(rebasePluginEntry('../../plugins/pair', 'scenes/a', 'saved/scenes/0')).toBe(
    '../../../plugins/pair',
  );
  expect(rebasePluginEntry('../../plugins/pair', 'scenes/0', '.')).toBe('./plugins/pair');
  expect(rebasePluginEntry('pair', 'scenes/0', '.')).toBe('pair');
  expect(rebasePluginEntry('../house-plugins/leak', '.', 'saved-scene')).toBe(
    '../../house-plugins/leak',
  );
  expect(rebasePluginEntry('../../../shared/leak', 'scenes/a', 'replay-1/scenes/0')).toBe(
    '../../../../shared/leak',
  );
  expect(() => rebasePluginEntry('./leak', '.', '../outside')).toThrow(/leaves the root/);
});
