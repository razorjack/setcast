import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, test } from 'vite-plus/test';
import { recognizes } from '../importers/importer.ts';
import { loadImporters } from './importers.ts';
import { loadPlugins } from './plugins.ts';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function writeFiles(directory: string, files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(directory, name)), { recursive: true });
    await writeFile(join(directory, name), text);
  }
}

async function workspace() {
  const project = await mkdtemp(join(tmpdir(), 'setcast-importer-plugins-'));
  roots.push(project);
  return project;
}

async function importerPackage(directory: string, name: string, importers: string) {
  await writeFiles(directory, {
    'package.json': JSON.stringify({
      name,
      type: 'module',
      exports: { './setcast': './schema.js' },
    }),
    'schema.js': `export default { apiVersion: 1, importers: ${importers} };`,
  });
}

const source = (text: string) => ({ path: 'set.txt', bytes: new TextEncoder().encode(text), text });

test('without setcast.yaml, or without plugins:, only the built-in importers are offered', async () => {
  const project = await workspace();
  const names = async () =>
    (await loadImporters(project)).map((listed) => [listed.importer.name, listed.package]);
  expect(await names()).toEqual([
    ['cue', null],
    ['plain', null],
  ]);
  await writeFile(join(project, 'setcast.yaml'), 'audio: missing.wav\n');
  expect(await names()).toEqual([
    ['cue', null],
    ['plain', null],
  ]);
});

test("package importers come first, in plugins: order, and need only setcast.yaml's plugins:", async () => {
  const project = await workspace();
  await importerPackage(
    join(project, 'plugins/history'),
    'history',
    `[{ name: 'history', description: 'History export', test: (source) => source.text.startsWith('#'), parse: () => [] }]`,
  );
  await importerPackage(
    join(project, 'plugins/greedy'),
    'greedy',
    `[{ name: 'greedy', test: () => true, parse: () => [] }]`,
  );
  await writeFile(
    join(project, 'setcast.yaml'),
    'plugins: [./plugins/history, ./plugins/greedy]\nplays: not a list\n',
  );
  const listed = await loadImporters(project);
  expect(listed.map((entry) => [entry.importer.name, entry.package])).toEqual([
    ['history', 'history'],
    ['greedy', 'greedy'],
    ['cue', null],
    ['plain', null],
  ]);
  const first = (text: string) =>
    listed.find((entry) => recognizes(entry, source(text)))?.importer.name;
  expect(first('#\tArtwork\n')).toBe('history');
  expect(first('00:00 Noisia - Stigma')).toBe('greedy');
});

test('an invalid plugins: list in setcast.yaml is reported under its path', async () => {
  const project = await workspace();
  await writeFile(join(project, 'setcast.yaml'), 'plugins: [/abs/history]\n');
  await expect(loadImporters(project)).rejects.toMatchObject({
    file: 'setcast.yaml',
    issues: [
      { path: 'plugins[0]', message: expect.stringContaining('plugins entry "/abs/history"') },
    ],
  });
});

test('importer names differ from the built-ins and other listed importers; definitions are checked', async () => {
  const project = await workspace();
  await importerPackage(
    join(project, 'plugins/plain'),
    'plain-copy',
    `[{ name: 'plain', test: () => true, parse: () => [] }]`,
  );
  await importerPackage(
    join(project, 'plugins/one'),
    'one',
    `[{ name: 'twin', test: () => true, parse: () => [] }]`,
  );
  await importerPackage(
    join(project, 'plugins/two'),
    'two',
    `[{ name: 'twin', test: () => true, parse: () => [] }]`,
  );
  await importerPackage(
    join(project, 'plugins/sniff'),
    'sniff',
    `[{ name: 'sniff', test: true, parse: () => [] }]`,
  );
  await importerPackage(
    join(project, 'plugins/extra'),
    'extra',
    `[{ name: 'extra', test: () => true, parse: () => [], formats: ['txt'] }]`,
  );
  await expect(loadPlugins(project, ['./plugins/plain'])).rejects.toThrow(
    'Plugin "plain-copy" provides importer "plain", which is already a built-in importer.',
  );
  await expect(loadPlugins(project, ['./plugins/one', './plugins/two'])).rejects.toMatchObject({
    message: 'Plugin "two" provides importer "twin", which is already an importer of "one".',
    hint: 'Rename the package\'s importer, or list only one of the packages that provide "twin". Importers: cue, plain, twin.',
  });
  await expect(loadPlugins(project, ['./plugins/sniff'])).rejects.toThrow(
    "importers[0].test: test must be a function of the file, such as (source) => source.text.startsWith('#'); received true.",
  );
  await expect(loadPlugins(project, ['./plugins/extra'])).rejects.toThrow(
    'importers[0]: Unknown key "formats". A plugin takes: name, description, test, parse.',
  );
});
