import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { parse } from 'yaml';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, test } from 'vite-plus/test';
import { loadLiveProject, loadProject, saveScene } from '@setcast/core/node';
import { Timeline, rampAt, silentAnalyzer } from '@setcast/core';
import { resolveFrame, resolveLiveFrame } from '@setcast/core/react';

async function fixture(root: string) {
  await copyFile(
    new URL('../../../core/src/node/fixtures/probe-tone.mp3', import.meta.url),
    join(root, 'master.mp3'),
  );
  await writeFile(
    join(root, 'live.yaml'),
    'theme: ./own.css\nbpm: 120\nbeatOffset: 0.25\noutput: {width: 640, height: 360, fps: 30}\n',
  );
  await writeFile(join(root, 'own.css'), '.theme-own { color: red; }');
  const { project } = await loadLiveProject(root);
  return saveScene(root, project, { theme: 'own', art: 'none', title: 'Journal scene' });
}

function convert(root: string, events: object[]) {
  const header = {
    type: 'session',
    version: 1,
    sampleRate: 48000,
    originSample: 24000,
    startedAt: '2026-10-22T10:00:00Z',
    captureId: 'test',
  };
  return writeFile(
    join(root, 'session.jsonl'),
    [header, ...events].map((entry) => JSON.stringify(entry)).join('\n'),
  ).then(() => {
    execFileSync(
      process.execPath,
      [
        'packages/cli/bin/setcast.js',
        'replay',
        join(root, 'session.jsonl'),
        '--audio',
        join(root, 'master.mp3'),
        '--offset=-0.1',
      ],
      { stdio: 'pipe' },
    );
  });
}

test('journal CLI creates a standalone finite project with mapped credits, cues, scenes and beat phase', async () => {
  const root = await mkdtemp(join(tmpdir(), 'setcast-replay-'));
  try {
    const saved = await fixture(root);
    await convert(root, [
      { type: 'scene', sample: 0, preset: saved.directory },
      { type: 'credit', sample: 0, title: 'Current' },
      {
        type: 'performance',
        sample: 0,
        from: { intensity: 1, brightness: 1 },
        to: { intensity: 0, brightness: 0 },
        duration: 1,
      },
      { type: 'cue', sample: 12000, kind: 'drop' },
      { type: 'end', sample: 48000 },
    ]);
    const directory = (await readdir(root)).find((name) => name.startsWith('replay-'))!;
    const { project } = await loadProject(join(root, directory), {
      probeDuration: async () => 1.272,
    });
    expect([project.width, project.height, project.fps]).toEqual([640, 360, 30]);
    expect(project.mix.annotations[0]?.at).toBe(150000);
    expect(project.mix.listings[0]?.at).toBe(0);
    const frame = resolveFrame({
      project,
      timeline: new Timeline(project.mix),
      frame: 6,
      analyzer: silentAnalyzer,
    });
    expect(frame.composition.performance?.brightness).toBeCloseTo(0.7);
    expect(frame.composition.project.title).toBe('Journal scene');
    expect(frame.composition.project.beatOffset).toBeCloseTo(1.65);
    const copy = await saveScene(join(root, directory), project, { theme: 'initial', art: 'none' });
    await rm(join(root, saved.directory), { recursive: true });
    await expect(
      loadProject(join(root, directory, copy.directory), { probeDuration: async () => 1.272 }),
    ).resolves.toMatchObject({ project: { scenes: [{ at: 0 }] } });
    expect(await readFile(join(root, 'live.yaml'), 'utf8')).toContain('beatOffset: 0.25');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a journal with controls replays to the --mod-* values of the live output', async () => {
  const root = await mkdtemp(join(tmpdir(), 'setcast-replay-'));
  try {
    await fixture(root);
    await writeFile(
      join(root, 'live.yaml'),
      'theme: ./own.css\noutput: {width: 640, height: 360, fps: 30}\nmodulation: [{source: control:2, target: knob, range: [0, 2]}]\n',
    );
    const { project: live } = await loadLiveProject(root);
    const saved = await saveScene(root, live, { theme: 'own', art: 'none', title: 'Knob' });
    const ramp = {
      at: 0,
      from: { intensity: 1, brightness: 1 },
      to: { intensity: 1.5, brightness: 1, controls: [0, 0.5] },
      duration: 0.2,
    };
    await convert(root, [
      { type: 'scene', sample: 0, preset: saved.directory },
      { type: 'performance', sample: 0, from: ramp.from, to: ramp.to, duration: ramp.duration },
      { type: 'end', sample: 48000 },
    ]);
    const directory = (await readdir(root)).find((name) => name.startsWith('replay-'))!;
    const { project, warnings } = await loadProject(join(root, directory), {
      probeDuration: async () => 1.272,
    });
    expect(warnings.join('\n')).not.toMatch(/control/);
    const timeline = new Timeline(project.mix);
    const liveKnob = (journalTime: number) =>
      resolveLiveFrame({
        project: live,
        analyzer: silentAnalyzer,
        frame: Math.round(journalTime * 30),
        performance: rampAt(ramp, journalTime),
      }).modulation.knob;
    for (const frame of [0, 27]) {
      const replayed = resolveFrame({ project, timeline, frame, analyzer: silentAnalyzer });
      expect(replayed.modulation.knob).toBeCloseTo(liveKnob(frame / 30 + 0.1)!);
    }
    expect(liveKnob(0.1)).toBeCloseTo(0.5);
    expect(liveKnob(1)).toBe(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('journal cues replay to the section and since: values of the live stage', async () => {
  const root = await mkdtemp(join(tmpdir(), 'setcast-replay-'));
  try {
    await fixture(root);
    await writeFile(
      join(root, 'live.yaml'),
      `theme: ./own.css\noutput: {width: 640, height: 360, fps: 30}\nmodulation:
  - {source: since:vj:strobe, target: strobe, window: 0.5}
  - {source: since:drop, target: flash, window: 2}
  - {source: in:breakdown, target: calm, window: 0.2}\n`,
    );
    const { project: live } = await loadLiveProject(root);
    const saved = await saveScene(root, live, { theme: 'own', art: 'none', title: 'Cues' });
    const cues = [
      { type: 'cue', sample: 4800, kind: 'drop' },
      { type: 'cue', sample: 19200, kind: 'vj:strobe' },
      { type: 'cue', sample: 28800, kind: 'drop' },
      { type: 'cue', sample: 28800, kind: 'breakdown' },
    ] as const;
    await convert(root, [
      { type: 'scene', sample: 0, preset: saved.directory },
      ...cues,
      { type: 'end', sample: 48000 },
    ]);
    const directory = (await readdir(root)).find((name) => name.startsWith('replay-'))!;
    const replayRoot = parse(await readFile(join(root, directory, 'setcast.yaml'), 'utf8'));
    expect(replayRoot.annotations.map((entry: { kind: string }) => entry.kind)).toEqual([
      'drop',
      'vj:strobe',
      'breakdown',
    ]);
    expect(replayRoot.annotations[1].data).toBeNull();
    const { project } = await loadProject(join(root, directory), {
      probeDuration: async () => 1.272,
    });
    const timeline = new Timeline(project.mix);
    // Journal sample 0 is capture sample 24000, which the master holds at -0.1 s.
    const origin = 24000 / 48000;
    const liveCues = cues.map((entry) => ({ at: origin + entry.sample / 48000, kind: entry.kind }));
    const sections = new Set<string | undefined>();
    for (let frame = 0; frame < 27; frame++) {
      const replayed = resolveFrame({ project, timeline, frame, analyzer: silentAnalyzer });
      sections.add(replayed.mix.mixSection?.kind);
      const shown = resolveLiveFrame({
        project: live,
        analyzer: silentAnalyzer,
        frame: Math.round((frame / 30 + 0.1 + origin) * 30),
        cues: liveCues,
      });
      expect(replayed.mix.mixSection?.kind).toBe(shown.mix.mixSection?.kind);
      for (const target of ['strobe', 'flash', 'calm'])
        expect(replayed.modulation[target]).toBeCloseTo(shown.modulation[target]!, 5);
    }
    expect([...sections]).toEqual(['drop', 'breakdown']);
    const strobe = resolveFrame({ project, timeline, frame: 10, analyzer: silentAnalyzer });
    expect(strobe.modulation.strobe).toBeCloseTo(1 - 1 / 30 / 0.5);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('replay rejects root scene copies and removes the partial project', async () => {
  const root = await mkdtemp(join(tmpdir(), 'setcast-replay-'));
  try {
    await fixture(root);
    await expect(convert(root, [{ type: 'scene', sample: 0, preset: '.' }])).rejects.toThrow();
    expect((await readdir(root)).some((name) => name.startsWith('replay-'))).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a local package travels through a journal snapshot and replay to the replay root', async () => {
  const root = await mkdtemp(join(tmpdir(), 'setcast-replay-'));
  try {
    const zod = JSON.stringify(
      pathToFileURL(createRequire(import.meta.resolve('@setcast/core')).resolve('zod')).href,
    );
    const core = JSON.stringify(import.meta.resolve('@setcast/core'));
    await mkdir(join(root, 'plugins/pair'), { recursive: true });
    await writeFile(
      join(root, 'plugins/pair/package.json'),
      JSON.stringify({
        name: 'pair',
        type: 'module',
        exports: { './setcast': './schema.js', './setcast/browser': './browser.js' },
      }),
    );
    await writeFile(
      join(root, 'plugins/pair/schema.js'),
      `import { z } from ${zod}; import { effectSchema } from ${core};
      export default { apiVersion: 1,
        visualizers: [{ name: 'pair-pulse', schema: z.strictObject({ name: z.literal('pair-pulse') }) }],
        effects: [{ name: 'pair-tint', schema: effectSchema('pair-tint', 1, {}) }] };`,
    );
    await writeFile(join(root, 'plugins/pair/browser.js'), 'export default {};');
    await copyFile(
      new URL('../../../core/src/node/fixtures/probe-tone.mp3', import.meta.url),
      join(root, 'master.mp3'),
    );
    await writeFile(join(root, 'own.css'), '.theme-own { color: red; }');
    await writeFile(
      join(root, 'live.yaml'),
      'theme: ./own.css\nplugins: [./plugins/pair]\nvisualizer: {name: pair-pulse}\neffects: [{name: pair-tint}]\n',
    );
    const { project: live } = await loadLiveProject(root);
    const saved = await saveScene(root, live, { theme: 'own', art: 'none' }, { kind: 'journal' });
    await convert(root, [
      { type: 'scene', sample: 0, preset: saved.directory },
      { type: 'end', sample: 48000 },
    ]);
    const directory = (await readdir(root)).find((name) => name.startsWith('replay-'))!;
    const replayRoot = parse(await readFile(join(root, directory, 'setcast.yaml'), 'utf8'));
    expect(replayRoot.plugins).toEqual(['../plugins/pair']);
    const scene = parse(await readFile(join(root, directory, 'scenes/0/live.yaml'), 'utf8'));
    expect(scene.plugins).toEqual(['../../../plugins/pair']);
    const { project } = await loadProject(join(root, directory), {
      probeDuration: async () => 1.272,
    });
    expect(project.plugins?.map((plugin) => plugin.name)).toEqual(['pair-pulse', 'pair-tint']);
    expect(project.scenes![0]!.scene.plugins?.[0]?.resolveFrom).toBe('scenes/0');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
