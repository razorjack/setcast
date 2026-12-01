// Plugin stylesheets follow what a frame draws. Two saved scenes draw different local packages;
// after recalling one and then the other live, and in the replay of that journal, the later
// scene's stage holds the second package's stylesheet and nothing of the first. A stylesheet that
// declares a font holds the first frame until the font has loaded.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Page } from 'playwright';
import { loadLiveProject, loadProject } from '@setcast/core/node';
import { readSession } from '@setcast/core';
import { play } from '../src/index.ts';
import { preview } from '../src/preview/server.ts';
import { launchLiveBrowser, pageErrors, writeFixture } from './live-harness.ts';

const cli = fileURLToPath(new URL('../../cli/bin/setcast.js', import.meta.url));
const font = fileURLToPath(
  new URL('../../themes/fonts/Silkscreen-400-latin.woff2', import.meta.url),
);

const MARKERS = { alpha: '.alpha-mark', beta: '.sc-fx-beta-wash-square' };

const manifest = (name: string) =>
  JSON.stringify({
    name,
    type: 'module',
    exports: { './setcast': './schema.js', './setcast/browser': './browser.js' },
  });

const root = await writeFixture('plugin-styles', {
  'theme.css': '.setcast { background: #10141a; color: white; }',
  'master.wav': silence(60),
  'live.yaml': `theme: ./theme.css\nplugins: [./plugins/alpha, ./plugins/beta]\noutput: {width: 640, height: 360, fps: 30}\n`,
  'plugins/alpha/package.json': manifest('alpha'),
  'plugins/alpha/schema.js': `import { z } from 'zod';
export default { apiVersion: 1, visualizers: [{ name: 'alpha-mark', audio: false, css: './alpha.css',
  schema: z.strictObject({ name: z.literal('alpha-mark') }) }] };`,
  'plugins/alpha/browser.js': `import { createElement as h } from 'react';
const Mark = () => h('div', { className: 'alpha-mark' }, 'Alpha');
export default { visualizers: { 'alpha-mark': Mark } };`,
  'plugins/alpha/alpha.css': `@font-face { font-family: AlphaMark; src: url(./mark.woff2) format('woff2'); }
.alpha-mark { position: absolute; left: 16px; top: 16px; font: 24px AlphaMark; color: #0f0; }`,
  'plugins/alpha/mark.woff2': await readFile(font),
  'plugins/beta/package.json': manifest('beta'),
  'plugins/beta/schema.js': `import { effectSchema } from '@setcast/core';
export default { apiVersion: 1, effects: [{ name: 'beta-wash', layers: true, css: './beta.css',
  schema: effectSchema('beta-wash', 1, {}) }] };`,
  'plugins/beta/browser.js': `import { createElement as h } from 'react';
const Wash = () => h('div', { className: 'sc-fx-beta-wash-square' });
export default { effects: { 'beta-wash': { Over: Wash } } };`,
  'plugins/beta/beta.css': '.sc-fx-beta-wash-square { inset: 40px; background: #f0f; }',
  ...scene('a', 'plugins: [../plugins/alpha]\nvisualizer: { name: alpha-mark }\n'),
  ...scene('b', 'plugins: [../plugins/beta]\nvisualizer: []\neffects: [{ name: beta-wash }]\n'),
});
const browser = await launchLiveBrowser();
try {
  const journal = await recallLive();
  await checkReplay(journal);
  process.stdout.write(
    'Plugin styles: PASS (live recall and replay apply only the drawn plugin stylesheet; font holds the first frame)\n',
  );
} finally {
  await browser.close();
  await rm(root, { recursive: true, force: true });
}

/** Recalls scene a, then b, on a journal; returns the journal file and b's plugin styles. */
async function recallLive() {
  const { project } = await loadLiveProject(root);
  const server = await play(project, { projectDir: root, port: 0 });
  const page = await browser.newPage({ viewport: { width: 1280, height: 960 } });
  const errors = pageErrors(page);
  try {
    await page.goto(server.url);
    await page.getByRole('button', { name: 'Start input', exact: true }).click();
    await page.locator('[data-input-available=true]').waitFor();
    await page.getByText('Session journal', { exact: true }).click();
    await page.getByRole('button', { name: 'Start journal', exact: true }).click();
    await page.getByRole('button', { name: 'Finish journal', exact: true }).waitFor();
    await recall(page, 'Scene a');
    assertOnly(await stageStyles(page), 'alpha');
    await recall(page, 'Scene b');
    const live = await stageStyles(page);
    assertOnly(live, 'beta');
    await page.getByRole('button', { name: 'Finish journal', exact: true }).click();
    await page.locator('.sc-live-journal p').filter({ hasText: 'Saved to ' }).waitFor();
    assert.deepEqual(errors, []);
    const file = (await readdir(root)).find((name) => name.endsWith('.jsonl'))!;
    return { file: join(root, file), live };
  } finally {
    await page.close();
    await server.close();
  }
}

async function recall(page: Page, title: string) {
  await page.locator('.sc-scene-pads button').filter({ hasText: title }).click();
  await page
    .locator('.sc-scene-pads button[aria-pressed=true]')
    .filter({ hasText: title })
    .waitFor();
  await page.waitForFunction(
    (expected) =>
      document.querySelectorAll('.sc-live-scene').length === 1 &&
      document.querySelector('.sc-live-scene[data-ready="true"] .sc-set-title')?.textContent ===
        expected,
    title,
  );
}

/** The plugin `<style>` elements of the shown stage: every one before the scene's own CSS. */
function stageStyles(page: Page | ReturnType<Page['frames']>[number]) {
  return page.evaluate(() => {
    const stage = document.querySelector('.sc-live-scene[data-ready="true"] .sc-stage, .sc-stage');
    const styles = [...stage!.querySelectorAll(':scope > style')].map((style) => style.textContent);
    return styles.slice(0, -1);
  });
}

/** The replay draws the same plugin stylesheet at scene b, and scene a's frame waits for its font. */
async function checkReplay({ file, live }: { file: string; live: (string | null)[] }) {
  const { events } = readSession(await readFile(file, 'utf8'));
  assert(
    events.filter((event) => event.type === 'scene').length >= 2,
    'Recalls missing from the journal',
  );
  const audio = join(root, 'master.wav');
  execFileSync(process.execPath, [cli, 'replay', file, '--audio', audio, '--offset', '0'], {
    stdio: 'pipe',
  });
  const directory = join(
    root,
    (await readdir(root)).find((name) => name.startsWith('replay-'))!,
  );
  const { project } = await loadProject(directory, { probeDuration: async () => 60 });
  const [first, second] = project.scenes!.slice(-2);
  const server = await preview(project, { projectDir: directory, port: 0 });
  const page = await browser.newPage();
  const errors = pageErrors(page);
  try {
    await page.goto(new URL('frame.html', server.url).href);
    await page.waitForFunction(() => Boolean(window.setcastExport));
    await page.evaluate((frame) => window.setcastExport!.frame(frame), Math.ceil(first!.at * 30));
    const loaded = await page.evaluate(() =>
      [...document.fonts].some((face) => face.family === 'AlphaMark' && face.status === 'loaded'),
    );
    assert(loaded, 'The first frame of scene a did not wait for the plugin font');
    assertOnly(await stageStyles(page), 'alpha');
    await page.evaluate((frame) => window.setcastExport!.frame(frame), Math.ceil(second!.at * 30));
    assert.deepEqual(await stageStyles(page), live);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
    await server.close();
  }
}

/** One plugin stylesheet, layered, from the named package and holding nothing of the other. */
function assertOnly(styles: (string | null)[], name: keyof typeof MARKERS) {
  const other = name === 'alpha' ? 'beta' : 'alpha';
  assert.equal(styles.length, 1, `Expected only ${name}'s stylesheet, got ${styles.length}`);
  assert(styles[0]!.startsWith('@layer fallback {'), 'The plugin stylesheet is not layered');
  assert(styles[0]!.includes(MARKERS[name]), `The stage lacks ${name}'s stylesheet`);
  assert(!styles[0]!.includes(MARKERS[other]), `The stage holds ${other}'s stylesheet`);
}

function scene(name: string, yaml: string) {
  return {
    [`saved-scene-${name}/theme.css`]: '.setcast { background: #10141a; color: white; }',
    [`saved-scene-${name}/live.yaml`]: `theme: ./theme.css\ntitle: Scene ${name}\n${yaml}`,
  };
}

/** A silent 48 kHz mono 16-bit WAV of `seconds`. */
function silence(seconds: number): Buffer {
  const data = 48000 * 2 * seconds;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(48000, 24);
  header.writeUInt32LE(96000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data, 40);
  return Buffer.concat([header, Buffer.alloc(data)]);
}
