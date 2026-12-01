import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadProject } from '@setcast/core/node';
import { afterEach, expect, test } from 'vite-plus/test';
import { requireRevision } from './effect-variant.ts';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const core = JSON.stringify(import.meta.resolve('@setcast/core'));
const project = (plugins: string) =>
  `theme: ./theme.css\naudio: master.wav\nplays: [{ at: 0, title: A }]\n${plugins}scenes: [{ at: 1, preset: saved-scene-a }]\n`;

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'setcast-effect-variant-'));
  roots.push(root);
  const packageDir = join(root, 'node_modules/setcast-fx-leak');
  await mkdir(packageDir, { recursive: true });
  await mkdir(join(root, 'saved-scene-a'));
  await writeFile(
    join(packageDir, 'package.json'),
    JSON.stringify({
      name: 'setcast-fx-leak',
      version: '1.0.0',
      type: 'module',
      exports: { './setcast': './schema.mjs', './setcast/browser': './browser.mjs' },
    }),
  );
  await writeFile(
    join(packageDir, 'schema.mjs'),
    `import { effectSchema } from ${core};
    export default { apiVersion: 1, effect: { name: 'leak', schema: effectSchema('leak', 0.5, {}),
      routes: [{ source: 'highs', target: 'fx-leak-swell' }] } };`,
  );
  await writeFile(join(packageDir, 'browser.mjs'), 'export default { filter: () => null };');
  await writeFile(join(root, 'theme.css'), '.setcast { color: white; }');
  await writeFile(join(root, 'master.wav'), '');
  await writeFile(join(root, 'saved-scene-a/theme.css'), '.setcast { color: red; }');
  await writeFile(join(root, 'saved-scene-a/live.yaml'), 'theme: ./theme.css\n');
  return root;
}

const load = async (root: string, effects?: string[]) =>
  (await loadProject(root, { probeDuration: async () => 10, effects })).project;

test('a package effect selection matches its revision although recorded scenes gain the package', async () => {
  const root = await fixture();
  await writeFile(join(root, 'setcast.yaml'), project('plugins: [setcast-fx-leak]\n'));
  const published = await load(root);
  const variant = await load(root, ['leak']);
  expect(requireRevision(variant, published)).toBe(variant);
});

test('a selection that loads a package the revision does not list is rejected', async () => {
  const root = await fixture();
  await writeFile(join(root, 'setcast.yaml'), project(''));
  const published = await load(root);
  await writeFile(join(root, 'setcast.yaml'), project('plugins: [setcast-fx-leak]\n'));
  const variant = await load(root, ['leak']);
  expect(() => requireRevision(variant, published)).toThrow(
    'The project changed while these effects loaded.',
  );
});
