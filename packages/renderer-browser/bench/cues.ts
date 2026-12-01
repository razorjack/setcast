import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  MAX_CUE_KINDS,
  MidiProfileSchema,
  Timeline,
  evaluateModulation,
  readSession,
  silentAnalyzer,
} from '@setcast/core';
import { loadLiveProject, loadProject } from '@setcast/core/node';
import { themes } from '../../themes/src/index.ts';
import { play } from '../src/index.ts';
import { launchLiveBrowser, pageErrors, writeFixture } from './live-harness.ts';

declare global {
  interface Window {
    emitMidi: (bytes: number[]) => void;
  }
}

/** The stage values a check reads, with the live frame that drew them. */
interface LiveReading {
  frame: number;
  section: string | null;
  values: Record<string, number>;
}

const TARGETS = ['flash', 'strobe', 'calm'];
const out = resolve('examples/demo/out/cues-check');
await mkdir(out, { recursive: true });
const root = await writeFixture('cues', {
  'live.yaml': JSON.stringify({
    title: 'Cue fixture',
    output: { width: 960, height: 540, fps: 30 },
    effects: [{ name: 'signal', signal: 0 }],
    modulation: [
      { source: 'since:drop', target: 'fx-signal-lock', window: 30 },
      { source: 'since:drop', target: 'flash', window: 30 },
      { source: 'since:vj:strobe', target: 'strobe', window: 30 },
      { source: 'in:breakdown', target: 'calm', window: 30 },
    ],
    midi: { name: 'Cue pads', mapping: { 'note:1:40': 'cue:vj:strobe' } },
  }),
});
await writeFile(join(root, 'master.wav'), silentWav(120));
const { project } = await loadLiveProject(root, { themes });
const server = await play(project, { projectDir: root, port: 0 });
const browser = await launchLiveBrowser({ autoplay: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
const errors = pageErrors(page);
await page.addInitScript(fakeMidi);
try {
  await page.goto(server.url);
  await page.getByRole('button', { name: 'Start input', exact: true }).click();
  await page.locator('main[data-capture=running]').waitFor();
  await journalClearsSections();
  await cuesDriveTheStage();
  const reading = await readStage();
  const journal = await finishJournal();
  await replayMatches(journal, reading);
  await learnNamespacedCue();
  await kindLimit();
  assert.equal(await page.locator('main').getAttribute('data-dropped'), '0');
  assert.deepEqual(errors, []);
  process.stdout.write(
    'Cues: PASS (panel and MIDI cues on stage, earlier-moment route, journal start, replay, learn, kind limit)\n',
  );
} catch (error) {
  await page.screenshot({ path: join(out, 'failure.png') });
  await writeFile(join(out, 'failure.txt'), `${String(error)}\n${await page.innerText('body')}`);
  throw error;
} finally {
  await browser.close();
  await server.close();
  await rm(root, { recursive: true, force: true });
}

/** A section cued before the journal starts leaves the stage when the journal starts. */
async function journalClearsSections() {
  await page.getByRole('button', { name: 'breakdown', exact: true }).click();
  await stageSection('breakdown');
  await page.locator('.sc-live-journal summary').click();
  await page.getByRole('button', { name: 'Start journal', exact: true }).click();
  await page.getByRole('button', { name: 'Finish journal', exact: true }).waitFor();
  await stageSection(null);
  assert.equal(await stageValue('--mod-calm'), 0);
}

/**
 * A panel drop and a MIDI pad drive `since:` routes. Signal averages its lock route over the last
 * 0.3 s, each moment with the cues as they stood then: the herringbone is opaque before the drop,
 * and once every sampled moment follows the drop it nearly vanishes, which it cannot do unless
 * the earlier moments see the cue.
 */
async function cuesDriveTheStage() {
  assert.equal(await herringbone(), 1);
  await page.getByRole('button', { name: 'drop', exact: true }).click();
  await stageSection('drop');
  await page.waitForFunction(() => {
    const value = document
      .querySelector<HTMLElement>('.sc-live-scene[data-ready="true"] .setcast')
      ?.style.getPropertyValue('--mod-flash');
    return Number(value) > 0.9;
  });
  await page.waitForTimeout(600);
  const opacity = await herringbone();
  assert(opacity < 0.2, `Signal's earlier moments missed the drop cue: herringbone ${opacity}`);
  await connectMidi();
  await page.evaluate(() => window.emitMidi([0x90, 40, 127]));
  await page.waitForFunction(() => {
    const value = document
      .querySelector<HTMLElement>('.sc-live-scene[data-ready="true"] .setcast')
      ?.style.getPropertyValue('--mod-strobe');
    return Number(value) > 0.9;
  });
  await page.waitForTimeout(400);
}

async function readStage(): Promise<LiveReading> {
  return page.evaluate((targets) => {
    const stage = document.querySelector<HTMLElement>(
      '.sc-live-scene[data-ready="true"] .setcast',
    )!;
    const frame = Number(document.querySelector('main')!.getAttribute('data-frame'));
    const values = Object.fromEntries(
      targets.map((target) => [target, Number(stage.style.getPropertyValue(`--mod-${target}`))]),
    );
    return { frame, section: stage.getAttribute('data-section'), values };
  }, TARGETS);
}

async function finishJournal() {
  await page.getByRole('button', { name: 'Finish journal', exact: true }).click();
  const saved = await page
    .locator('.sc-live-journal p')
    .filter({ hasText: 'Saved to ' })
    .innerText();
  const file = saved.replace('Saved to ', '');
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll<HTMLButtonElement>('.sc-live-journal button')].find(
        (button) => button.textContent === 'Start journal',
      )?.disabled,
  );
  return { file, ...readSession(await readFile(join(root, file), 'utf8')) };
}

/**
 * The replay holds the two cues at their journal samples, not the breakdown cued before the
 * journal, and draws the live reading's values at the same moment.
 */
async function replayMatches(
  journal: Awaited<ReturnType<typeof finishJournal>>,
  reading: LiveReading,
) {
  const cues = journal.events.filter((event) => event.type === 'cue');
  assert.deepEqual(
    cues.map((event) => event.kind),
    ['drop', 'vj:strobe'],
  );
  assert(cues.every((event) => event.sample > 0));
  const replayed = await replayProject(journal.file);
  const { header } = journal;
  assert.deepEqual(
    replayed.mix.annotations.map((annotation) => [annotation.kind, annotation.at]),
    cues.map((event) => [event.kind, Math.round((event.sample / header.sampleRate) * 1e6)]),
  );
  const strobe = replayed.mix.annotations.find((annotation) => annotation.kind === 'vj:strobe');
  assert(
    strobe && 'data' in strobe && strobe.data === null,
    'The pad cue replayed without data: null',
  );
  const timeline = new Timeline(replayed.mix);
  assert.equal(timeline.at(0).mixSection, null, 'The replay began inside a section');
  const time = reading.frame / project.fps - header.originSample / header.sampleRate;
  const mix = timeline.at(time);
  const modulation = evaluateModulation(replayed.modulation, {
    time,
    fps: replayed.fps,
    mix,
    analyzer: silentAnalyzer,
    bpm: replayed.bpm,
    beatOffset: replayed.beatOffset,
  });
  assert.equal(mix.mixSection?.kind ?? null, reading.section);
  for (const target of TARGETS)
    assert(
      Math.abs(modulation[target]! - reading.values[target]!) < 2e-3,
      `--mod-${target}: live ${reading.values[target]}, replay ${modulation[target]}`,
    );
}

async function replayProject(file: string) {
  execFileSync(
    process.execPath,
    [
      'packages/cli/bin/setcast.js',
      'replay',
      join(root, file),
      '--audio',
      join(root, 'master.wav'),
      '--offset',
      '0',
    ],
    { stdio: 'pipe' },
  );
  const directory = (await readdir(root)).find((entry) => entry.startsWith('replay-'))!;
  const loaded = await loadProject(join(root, directory), {
    themes,
    probeDuration: async () => 120,
  });
  return loaded.project;
}

/** A namespaced cue action is learned through the text field beside the learn list. */
async function learnNamespacedCue() {
  await page.getByLabel('MIDI action', { exact: true }).selectOption('cue:<namespace>:<name>');
  await page.getByLabel('MIDI cue kind', { exact: true }).fill('strobe');
  await page.getByText('Cue kind "strobe" is not built in.', { exact: false }).waitFor();
  assert(await page.getByRole('button', { name: 'Learn MIDI', exact: true }).isDisabled());
  await page.getByLabel('MIDI cue kind', { exact: true }).fill('vj:learned');
  await page.getByRole('button', { name: 'Learn MIDI', exact: true }).click();
  await page.evaluate(() => window.emitMidi([0x90, 41, 127]));
  await page.getByRole('button', { name: 'Learn MIDI', exact: true }).waitFor();
  const mapping = (await exportProfile()).mapping;
  assert.equal(mapping['note:1:41'], 'cue:vj:learned');
}

/** Two kinds are held now; fill the session to its kind limit, then one more is refused. */
async function kindLimit() {
  const field = page.getByLabel('Cue kind', { exact: true });
  for (let index = 0; index < MAX_CUE_KINDS - 3; index++) {
    await field.fill(`vj:kind-${index}`);
    await field.press('Enter');
  }
  await page.evaluate(() => window.emitMidi([0x90, 41, 127]));
  await field.fill('vj:one-too-many');
  await field.press('Enter');
  await page
    .getByRole('alert')
    .filter({ hasText: 'Cue vj:one-too-many was refused: a session holds at most 256 cue kinds.' })
    .waitFor();
}

async function connectMidi() {
  await page.getByText('MIDI controls', { exact: true }).click();
  await page.getByRole('button', { name: 'Connect MIDI', exact: true }).click();
  await page.getByLabel('MIDI input', { exact: true }).selectOption('fixture');
}

async function exportProfile() {
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export MIDI profile', exact: true }).click();
  const file = join(out, 'profile.json');
  await (await download).saveAs(file);
  return MidiProfileSchema.parse(JSON.parse(await readFile(file, 'utf8')));
}

async function stageSection(section: string | null) {
  await page.waitForFunction(
    (section) =>
      document
        .querySelector('.sc-live-scene[data-ready="true"] .setcast')
        ?.getAttribute('data-section') === section,
    section,
  );
}

async function stageValue(name: string) {
  return page.evaluate(
    (name) =>
      Number(
        document
          .querySelector<HTMLElement>('.sc-live-scene[data-ready="true"] .setcast')!
          .style.getPropertyValue(name),
      ),
    name,
  );
}

async function herringbone() {
  return page.evaluate(() =>
    Number(
      document.querySelector<HTMLElement>(
        '.sc-live-scene[data-ready="true"] .sc-fx-signal-herringbone',
      )?.style.opacity ?? 0,
    ),
  );
}

function fakeMidi() {
  const input = Object.assign(new EventTarget(), {
    id: 'fixture',
    name: 'Fixture pads',
    state: 'connected',
    close: async () => {},
  });
  const access = Object.assign(new EventTarget(), { inputs: new Map([['fixture', input]]) });
  Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => access });
  window.emitMidi = (bytes) => {
    const event = new Event('midimessage');
    Object.defineProperty(event, 'data', { value: new Uint8Array(bytes) });
    input.dispatchEvent(event);
  };
}

/** A silent 8 kHz mono 16-bit WAV, standing in for the separately recorded master. */
function silentWav(seconds: number) {
  const bytes = seconds * 8000 * 2;
  const wav = Buffer.alloc(44 + bytes);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + bytes, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(bytes, 40);
  return wav;
}
