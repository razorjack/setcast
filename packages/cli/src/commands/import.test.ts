import { spawnSync } from 'node:child_process';
import { copyFile, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vite-plus/test';
import { readTracklist, requireTracks } from './import.ts';

test('a tracklist read error other than ENOENT keeps its filesystem diagnosis', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'setcast-import-'));
  const tracklist = join(dir, 'tracks');
  try {
    await mkdir(tracklist);

    await expect(readTracklist(tracklist)).rejects.toMatchObject({ code: 'EISDIR' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an empty forced-format import cannot replace the tracklist', () => {
  expect(() => requireTracks([], 'notes.txt')).toThrow('No tracks found in notes.txt');
});

const cli = fileURLToPath(new URL('../../bin/setcast.js', import.meta.url));
const run = (...args: string[]) =>
  spawnSync(process.execPath, [cli, 'import', ...args], {
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });

test('a package importer recognizes its format first; its failures name the importer and package', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'setcast-import-plugin-'));
  try {
    await mkdir(join(dir, 'plugins/history'), { recursive: true });
    await writeFile(
      join(dir, 'plugins/history/package.json'),
      JSON.stringify({ name: 'history', type: 'module', exports: { './setcast': './schema.js' } }),
    );
    await writeFile(
      join(dir, 'plugins/history/schema.js'),
      `export default { apiVersion: 1, importers: [{
          name: 'history',
          test: (source) => source.text.startsWith('#history'),
          parse: (source) => {
            if (source.text.includes('broken')) return source.missing.rows;
            if (source.text.includes('negative')) return [{ at: -1, title: 'Early' }];
            return source.text.split('\\n').slice(1).map((title, index) => ({ at: index * 60, title }));
          },
        }] };`,
    );
    await writeFile(join(dir, 'setcast.yaml'), 'plugins: [./plugins/history]\n');
    await writeFile(join(dir, 'set.txt'), '#history\nStigma\n00:30 Thick Lips');
    const imported = run(join(dir, 'set.txt'), dir);
    expect(imported.status).toBe(0);
    expect(imported.stderr + imported.stdout).toContain('via history importer from history');
    expect(imported.stdout).toContain('title: 00:30 Thick Lips');
    const plain = run(join(dir, 'set.txt'), dir, '--format', 'plain');
    expect(plain.stdout).toContain('title: Thick Lips');

    await writeFile(join(dir, 'broken.txt'), '#history broken');
    const broken = run(join(dir, 'broken.txt'), dir);
    expect(broken.status).toBe(2);
    expect(broken.stderr + broken.stdout).toContain(
      `Importer "history" from history failed on ${join(dir, 'broken.txt')}: Cannot read properties of undefined`,
    );
    await writeFile(join(dir, 'negative.txt'), '#history negative');
    const negative = run(join(dir, 'negative.txt'), dir, '--write');
    expect(negative.stderr + negative.stdout).toContain('returned an invalid row for');
    expect(await readFile(join(dir, 'setcast.yaml'), 'utf8')).toBe(
      'plugins: [./plugins/history]\n',
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 20_000);

test('import --write --config replaces the plays of that file only, which must exist', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'setcast-import-variant-'));
  try {
    await copyFile(
      new URL('../../../core/src/node/fixtures/probe-tone.mp3', import.meta.url),
      join(dir, 'tone.mp3'),
    );
    const main = 'audio: tone.mp3\nplays: [{at: 0, title: Main}]\n';
    await writeFile(join(dir, 'setcast.yaml'), main);
    await writeFile(
      join(dir, 'portrait.yaml'),
      'audio: tone.mp3\noutput: {width: 1080, height: 1920}\n',
    );
    await writeFile(join(dir, 'set.txt'), '00:00 Stigma - Thick Lips');
    const written = run(join(dir, 'set.txt'), dir, '--config', 'portrait.yaml', '--write');
    expect(written.status).toBe(0);
    const portrait = await readFile(join(dir, 'portrait.yaml'), 'utf8');
    expect(portrait).toContain('title: Thick Lips');
    expect(portrait).toContain('output: {width: 1080, height: 1920}');
    expect(await readFile(join(dir, 'setcast.yaml'), 'utf8')).toBe(main);

    await writeFile(join(dir, 'late.txt'), '00:20 Stigma - Too Late');
    const late = run(join(dir, 'late.txt'), dir, '--config', 'portrait.yaml', '--write');
    expect(late.status).toBe(2);
    expect(late.stderr + late.stdout).toContain('portrait.yaml has 1 problem');

    const absent = run(join(dir, 'missing.txt'), dir, '--config', 'square.yaml');
    expect(absent.status).toBe(2);
    expect(absent.stderr + absent.stdout).toContain(`No square.yaml found in ${dir}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 20_000);

test('commands that create or read no recorded project reject --config as an unknown option', () => {
  for (const command of ['replay', 'live', 'init']) {
    const result = spawnSync(process.execPath, [cli, command, '--config', 'portrait.yaml'], {
      encoding: 'utf8',
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain(`Unknown option --config for setcast ${command}`);
  }
});
