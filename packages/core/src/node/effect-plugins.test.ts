import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vite-plus/test';
import { assertPluginSet, loadPlugins, projectPlugins } from './plugins.ts';
import { loadLiveProject } from './live.ts';
import { loadProject, resolveEffects, transparentEffectWarnings } from './project.ts';
import { saveScene } from './save-scene.ts';
import { rebaseScene } from './scenes.ts';
import { effects, readsTravel } from '../effects.ts';
import type { ResolvedProject } from '../project.ts';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const zod = JSON.stringify(import.meta.resolve('zod'));
const core = JSON.stringify(import.meta.resolve('../index.ts'));

const leak = `
  import { effectSchema, numberSetting, EffectScopeSchema } from ${core};
  import { z } from ${zod};
  export default { apiVersion: 1, effects: [{ name: 'leak', layers: true, travel: true, assets: ['image'],
    schema: effectSchema('leak', 0.5, { warmth: numberSetting('warmth', 0, 1).default(0.6),
      scope: EffectScopeSchema, image: z.string().optional() }),
    routes: [{ source: 'highs', target: 'fx-leak-swell', smooth: 0.4 }] }] };
`;

async function project() {
  const root = await mkdtemp(join(tmpdir(), 'setcast-effect-plugin-'));
  roots.push(root);
  await writeFile(join(root, 'theme.css'), '.setcast { color: white; }');
  return root;
}

async function install(root: string, name: string, schema: string) {
  const packageDir = join(root, 'node_modules', name);
  await mkdir(packageDir, { recursive: true });
  await writeFile(
    join(packageDir, 'package.json'),
    JSON.stringify({
      name,
      version: '1.0.0',
      type: 'module',
      exports: { './setcast': './schema.mjs', './setcast/browser': './browser.mjs' },
    }),
  );
  await writeFile(join(packageDir, 'schema.mjs'), schema);
  await writeFile(join(packageDir, 'browser.mjs'), 'export default {};');
}

const effectSource = (name: string, extra = '') => `
  import { effectSchema } from ${core};
  export default { apiVersion: 1, effects: [{ name: '${name}', schema: effectSchema('${name}', 1, {}) ${extra} }] };
`;

test('an effect package joins one project’s catalog with its routes and flags', async () => {
  const root = await project();
  await install(root, 'setcast-fx-leak', leak);
  await writeFile(
    join(root, 'live.yaml'),
    'theme: ./theme.css\nplugins: [setcast-fx-leak]\neffects: [{ name: leak, warmth: 0.2 }, { name: grain }]\n',
  );
  const { project: scene } = await loadLiveProject(root);
  expect(scene.effects[0]).toEqual({ name: 'leak', amount: 0.5, warmth: 0.2, scope: 'frame' });
  expect(scene.plugins).toEqual([
    expect.objectContaining({ kind: 'effect', name: 'leak', layers: true, travel: true }),
  ]);
  expect(scene.modulation.map((route) => route.target)).toEqual([
    'fx-leak-swell',
    'fx-grain-flicker',
    'fx-grain-wear',
  ]);
  expect(readsTravel(scene as unknown as ResolvedProject)).toBe(true);
  expect(transparentEffectWarnings({ ...scene, transparent: true })[0]).toContain('leak, grain');
  expect(effects.has('leak')).toBe(false);

  const other = await project();
  await writeFile(join(other, 'live.yaml'), 'theme: ./theme.css\neffects: [{ name: leak }]\n');
  await expect(loadLiveProject(other)).rejects.toMatchObject({
    issues: [
      expect.objectContaining({ message: expect.stringContaining('Unknown effect "leak"') }),
    ],
  });
});

test('a package may provide several effects, whose names follow the catalog rules', async () => {
  const root = await project();
  await install(
    root,
    'setcast-fx-pack',
    `import { effectSchema } from ${core};
    export default { apiVersion: 1, effects: [
      { name: 'warm', schema: effectSchema('warm', 1, {}) },
      { name: 'cool', schema: effectSchema('cool', 1, {}) }] };`,
  );
  await install(
    root,
    'setcast-fx-clash',
    `import { effectSchema } from ${core};
    export default { apiVersion: 1, effects: [
      { name: 'warm', schema: effectSchema('warm', 1, {}) },
      { name: 'warm-glow', schema: effectSchema('warm-glow', 1, {}) }] };`,
  );
  const { effects: catalog, plugins } = await loadPlugins(root, ['setcast-fx-pack']);
  expect(catalog.has('warm') && catalog.has('cool')).toBe(true);
  expect(plugins.map((plugin) => [plugin.package, plugin.name])).toEqual([
    ['setcast-fx-pack', 'warm'],
    ['setcast-fx-pack', 'cool'],
  ]);
  await expect(loadPlugins(root, ['setcast-fx-clash'])).rejects.toThrow(
    'Plugin "setcast-fx-clash" provides effect "warm-glow", but "warm-glow" would own fx-warm-glow, a reaction target of "warm".',
  );
});

test('effect names may not take a built-in, another package’s or a hyphenated neighbor’s name', async () => {
  const root = await project();
  await install(root, 'setcast-fx-grain', effectSource('grain'));
  await install(root, 'setcast-fx-flicker', effectSource('grain-flicker'));
  await install(root, 'setcast-fx-leak', leak);
  await install(root, 'setcast-fx-leak-copy', effectSource('leak'));
  await install(root, 'setcast-fx-leak-swell', effectSource('leak-swell'));
  await expect(loadPlugins(root, ['setcast-fx-grain'])).rejects.toThrow(
    'Plugin "setcast-fx-grain" provides effect "grain", but "grain" is already an effect.',
  );
  await expect(loadPlugins(root, ['setcast-fx-flicker'])).rejects.toThrow(
    'a reaction target of "grain"',
  );
  await expect(loadPlugins(root, ['setcast-fx-leak', 'setcast-fx-leak-copy'])).rejects.toThrow(
    'provides effect "leak", but "leak" is already an effect',
  );
  await expect(loadPlugins(root, ['setcast-fx-leak-swell', 'setcast-fx-leak'])).rejects.toThrow(
    '"leak-swell" would own fx-leak-swell, a reaction target of "leak"',
  );
});

test('a visualizer and an effect may share a name', async () => {
  const root = await project();
  await install(root, 'setcast-fx-bloom', effectSource('bloom'));
  await install(
    root,
    'setcast-viz-leak',
    `import { z } from ${zod};
    export default { apiVersion: 1, visualizers: [{ name: 'leak', schema: z.object({ name: z.literal('leak') }) }] };`,
  );
  await install(root, 'setcast-fx-leak', leak);
  const loaded = await loadPlugins(root, [
    'setcast-fx-bloom',
    'setcast-viz-leak',
    'setcast-fx-leak',
  ]);
  expect(loaded.effects.has('bloom') && loaded.visualizers.has('bloom')).toBe(true);
  expect(loaded.effects.has('leak') && loaded.visualizers.has('leak')).toBe(true);
  expect(projectPlugins({ plugins: loaded.plugins } as never).map((plugin) => plugin.kind)).toEqual(
    ['effect', 'effect', 'visualizer'],
  );
});

test('declared effect media must exist in the schema and in the project', async () => {
  const root = await project();
  await install(
    root,
    'setcast-fx-unknown',
    `import { effectSchema } from ${core};
    export default { apiVersion: 1,
      effects: [{ name: 'unknown', schema: effectSchema('unknown', 1, {}), assets: ['image'] }] };`,
  );
  await expect(loadPlugins(root, ['setcast-fx-unknown'])).rejects.toMatchObject({
    message:
      'Plugin "setcast-fx-unknown" declares unknown asset field "image" for effect "unknown".',
    hint: expect.stringContaining('effect schema'),
  });
  await install(
    root,
    'setcast-fx-inherited',
    `import { effectSchema } from ${core};
    export default { apiVersion: 1,
      effects: [{ name: 'inherited', schema: effectSchema('inherited', 1, {}), assets: ['constructor'] }] };`,
  );
  await expect(loadPlugins(root, ['setcast-fx-inherited'])).rejects.toThrow(
    'declares unknown asset field "constructor"',
  );
  await install(root, 'setcast-fx-leak', leak);
  await writeFile(
    join(root, 'live.yaml'),
    'theme: ./theme.css\nplugins: [setcast-fx-leak]\neffects: { name: leak, image: missing.png }\n',
  );
  await expect(loadLiveProject(root)).rejects.toThrow('effects[0].image file not found');
});

test('effect media is copied by saved scenes and rebased with the scene', async () => {
  const root = await project();
  await install(root, 'setcast-fx-leak', leak);
  await writeFile(join(root, 'flare.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  await writeFile(
    join(root, 'live.yaml'),
    'theme: ./theme.css\nplugins: [setcast-fx-leak]\neffects: { name: leak, image: flare.svg }\n',
  );
  const { project: live } = await loadLiveProject(root);
  const saved = await saveScene(root, live, { theme: live.theme, art: 'project' });
  const reloaded = await loadLiveProject(join(root, saved.directory));
  const image = reloaded.project.effects[0]!.image as string;
  expect(image).toBe('plugin-assets/effects-0-image/assets/0.svg');
  expect(await readFile(join(root, saved.directory, image), 'utf8')).toContain('<svg');
  expect(rebaseScene(reloaded.project, saved.directory).effects[0]!.image).toBe(
    `${saved.directory}/${image}`,
  );
});

test('a theme default or a selection naming an unloaded package effect is rejected', async () => {
  const { effects: catalog } = await loadPlugins(await project());
  const theme = { name: 'glow', cssFile: '', modulation: [], effects: [{ name: 'leak' }] };
  expect(() => resolveEffects(undefined, theme, undefined, catalog)).toThrow(
    expect.objectContaining({
      message: expect.stringContaining('Theme "glow" has an invalid default effect'),
    }),
  );
  expect(() => resolveEffects([], theme, ['leak'], catalog)).toThrow('Unknown effect "leak"');
});

test('a recalled scene whose effect package is not bundled is rejected', async () => {
  const root = await project();
  await install(root, 'setcast-fx-leak', leak);
  await writeFile(join(root, 'live.yaml'), 'theme: ./theme.css\nplugins: [setcast-fx-leak]\n');
  const { project: scene } = await loadLiveProject(root);
  expect(() => assertPluginSet([], projectPlugins(scene))).toThrow(
    'Plugin "setcast-fx-leak" is not in the running browser bundle.',
  );
});

test('a selected package effect reaches recorded scenes that do not list its package', async () => {
  const root = await project();
  await install(root, 'setcast-fx-leak', leak);
  await writeFile(join(root, 'master.wav'), '');
  await mkdir(join(root, 'saved-scene-a'));
  await writeFile(join(root, 'saved-scene-a/theme.css'), '.setcast { color: red; }');
  await writeFile(join(root, 'saved-scene-a/live.yaml'), 'theme: ./theme.css\n');
  await writeFile(
    join(root, 'setcast.yaml'),
    'theme: ./theme.css\naudio: master.wav\nplays: [{ at: 0, title: A }]\nplugins: [setcast-fx-leak]\nscenes: [{ at: 1, preset: saved-scene-a }]\n',
  );
  const options = { probeDuration: async () => 10 };
  const { project: selected } = await loadProject(root, { ...options, effects: ['leak'] });
  const scene = selected.scenes![0]!.scene;
  expect(scene.effects.map((config) => config.name)).toEqual(['leak']);
  expect(scene.plugins).toEqual([
    expect.objectContaining({ package: 'setcast-fx-leak', resolveFrom: 'saved-scene-a' }),
  ]);
  expect(projectPlugins(selected)).toHaveLength(1);
  const { project: own } = await loadProject(root, options);
  expect(own.scenes![0]!.scene.plugins).toBeUndefined();
});

test('the project and its scenes use one version of each package', () => {
  const record = (name: string, digest: string, version: string, resolveFrom = '.') => ({
    kind: 'effect' as const,
    package: 'setcast-fx-leak',
    version,
    digest,
    resolveFrom,
    entry: 'setcast-fx-leak',
    name,
    assets: [],
    layers: false,
    travel: false,
  });
  const project = {
    plugins: [record('leak', 'a', '1.0.0')],
    scenes: [{ at: 1, scene: { plugins: [record('warm-leak', 'b', '2.0.0', 'scenes/a')] } }],
  };
  expect(() => projectPlugins(project as never)).toThrow(
    'Plugin "setcast-fx-leak" has different contents in the project and one of its scenes: setcast-fx-leak in the project, version 1.0.0 and setcast-fx-leak in scenes/a, version 2.0.0.',
  );
});
