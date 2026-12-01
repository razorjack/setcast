import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import { mergeDraftAnnotations } from './draft-annotations.ts';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'setcast-draft-'));
});
afterEach(() => rm(root, { recursive: true, force: true }));

const draft = {
  annotations: [
    { kind: 'drop' as const, at: 31, intensity: 0.8 },
    { kind: 'breakdown' as const, at: 50 },
  ],
  bpm: 173.96,
  beatOffset: 0.12,
};

test('appends new annotations and the tempo, keeping what the file says and how it says it', async () => {
  const yaml =
    'audio: mix.wav\noutput: {width: 1080, height: 1920}\nmodulation: [{source: bass, target: x, range: [1, 1.06]}]\nannotations:\n  - {kind: drop, at: 30}\n';
  await writeFile(join(root, 'portrait.yaml'), yaml);
  const { file, changes } = await mergeDraftAnnotations(root, draft, {
    configFile: 'portrait.yaml',
    durationSeconds: 60,
  });
  expect(file).toBe(join(root, 'portrait.yaml'));
  expect(changes).toEqual({ annotations: [draft.annotations[1]], bpm: 174, beatOffset: 0.12 });
  const written = await readFile(file, 'utf8');
  expect(written).toContain('range: [1, 1.06]');
  expect(written).toContain('bpm: 174\nbeatOffset: 0.12');
  expect(written).toContain('  - {kind: drop, at: 30}\n  - kind: breakdown\n    at: 0:50');
});

test('a stated tempo stays, and a file that has everything is not written', async () => {
  const yaml =
    'audio: mix.wav\nbpm: 170\nannotations: [{kind: drop, at: 0:32}, {kind: breakdown, at: 49}]\n';
  await writeFile(join(root, 'setcast.yaml'), yaml);
  const before = (await stat(join(root, 'setcast.yaml'))).mtimeMs;
  const { changes } = await mergeDraftAnnotations(root, draft, { durationSeconds: 60 });
  expect(changes).toEqual({ annotations: [], bpm: null, beatOffset: 0.12 });
  expect(await readFile(join(root, 'setcast.yaml'), 'utf8')).toBe(yaml);
  expect((await stat(join(root, 'setcast.yaml'))).mtimeMs).toBe(before);
});

test('an annotation outside the recording is reported against the file and not written', async () => {
  await writeFile(join(root, 'short.yaml'), 'audio: mix.wav\n');
  await expect(
    mergeDraftAnnotations(root, draft, { configFile: 'short.yaml', durationSeconds: 40 }),
  ).rejects.toMatchObject({ file: 'short.yaml', issues: [{ path: 'annotations[1].at' }] });
  expect(await readFile(join(root, 'short.yaml'), 'utf8')).toBe('audio: mix.wav\n');
  await expect(
    mergeDraftAnnotations(root, draft, { configFile: 'typo.yaml', durationSeconds: 40 }),
  ).rejects.toThrow(`No typo.yaml found in ${root}`);
});

test('an aliased annotations list keeps its entries and its anchor', async () => {
  const yaml =
    'audio: mix.wav\nextensions:\n  my:marks: &marks\n    - {kind: breakdown, at: 10}\nannotations: *marks\n';
  await writeFile(join(root, 'setcast.yaml'), yaml);
  await mergeDraftAnnotations(root, draft, { durationSeconds: 60 });
  const written = await readFile(join(root, 'setcast.yaml'), 'utf8');
  expect(written).toContain('my:marks: &marks\n    - {kind: breakdown, at: 10}\nannotations:\n');
  expect(written).toContain(
    'annotations:\n  - kind: breakdown\n    at: 10\n  - kind: drop\n    at: 0:31',
  );
});

test('copying an aliased list moves no anchor that another key reads', async () => {
  const yaml = [
    'audio: mix.wav',
    'extensions:',
    '  my:marks: &marks',
    '    - {kind: breakdown, at: &time 10}',
    'plays: [{at: 0, title: One}, {at: &time 15, title: Two}]',
    'chapters: [{at: 0, title: Start}, {at: *time, title: Second}]',
    'annotations: *marks',
    '',
  ].join('\n');
  await writeFile(join(root, 'setcast.yaml'), yaml);
  await mergeDraftAnnotations(root, draft, { durationSeconds: 60 });
  const written = await readFile(join(root, 'setcast.yaml'), 'utf8');
  expect(written).toContain('chapters: [{at: 0, title: Start}, {at: *time, title: Second}]');
  expect(written).toContain('annotations:\n  - kind: breakdown\n    at: 10\n  - kind: drop');
});

test('a merge that adds only the tempo leaves the annotations as written', async () => {
  const yaml = 'audio: mix.wav\nannotations: [{kind: drop, at: 31}, {kind: breakdown, at: 50}]\n';
  await writeFile(join(root, 'setcast.yaml'), yaml);
  await mergeDraftAnnotations(root, draft, { durationSeconds: 60 });
  const written = await readFile(join(root, 'setcast.yaml'), 'utf8');
  expect(written).toContain('annotations: [{kind: drop, at: 31}, {kind: breakdown, at: 50}]');
  expect(written).toContain('bpm: 174');
});
