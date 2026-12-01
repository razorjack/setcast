import { spawnSync } from 'node:child_process';
import { appendFile, copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vite-plus/test';
import { loadProject, probeAudio } from '@setcast/core/node';
import { themes } from '@setcast/themes';

const cli = fileURLToPath(new URL('../../bin/setcast.js', import.meta.url));
const inspect = (...args: string[]) =>
  spawnSync(process.execPath, [cli, 'inspect', ...args], { encoding: 'utf8' });

test('pasting inspect --appearance changes nothing the project draws, and leaves no route behind', async () => {
  const root = await mkdtemp(join(tmpdir(), 'setcast-inspect-appearance-'));
  const load = (effects?: string[]) =>
    loadProject(root, {
      themes,
      effects,
      probeDuration: (audio, dir) => probeAudio({ audio }, dir),
    });
  try {
    await copyFile(
      new URL('../../../core/src/node/fixtures/probe-tone.mp3', import.meta.url),
      join(root, 'tone.mp3'),
    );
    await writeFile(
      join(root, 'setcast.yaml'),
      'audio: tone.mp3\ntheme: darkroom\nplays: [{ at: 0, title: Tone }]\n',
    );
    const before = await load();
    const toggledBefore = await load([]);
    expect(before.project.effects.map((effect) => effect.name)).toEqual(['grain']);

    const printed = inspect(root, '--appearance');
    expect(printed.status).toBe(0);
    expect(printed.stdout).toMatch(/^visualizer:\n/);
    expect(printed.stdout).toContain('tracklist:\n  before:');
    expect(printed.stdout).not.toMatch(/^(theme|modulation):/m);
    const relief = inspect(root, '--appearance', '--theme', 'relief');
    expect(relief.stdout).toContain('name: ridgeline');
    await appendFile(join(root, 'setcast.yaml'), printed.stdout);

    const after = await load();
    expect(after.project).toEqual(before.project);
    const toggledAfter = await load([]);
    expect(toggledAfter.project.modulation).toEqual(toggledBefore.project.modulation);
    expect(
      toggledAfter.project.modulation.some((route) => route.target.startsWith('fx-grain')),
    ).toBe(false);

    const misuse = inspect(root, '--theme', 'relief');
    expect(misuse.status).toBe(2);
    expect(misuse.stderr + misuse.stdout).toContain('--theme applies to --appearance only.');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 20_000);
