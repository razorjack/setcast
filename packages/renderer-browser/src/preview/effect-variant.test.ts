import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadProject } from '@setcast/core/node';
import { afterEach, expect, test } from 'vite-plus/test';
import { requireRevision } from './effect-variant.ts';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const core = JSON.stringify(import.meta.resolve('@setcast/core'));
const zod = JSON.stringify(
  pathToFileURL(createRequire(import.meta.resolve('@setcast/core')).resolve('zod')).href,
);
const project = (plugins: string) =>
  `theme: ./theme.css\naudio: master.wav\nplays: [{ at: 0, title: A }]\n${plugins}scenes: [{ at: 1, preset: saved-scene-a }]\n`;
const listed = 'plugins: [./plugins/leak]\n';

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'setcast-effect-variant-'));
  roots.push(root);
  const packageDir = join(root, 'plugins/leak');
  await mkdir(packageDir, { recursive: true });
  await mkdir(join(root, 'saved-scene-a'));
  await writeFile(
    join(packageDir, 'package.json'),
    JSON.stringify({
      name: 'leak',
      type: 'module',
      exports: { './setcast': './schema.mjs', './setcast/browser': './browser.mjs' },
    }),
  );
  await writeFile(
    join(packageDir, 'schema.mjs'),
    `import { effectSchema } from ${core};
    import { z } from ${zod};
    export default { apiVersion: 1,
      visualizers: [{ name: 'leak-meter', schema: z.strictObject({ name: z.literal('leak-meter') }) }],
      effects: [{ name: 'leak', assets: ['image'],
        schema: effectSchema('leak', 0.5, { image: z.string().default('flare.svg') }),
        routes: [{ source: 'highs', target: 'fx-leak-swell' }] }] };`,
  );
  await writeFile(join(packageDir, 'browser.mjs'), 'export default {};');
  await writeFile(join(root, 'theme.css'), '.setcast { color: white; }');
  await writeFile(join(root, 'master.wav'), '');
  await writeFile(join(root, 'saved-scene-a/theme.css'), '.setcast { color: red; }');
  await writeFile(join(root, 'saved-scene-a/live.yaml'), 'theme: ./theme.css\n');
  await writeFile(join(root, 'flare.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  await writeFile(
    join(root, 'saved-scene-a/flare.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg"/>',
  );
  return root;
}

const load = async (root: string, effects?: string[]) =>
  (await loadProject(root, { probeDuration: async () => 10, effects })).project;

test('a package effect selection matches its revision although recorded scenes gain its effects', async () => {
  const root = await fixture();
  await writeFile(join(root, 'setcast.yaml'), project(listed));
  const published = await load(root);
  const variant = await load(root, ['leak']);
  const scene = variant.scenes![0]!.scene;
  expect(scene.effects[0]!.image).toBe('saved-scene-a/flare.svg');
  expect(scene.plugins).toEqual([
    expect.objectContaining({ kind: 'effect', name: 'leak', entry: '../plugins/leak' }),
  ]);
  expect(requireRevision(variant, published)).toBe(variant);
  expect(
    requireRevision(await load(root, []), published).scenes![0]!.scene.plugins,
  ).toBeUndefined();
});

test('an unpublished route that equals an effect default is a change', async () => {
  const root = await fixture();
  const bass = 'modulation: [{ source: bass, target: fx-leak-swell }]\n';
  await writeFile(join(root, 'setcast.yaml'), project(listed + bass));
  const published = await load(root);
  const both = `modulation: [{ source: bass, target: fx-leak-swell }, { source: highs, target: fx-leak-swell }]\n`;
  await writeFile(join(root, 'setcast.yaml'), project(listed + both));
  const variant = await load(root, ['leak']);
  expect(() => requireRevision(variant, published)).toThrow(
    'The project changed while these effects loaded.',
  );
  await writeFile(join(root, 'setcast.yaml'), project(listed + bass));
  const unchanged = await load(root, ['leak']);
  expect(requireRevision(unchanged, published)).toBe(unchanged);
});

test('a selection that loads a package the revision does not list is rejected', async () => {
  const root = await fixture();
  await writeFile(join(root, 'setcast.yaml'), project(''));
  const published = await load(root);
  await writeFile(join(root, 'setcast.yaml'), project(listed));
  const variant = await load(root, ['leak']);
  expect(() => requireRevision(variant, published)).toThrow(
    'The project changed while these effects loaded.',
  );
});
