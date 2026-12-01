// Elements marked `data-sc-measure` carry --bg-luma-behind and --bg-detail-behind exactly while
// the stage shows measured image art. Per-play backgrounds switch one export between bright art,
// no art, video art and dark art. One capture page renders those frames in a shuffled order. The
// probes are an element that exists only on even frames, one outside the frame, an off-frame child
// of a measured element, a retained element that loses its marker on odd frames, one mounted
// after a readiness hold resolves and one that moves from white art onto a checkerboard then. A fresh page and a transparent page check that values never
// depend on the frame rendered before. Readings are computed values, so inheritance counts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import type { ResolvedProject } from '@setcast/core';
import { createFixture, fixtureProject } from '../../../scripts/export-acceptance/fixture.ts';
import { prepareFrame, withCapturePages, withRenderSession } from '../src/export/session.ts';

const lowerThird = fileURLToPath(
  new URL('../../../examples/setcast-viz-lower-third', import.meta.url),
);

const PROBES = [
  '.probe-steady',
  '.probe-even',
  '.probe-outside',
  '.probe-nested',
  '.probe-toggled',
  '.probe-held',
  '.probe-moved',
  '.lower-third-credit',
  '.lower-third-countdown',
  '.sc-panel',
];
/** Probes that exist on every frame; `.probe-even` exists on even frames only. */
const PERSISTENT = PROBES.filter((selector) => selector !== '.probe-even');
const OFF_FRAME = ['.probe-outside', '.probe-nested'];

/** Frames inside each play: bright art, then none, then video, then dark art. */
const FRAMES = { bright: 10, none: 30, video: 55, dark: 80 };

/** White on the left half, a 40 px checkerboard on the right; the dark art is flat #111. */
const BRIGHT_ART = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">
  <defs><pattern id="c" width="80" height="80" patternUnits="userSpaceOnUse">
    <rect width="80" height="80" fill="#000"/><rect width="40" height="40" fill="#fff"/>
    <rect x="40" y="40" width="40" height="40" fill="#fff"/></pattern></defs>
  <rect width="320" height="360" fill="#fff"/><rect x="320" width="320" height="360" fill="url(#c)"/>
</svg>`;
const DARK_ART =
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#111"/></svg>';

type Reading = Record<string, { present: boolean; luma: string; detail: string }>;
interface Sample {
  page: 'session' | 'fresh' | 'transparent';
  frame: number;
  reading: Reading;
}

const directory = await mkdtemp(join(tmpdir(), 'setcast-measure-'));
try {
  const project = await writeProject(directory);
  const samples = await withRenderSession(() => readFrames(project, directory));
  checkSamples(samples);
  process.stdout.write(
    'Measured elements: PASS (plugin elements measured over image art only, with the values of the art under them; none after no art, video art or transparent output, outside the frame or without the marker; held mounts and moves measured; values independent of frame order)\n',
  );
} finally {
  await rm(directory, { recursive: true, force: true });
}

async function writeProject(dir: string): Promise<ResolvedProject> {
  await createFixture(dir);
  await cp(lowerThird, join(dir, 'plugins/lower-third'), { recursive: true });
  await writeProbe(join(dir, 'plugins/probe'));
  writeVideo(join(dir, 'loop.mp4'));
  await writeFile(join(dir, 'bright.svg'), BRIGHT_ART);
  await writeFile(join(dir, 'dark.svg'), DARK_ART);
  await writeFile(join(dir, 'theme.css'), '.setcast { background: #202020; color: white; }');
  await writeFile(
    join(dir, 'setcast.yaml'),
    `title: Measured elements
audio: tone.wav
theme: ./theme.css
output: { width: 640, height: 360, fps: 30 }
plugins: [./plugins/probe, ./plugins/lower-third]
visualizer: [{ name: probe }, { name: lower-third, countdown: 300 }]
plays:
  - { at: 0, title: Bright, label: Fixture, background: bright.svg }
  - { at: 0.8, title: None, label: Fixture }
  - { at: 1.6, title: Video, label: Fixture, background: loop.mp4 }
  - { at: 2.4, title: Dark, label: Fixture, background: dark.svg }
annotations:
  - { kind: drop, at: 3.1 }
`,
  );
  return fixtureProject(dir);
}

async function writeProbe(dir: string) {
  await mkdir(dir);
  await writeFile(
    join(dir, 'package.json'),
    JSON.stringify({
      name: 'probe',
      type: 'module',
      exports: { './setcast': './schema.js', './setcast/browser': './browser.js' },
    }),
  );
  await writeFile(
    join(dir, 'schema.js'),
    `import { z } from 'zod';
export default { apiVersion: 1, visualizers: [{ name: 'probe', audio: false, css: './probe.css',
  schema: z.strictObject({ name: z.literal('probe') }) }] };`,
  );
  await writeFile(
    join(dir, 'browser.js'),
    `import { createElement as h } from 'react';
import { useFrame, useHoldUntil } from '@setcast/core/react';
const mark = { 'data-sc-measure': '' };
function Probe() {
  const { frame } = useFrame();
  const held = useHoldUntil('probe-held', () => new Promise((resolve) => setTimeout(resolve, 100)));
  const moved = useHoldUntil('probe-moved', () => new Promise((resolve) => setTimeout(resolve, 250)));
  const even = frame % 2 === 0;
  return h('div', { className: 'probe' },
    h('div', { className: 'probe-steady', ...mark }, h('div', { className: 'probe-nested', ...mark })),
    even && h('div', { className: 'probe-even', ...mark }),
    h('div', { className: 'probe-outside', ...mark }),
    h('div', { className: 'probe-toggled', ...(even ? mark : {}) }),
    held && h('div', { className: 'probe-held', ...mark }),
    h('div', { className: moved ? 'probe-moved probe-moved-held' : 'probe-moved', ...mark }));
}
export default { visualizers: { probe: Probe } };`,
  );
  await writeFile(
    join(dir, 'probe.css'),
    `.probe div { position: absolute; top: 40px; width: 120px; height: 60px; }
.probe .probe-steady { left: 40px; }
.probe .probe-nested { left: 760px; top: 0; }
.probe .probe-even { left: 400px; }
.probe .probe-outside { left: 700px; }
.probe .probe-toggled { left: 40px; top: 140px; }
.probe .probe-held { left: 180px; top: 140px; }
.probe .probe-moved { left: 40px; top: 240px; }
.probe .probe-moved-held { left: 400px; }`,
  );
}

function writeVideo(file: string) {
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=white:s=640x360:r=30:d=1',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    file,
  ]);
}

/** One page renders every frame in a shuffled order; a fresh page and a transparent one follow. */
async function readFrames(project: ResolvedProject, projectDir: string): Promise<Sample[]> {
  const order = [
    FRAMES.bright,
    FRAMES.bright + 1,
    FRAMES.none,
    FRAMES.video,
    FRAMES.dark,
    FRAMES.none,
    FRAMES.bright,
    FRAMES.video,
    FRAMES.dark + 1,
    FRAMES.bright + 2,
  ];
  const samples: Sample[] = [];
  await withCapturePages(project, { projectDir }, 2, async ([session, fresh]) => {
    for (const frame of order)
      samples.push({ page: 'session', frame, reading: await readFrame(session!, frame) });
    for (const frame of [FRAMES.bright + 2, FRAMES.dark, FRAMES.dark + 1])
      samples.push({ page: 'fresh', frame, reading: await readFrame(fresh!, frame) });
  });
  await withCapturePages({ ...project, transparent: true }, { projectDir }, 1, async ([page]) => {
    for (const frame of [FRAMES.bright, FRAMES.dark])
      samples.push({ page: 'transparent', frame, reading: await readFrame(page!, frame) });
  });
  return samples;
}

async function readFrame(page: Page, frame: number): Promise<Reading> {
  await prepareFrame(page, frame);
  return page.evaluate((selectors) => {
    const reading: Reading = {};
    for (const selector of selectors) {
      const element = document.querySelector<HTMLElement>(selector);
      const style = element ? getComputedStyle(element) : null;
      reading[selector] = {
        present: element !== null,
        luma: style?.getPropertyValue('--bg-luma-behind').trim() ?? '',
        detail: style?.getPropertyValue('--bg-detail-behind').trim() ?? '',
      };
    }
    return reading;
  }, PROBES);
}

function checkSamples(samples: Sample[]) {
  for (const sample of samples) checkSample(sample);
  const sessionAt = (frame: number) =>
    samples.find((sample) => sample.page === 'session' && sample.frame === frame)!.reading;
  for (const sample of samples.filter((sample) => sample.page !== 'transparent'))
    assert.deepEqual(
      sample.reading,
      sessionAt(sample.frame),
      `frame ${sample.frame} on the ${sample.page} page depends on the frames rendered before`,
    );
}

function checkSample({ page, frame, reading }: Sample) {
  const at = `${page} page, frame ${frame}`;
  const even = frame % 2 === 0;
  for (const selector of PERSISTENT)
    assert(reading[selector]!.present, `${at}: ${selector} is missing`);
  assert.equal(reading['.probe-even']!.present, even, `${at}: .probe-even exists on an odd frame`);
  const art = page === 'transparent' ? null : imageArtAt(frame);
  if (!art) return assertUnmeasured(reading, at, PROBES);

  assertUnmeasured(reading, at, even ? OFF_FRAME : [...OFF_FRAME, '.probe-toggled']);
  const measured = [
    '.probe-steady',
    '.probe-held',
    '.probe-moved',
    '.lower-third-credit',
    '.lower-third-countdown',
    '.sc-panel',
  ];
  if (even) measured.push('.probe-even', '.probe-toggled');
  for (const selector of measured) assertMeasured(reading, at, selector);
  const steady = reading['.probe-steady']!;
  if (art === 'dark') {
    assert(Number(steady.luma) < 0.1, `${at}: dark art measured as ${steady.luma}`);
    return;
  }
  assert(Number(steady.luma) > 0.9, `${at}: white art measured as ${steady.luma}`);
  assert(Number(steady.detail) < 0.02, `${at}: flat white measured as busy: ${steady.detail}`);
  const moved = reading['.probe-moved']!;
  assert(
    Number(moved.detail) > 0.1,
    `${at}: the moved plate keeps its old reading: ${moved.detail}`,
  );
  if (!even) return;
  const checker = reading['.probe-even']!;
  assert(
    Number(checker.detail) > 0.1,
    `${at}: the checkerboard measured as calm: ${checker.detail}`,
  );
}

/** The image art the background shows at a frame: the first play's or the last play's. */
function imageArtAt(frame: number): 'bright' | 'dark' | null {
  if (frame < 24) return 'bright';
  if (frame >= 72) return 'dark';
  return null;
}

function assertMeasured(reading: Reading, at: string, selector: string) {
  const { luma, detail } = reading[selector]!;
  assert.match(luma, /^\d\.\d{3}$/, `${at}: ${selector} has no --bg-luma-behind`);
  assert.match(detail, /^\d\.\d{3}$/, `${at}: ${selector} has no --bg-detail-behind`);
}

function assertUnmeasured(reading: Reading, at: string, selectors: string[]) {
  for (const selector of selectors) {
    const { luma, detail } = reading[selector]!;
    assert.equal(luma, '', `${at}: ${selector} has --bg-luma-behind ${luma}`);
    assert.equal(detail, '', `${at}: ${selector} has --bg-detail-behind ${detail}`);
  }
}
