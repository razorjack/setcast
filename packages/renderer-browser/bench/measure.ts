// Elements marked `data-sc-measure` carry --bg-luma-behind and --bg-detail-behind exactly while
// the stage shows measured image art. Per-play backgrounds switch one export between image art,
// no art and video art. One capture page renders those frames in a shuffled order, including an
// element that exists only on even frames and one outside the frame; a fresh page and a
// transparent page check that values never depend on the frame rendered before.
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

const MEASURED = [
  '.probe-steady',
  '.probe-even',
  '.probe-outside',
  '.lower-third-credit',
  '.lower-third-countdown',
  '.sc-panel',
];
const INSIDE = MEASURED.filter((selector) => selector !== '.probe-outside');

/** Frames inside each play: image art, then none, then video, then image again. */
const FRAMES = { image: 10, none: 30, video: 55, later: 80 };

type Reading = Record<string, { present: boolean; luma: string; detail: string }>;

const directory = await mkdtemp(join(tmpdir(), 'setcast-measure-'));
try {
  const project = await writeProject(directory);
  const readings = await withRenderSession(() => readFrames(project, directory));
  checkReadings(readings);
  process.stdout.write(
    'Measured elements: PASS (plugin elements measured over image art only; none after no art, video art or transparent output; values independent of frame order)\n',
  );
} finally {
  await rm(directory, { recursive: true, force: true });
}

async function writeProject(dir: string): Promise<ResolvedProject> {
  await createFixture(dir);
  await cp(lowerThird, join(dir, 'plugins/lower-third'), { recursive: true });
  await writeProbe(join(dir, 'plugins/probe'));
  writeVideo(join(dir, 'loop.mp4'));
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
  - { at: 0, title: Image, label: Fixture, background: art.svg }
  - { at: 0.8, title: None, label: Fixture }
  - { at: 1.6, title: Video, label: Fixture, background: loop.mp4 }
  - { at: 2.4, title: Image again, label: Fixture, background: art.svg }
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
import { useFrame } from '@setcast/core/react';
function Probe() {
  const { frame } = useFrame();
  return h('div', { className: 'probe' },
    h('div', { className: 'probe-steady', 'data-sc-measure': '' }),
    frame % 2 === 0 && h('div', { className: 'probe-even', 'data-sc-measure': '' }),
    h('div', { className: 'probe-outside', 'data-sc-measure': '' }));
}
export default { visualizers: { probe: Probe } };`,
  );
  await writeFile(
    join(dir, 'probe.css'),
    `.probe > div { position: absolute; top: 40px; width: 120px; height: 60px; }
.probe .probe-steady { left: 40px; }
.probe .probe-even { left: 240px; }
.probe .probe-outside { left: 700px; }`,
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

interface Readings {
  session: Map<number, Reading>;
  fresh: Map<number, Reading>;
  transparent: Reading;
}

/** One page renders every frame in a shuffled order; a fresh page and a transparent one follow. */
async function readFrames(project: ResolvedProject, projectDir: string): Promise<Readings> {
  const order = [
    FRAMES.image,
    FRAMES.image + 1,
    FRAMES.none,
    FRAMES.video,
    FRAMES.later,
    FRAMES.none,
    FRAMES.image,
    FRAMES.video,
    FRAMES.later + 1,
    FRAMES.image + 2,
  ];
  const session = new Map<number, Reading>();
  const fresh = new Map<number, Reading>();
  await withCapturePages(project, { projectDir }, 2, async ([first, second]) => {
    for (const frame of order) session.set(frame, await readFrame(first!, frame));
    for (const frame of [FRAMES.image + 2, FRAMES.later])
      fresh.set(frame, await readFrame(second!, frame));
  });
  const transparent = await withCapturePages(
    { ...project, transparent: true },
    { projectDir },
    1,
    ([page]) => readFrame(page!, FRAMES.image),
  );
  return { session, fresh, transparent };
}

async function readFrame(page: Page, frame: number): Promise<Reading> {
  await prepareFrame(page, frame);
  return page.evaluate((selectors) => {
    const reading: Reading = {};
    for (const selector of selectors) {
      const element = document.querySelector<HTMLElement>(selector);
      reading[selector] = {
        present: element !== null,
        luma: element?.style.getPropertyValue('--bg-luma-behind') ?? '',
        detail: element?.style.getPropertyValue('--bg-detail-behind') ?? '',
      };
    }
    return reading;
  }, MEASURED);
}

function checkReadings({ session, fresh, transparent }: Readings) {
  for (const frame of [FRAMES.image, FRAMES.image + 2, FRAMES.later]) {
    assertMeasured(session.get(frame)!, frame, INSIDE);
    assertUnmeasured(session.get(frame)!, frame, ['.probe-outside']);
  }
  for (const frame of [FRAMES.image + 1, FRAMES.later + 1]) {
    const reading = session.get(frame)!;
    assert(!reading['.probe-even']!.present, `frame ${frame}: the even-frame element exists`);
    assertMeasured(
      reading,
      frame,
      INSIDE.filter((selector) => selector !== '.probe-even'),
    );
  }
  for (const frame of [FRAMES.none, FRAMES.video]) assertUnmeasured(session.get(frame)!, frame);
  assertUnmeasured(transparent, FRAMES.image);
  for (const [frame, reading] of fresh)
    assert.deepEqual(session.get(frame), reading, `frame ${frame} depends on the previous frame`);
}

function assertMeasured(reading: Reading, frame: number, selectors: string[]) {
  for (const selector of selectors) {
    const { present, luma, detail } = reading[selector]!;
    assert(present, `frame ${frame}: ${selector} is missing`);
    assert.match(luma, /^\d\.\d{3}$/, `frame ${frame}: ${selector} has no --bg-luma-behind`);
    assert.match(detail, /^\d\.\d{3}$/, `frame ${frame}: ${selector} has no --bg-detail-behind`);
  }
}

function assertUnmeasured(reading: Reading, frame: number, selectors = MEASURED) {
  for (const selector of selectors) {
    const { luma, detail } = reading[selector]!;
    assert.equal(luma, '', `frame ${frame}: ${selector} keeps --bg-luma-behind ${luma}`);
    assert.equal(detail, '', `frame ${frame}: ${selector} keeps --bg-detail-behind ${detail}`);
  }
}
