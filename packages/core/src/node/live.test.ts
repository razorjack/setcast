import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import type { Theme } from '../theme.ts';
import { loadLiveProject } from './live.ts';

let dir: string;
let themes: Record<string, Theme>;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'setcast-live-'));
  const cssFile = join(dir, 'theme.css');
  await writeFile(cssFile, '.setcast { color: white; }');
  themes = { 'sterile-tech': { name: 'sterile-tech', cssFile, modulation: [] } };
});
afterAll(() => rm(dir, { recursive: true, force: true }));

test('a live image theme needs a still background too', async () => {
  const photo = { ...themes['sterile-tech']!, requiresImage: true };
  await expect(loadLiveProject(dir, { themes: { 'sterile-tech': photo } })).rejects.toThrow(
    /requires a still image background/,
  );
});

test('loads defaults without a configuration, audio file or duration probe', async () => {
  const { project, warnings } = await loadLiveProject(dir, { themes });
  expect(project).toMatchObject({
    mix: null,
    audio: null,
    panel: null,
    tracklist: null,
    live: { clock: false, input: { channels: null, gain: 1, delay: 0 } },
  });
  expect(project.css).toContain('color: white');
  expect(warnings).toEqual([]);
});

test('resolves live settings and omits whole-set visualizers with a warning', async () => {
  await writeFile(
    join(dir, 'live.yaml'),
    `
title: Vinyl room
input: {device: Interface, channels: [3, 4], gain: 2, delay: 0.1}
visualizer: [{name: spectrum}, {name: overview}]
clock: true
output: {width: 1280, height: 720, fps: 60}
`,
  );
  const { project, warnings } = await loadLiveProject(dir, { themes });
  expect(project.live).toEqual({
    clock: true,
    input: { device: 'Interface', channels: [3, 4], gain: 2, delay: 0.1 },
  });
  expect(project.width).toBe(1280);
  expect(project.visualizers.map(({ name }) => name)).toEqual(['spectrum']);
  expect(warnings).toEqual([expect.stringContaining('Whole-set visualizers are omitted')]);
});

test('configuration errors name live.yaml and the invalid field', async () => {
  for (const [yaml, path, message] of [
    ['input: {channels: [0, 2]}', 'input.channels[0]', 'Input channels start at 1'],
    ['input: {delay: -1}', 'input.delay', 'cannot be negative'],
    ['visualizer: {name: unknown}', 'visualizer.name', 'Unknown visualizer'],
    ['testPattern: {detailSize: 0}', 'testPattern.detailSize', 'at least 1 composition pixel'],
  ]) {
    await writeFile(join(dir, 'live.yaml'), yaml!);
    await expect(loadLiveProject(dir, { themes })).rejects.toMatchObject({
      file: 'live.yaml',
      issues: [{ path, message: expect.stringContaining(message!) }],
    });
  }
});

test('live assets retain project path containment', async () => {
  await writeFile(join(dir, 'live.yaml'), 'background: ../outside.png');
  await expect(loadLiveProject(dir, { themes })).rejects.toMatchObject({
    message: 'background path leaves the project directory: ../outside.png',
    hint: expect.stringContaining('Use a path inside'),
  });
  await expect(loadLiveProject(join(dir, 'missing'), { themes })).rejects.toMatchObject({
    message: expect.stringContaining('Live project directory does not exist'),
    hint: expect.stringContaining('Choose an existing directory'),
  });
});

test('missing sequence scenes fail before starting the player', async () => {
  await writeFile(join(dir, 'live.yaml'), 'sequence: {scenes: [{preset: saved-scene-missing}]}');
  await expect(loadLiveProject(dir, { themes })).rejects.toMatchObject({
    message: expect.stringContaining('sequence.scenes[0].preset'),
    hint: expect.stringContaining('live.yaml'),
  });
});

test('cue, band and control routes react live; play routes, until: and namespaced spans rest', async () => {
  const live = join(dir, 'routes');
  await mkdir(live, { recursive: true });
  const reacting = [
    '{source: band:40-90, target: kick}',
    '{source: control:1, target: knob}',
    '{source: since:drop, target: flash, when: drop}',
    '{source: since:vj:strobe, target: strobe}',
    '{source: in:breakdown, target: calm}',
  ];
  await writeFile(join(live, 'live.yaml'), `modulation: [${reacting.join(', ')}]\n`);
  expect((await loadLiveProject(live, { themes })).warnings).toEqual([]);
  const resting = [
    '{source: until:drop, target: rise}',
    '{source: in:vj:strobe, target: hold}',
    '{source: bass, target: panel, scope: play}',
    '{source: until:drop, target: rise-again}',
    '{source: since:note, target: written}',
    '{source: since:drop:x, target: typo}',
    '{source: since:technique:x, target: borrowed}',
  ];
  await writeFile(join(live, 'live.yaml'), `modulation: [${resting.join(', ')}]\n`);
  expect((await loadLiveProject(live, { themes })).warnings).toEqual([
    'Live routes on until:drop, in:vj:strobe, bass (scope: play) stay at their resting values. A live session has no plays, so scope: play routes rest; its cues are moments without an end or a known next one, so until: sources and in:<namespace>:<name> spans rest. Drive live routes from audio, tempo, controls, since:<cue kind> (a built-in cue or a namespaced kind such as vj:strobe) or in:<section>.',
    'Live route on since:note stays at its resting value, because no cue can have that kind. "note" is an annotation kind that a cue cannot carry, because it needs text. Write it under annotations: in setcast.yaml, or use a namespaced kind such as vj:note.',
    'Live route on since:drop:x stays at its resting value, because no cue can have that kind. Cue kind "drop:x" uses the built-in kind drop as its namespace. Write drop alone for that cue, or choose a namespace of your own, as in vj:x.',
    'Live route on since:technique:x stays at its resting value, because no cue can have that kind. Cue kind "technique:x" uses the annotation kind technique as its namespace. Choose a namespace of your own, as in vj:x.',
  ]);
});
