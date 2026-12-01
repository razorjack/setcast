import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, extname, join } from 'node:path';
import {
  loadProject,
  loadLiveProject,
  probeAudio,
  readConfig,
  saveScene,
} from '@setcast/core/node';
import { themes } from '@setcast/themes';
import { render, still, withRenderSession } from '@setcast/renderer-browser/export';
import { play } from '@setcast/renderer-browser';
import { preview } from '@setcast/renderer-browser/preview';

const [source, cli, compatibility, localPair, lowerThird] = process.argv.slice(2);
const browserRequire = createRequire(import.meta.resolve('@setcast/renderer-browser/package.json'));
const { chromium } = browserRequire('playwright');
const original = await loadProject(source, {
  themes,
  probeDuration: (audio, root) => probeAudio({ audio }, root),
});
const projectDir = join(dirname(source), 'plugin-project');
await mkdir(projectDir);
const audio = `master${extname(original.project.audio)}`;
await copyFile(join(source, original.project.audio), join(projectDir, audio));
await writeFile(join(projectDir, 'theme.css'), '.setcast { background: #111; color: white; }');
const square = (color) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path fill="${color}" d="M0 0h32v32H0z"/></svg>`;
await writeFile(join(projectDir, 'marker.svg'), square('#00f'));
await writeFile(join(projectDir, 'flare.svg'), square('#f0f'));
const appearance =
  'theme: ./theme.css\nplugins: [setcast-viz-fixture, setcast-fx-fixture]\nvisualizer: { name: fixture-marker, label: Installed, image: marker.svg }\neffects: { name: fixture-wash, image: flare.svg }\n';
const config = `${appearance}audio: ${audio}\nplays: [{at: 0, title: Plugin test}]\npanel: false\noutput: { width: 320, height: 180, fps: 30, chunkSeconds: 1 }\n`;
await writeFile(join(projectDir, 'setcast.yaml'), config);
await writeFile(
  join(projectDir, 'live.yaml'),
  `${appearance}output: { width: 320, height: 180, fps: 30 }\n`,
);
const command = (...args) => execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
assert.equal(JSON.parse(command('validate', projectDir, '--json')).valid, true);
assert.equal(JSON.parse(command('validate', projectDir, '--live', '--json')).valid, true);
assert(command('schema', 'visualizer', '--project', projectDir).includes('fixture-marker'));
for (const kind of ['project', 'live', 'effect'])
  assert(command('schema', kind, '--project', projectDir).includes('fixture-wash'));
assert(!command('schema', 'effect').includes('fixture-wash'));
const load = () =>
  loadProject(projectDir, { themes, probeDuration: (audio, root) => probeAudio({ audio }, root) });
const { project } = await load();
const settings = { projectDir, range: [0, 0.2], concurrency: 1 };
const cached = join(projectDir, 'cache');
const output = join(projectDir, 'browser.mp4');
await render(project, { ...settings, out: output, cache: { directory: cached } });
assertMarker(output);
assertEffect(output);
let repeatedFrames = 0;
const repeated = join(projectDir, 'repeated.mp4');
await render(project, {
  ...settings,
  out: repeated,
  cache: { directory: cached },
  onProgress: (event) => {
    if (event.stage === 'frames')
      repeatedFrames += (event.renderedFrames ?? 0) - (event.reusedFrames ?? 0);
  },
});
assert.equal(repeatedFrames, 0, 'Unchanged plugin export did not reuse capture');
assert.equal(decodedHash(output), decodedHash(repeated));
await render(project, { ...settings, out: join(projectDir, 'resumed.mp4'), resume: true });
assertMarker(join(projectDir, 'resumed.mp4'));
assertEffect(join(projectDir, 'resumed.mp4'));
const parallel = join(projectDir, 'parallel.mp4');
await render(project, { ...settings, concurrency: 2, out: parallel });
assert.equal(decodedHash(output), decodedHash(parallel));
const portrait = join(projectDir, 'portrait.png');
await still({ ...project, width: 180, height: 320 }, { projectDir, at: 0, out: portrait });
assertMarker(portrait, 180);
const effectOnly = {
  ...project,
  plugins: project.plugins.filter((plugin) => plugin.kind === 'effect'),
  visualizers: [],
};
await withRenderSession(async () => {
  await still(
    { ...project, plugins: undefined, visualizers: [], effects: [], modulation: [] },
    { projectDir, at: 0, out: join(projectDir, 'plain.png') },
  );
  await still(effectOnly, { projectDir, at: 0, out: join(projectDir, 'effect.png') });
  await still(project, { projectDir, at: 0, out: join(projectDir, 'plugin.png') });
});
assertMarker(join(projectDir, 'plugin.png'));
assertEffect(join(projectDir, 'plugin.png'));
assertEffect(join(projectDir, 'effect.png'));
assert(!hasEffect(join(projectDir, 'plain.png')), 'Effect drawn without its package');
await writeFile(
  join(projectDir, 'setcast.yaml'),
  `${config}modulation: [{ source: rms, target: fx-fixture-wash-level, range: [0, 0] }]\n`,
);
const rerouted = join(projectDir, 'rerouted.png');
await still((await load()).project, { projectDir, at: 0, out: rerouted });
assertEffect(rerouted, 'rerouted');
await writeFile(join(projectDir, 'setcast.yaml'), config);

const browser = await chromium.launch({
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
try {
  await checkPreview(browser, project);
  const live = await loadLiveProject(projectDir, { themes });
  await checkPlayer(browser, live.project);
  await checkPlayer(browser, project);
  const saved = await saveScene(projectDir, live.project, {
    theme: live.project.theme,
    art: 'project',
  });
  const restored = await loadLiveProject(join(projectDir, saved.directory));
  assert.deepEqual(
    restored.project.plugins.map((plugin) => plugin.package),
    ['setcast-viz-fixture', 'setcast-fx-fixture'],
  );
  for (const media of [restored.project.visualizers[0].image, restored.project.effects[0].image])
    assert((await readFile(join(projectDir, saved.directory, media))).length > 0);
  await writeFile(
    join(projectDir, 'setcast.yaml'),
    `${config}scenes: [{at: 0, preset: ${saved.directory}}]\n`,
  );
  const sceneExport = (await load()).project;
  await render(sceneExport, {
    ...settings,
    out: join(projectDir, 'scene.mp4'),
    cache: { directory: cached },
  });
  assertMarker(join(projectDir, 'scene.mp4'));
  assertEffect(join(projectDir, 'scene.mp4'));
  await checkLeak();
  await checkLocalPackage();
  await checkLowerThird();
  await checkThemePackages();
} finally {
  await browser.close();
}
if (compatibility === 'true') {
  const remotion = await import('@setcast/renderer-remotion');
  const out = join(projectDir, 'remotion.mp4');
  await remotion.render(project, { ...settings, out, gl: 'swangle' });
  assertMarker(out);
  assertEffect(out);
  console.log('  installed plugin: optional Remotion export pixels pass');
}
console.log(
  '  installed plugins: visualizer and effect schema, validation, browser export, default and project routes, cache/resume, mixed session bundles, preview, recorded/live player and effect toggles, saved scenes, example leak, local package without node_modules, lower third overlay over white and grey art, derived package themes, theme-only package, package importer pass',
);

function firstFrame(file) {
  return execFileSync('ffmpeg', [
    '-v',
    'error',
    '-i',
    file,
    '-frames:v',
    '1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    '-',
  ]);
}

/** The fixture effect's layer square, its asset and the square its filter floods. */
function effectPixels(file) {
  const pixels = firstFrame(file);
  const at = (x) => [...pixels.subarray((32 * 320 + x) * 3, (32 * 320 + x) * 3 + 3)];
  return { layer: at(216), asset: at(256), flood: at(296) };
}

function near([red, green, blue], [r, g, b]) {
  return Math.abs(red - r) < 30 && Math.abs(green - g) < 30 && Math.abs(blue - b) < 30;
}

function hasEffect(file) {
  return near(effectPixels(file).flood, [0, 255, 255]);
}

function assertEffect(file, state = 'default') {
  const { layer, asset, flood } = effectPixels(file);
  const ink = state === 'default' ? [255, 0, 0] : [255, 255, 0];
  assert(near(layer, ink), `Effect layer is not ${state} in ${file}: ${layer.join(',')}`);
  assert(near(asset, [255, 0, 255]), `Effect asset absent in ${file}: ${asset.join(',')}`);
  assert(near(flood, [0, 255, 255]), `Effect filter absent in ${file}: ${flood.join(',')}`);
}

function assertMarker(file, width = 320) {
  const pixels = execFileSync('ffmpeg', [
    '-v',
    'error',
    '-i',
    file,
    '-frames:v',
    '1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    '-',
  ]);
  const green = (25 * width + 25) * 3;
  const blue = (25 * width + 75) * 3;
  assert(
    pixels[green] < 30 && pixels[green + 1] > 220 && pixels[green + 2] < 30,
    `Plugin marker absent: ${file}`,
  );
  assert(
    pixels[blue] < 30 && pixels[blue + 1] < 30 && pixels[blue + 2] > 220,
    `Plugin asset absent: ${file}`,
  );
}

function decodedHash(file) {
  return execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-map', '0:v', '-f', 'hash', '-hash', 'sha256', '-'],
    { encoding: 'utf8' },
  );
}

async function checkPreview(browser, project) {
  const server = await preview(project, { projectDir, port: 0 });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  try {
    await page.goto(new URL('frame.html', server.url).href);
    await page.waitForFunction(() => Boolean(window.setcastExport));
    await page.evaluate(() => window.setcastExport.frame(5));
    assert.equal(await page.locator('[data-plugin-fixture]').getAttribute('data-frame'), '5');
    assert.equal(
      await page.locator('[data-effect-fixture]').getAttribute('data-effect-fixture'),
      'default',
    );
    await page.evaluate(() => window.setcastExport.frame(0));
    assert.equal(await page.locator('[data-plugin-fixture]').getAttribute('data-frame'), '0');
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
    await server.close();
  }
}

async function checkPlayer(browser, project) {
  const catalog = {
    choices: [],
    load: async (_theme, effects) =>
      (
        await loadProject(projectDir, {
          themes,
          effects,
          probeDuration: (audio, root) => probeAudio({ audio }, root),
        })
      ).project,
  };
  const themesOption = project.mix ? { themes: catalog } : {};
  const server = await play(project, { projectDir, port: 0, ...themesOption });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  try {
    await page.goto(server.url);
    await page.locator('[data-plugin-fixture="Installed"]').waitFor();
    if (!project.mix) {
      await page.getByRole('button', { name: 'Start input', exact: true }).click();
      await page.locator('main[data-capture=running][data-input-available=true]').waitFor();
      await page.waitForFunction(
        () =>
          Number(document.querySelector('[data-plugin-fixture]')?.getAttribute('data-frame')) > 5,
      );
      await page.getByRole('button', { name: 'Stop input', exact: true }).click();
    }
    assert.equal(
      await page
        .locator('[data-plugin-fixture] img')
        .evaluate((image) => image.complete && image.naturalWidth > 0),
      true,
    );
    await page.locator('[data-effect-fixture="default"] img').waitFor();
    if (project.mix) await checkEffectToggle(page, server.url);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
    await server.close();
  }
}

/** The player lists the package effect, switches it off and back on, and keeps it in the URL. */
async function checkEffectToggle(page, url) {
  await page.getByRole('button', { name: /^Switch effects on and off/ }).click();
  const item = page.getByRole('menuitemcheckbox', { name: 'fixture-wash' });
  await item.click();
  await page.locator('[data-effect-fixture]').waitFor({ state: 'detached' });
  assert.equal(new URL(page.url()).searchParams.get('effects'), '');
  await page.goto(new URL('?effects=fixture-wash', url).href);
  await page.locator('[data-effect-fixture="default"]').waitFor({ state: 'attached' });
}

/** The tutorial's leak loads, validates and warms a still; a project without it rejects its name. */
async function checkLeak() {
  const leakDir = join(dirname(source), 'leak-project');
  await mkdir(leakDir);
  await copyFile(join(projectDir, audio), join(leakDir, audio));
  await writeFile(join(leakDir, 'theme.css'), '.setcast { background: #777; color: white; }');
  const base = `theme: ./theme.css\naudio: ${audio}\nplays: [{at: 0, title: Leak}]\npanel: false\noutput: { width: 320, height: 180, fps: 30 }\n`;
  await writeFile(
    join(leakDir, 'setcast.yaml'),
    `${base}plugins: [setcast-fx-leak]\neffects: { name: leak, amount: 1 }\n`,
  );
  assert.equal(JSON.parse(command('validate', leakDir, '--json')).valid, true);
  const loadLeak = () =>
    loadProject(leakDir, {
      themes,
      probeDuration: (file, root) => probeAudio({ audio: file }, root),
    });
  const leak = (await loadLeak()).project;
  await still(leak, { projectDir: leakDir, at: 0, out: join(leakDir, 'leak.png') });
  await still(
    { ...leak, plugins: undefined, effects: [], modulation: [] },
    { projectDir: leakDir, at: 0, out: join(leakDir, 'plain.png') },
  );
  const [warm, plain] = [
    meanColor(join(leakDir, 'leak.png')),
    meanColor(join(leakDir, 'plain.png')),
  ];
  assert(
    warm[0] > plain[0] + 5 && warm[2] < plain[2],
    `Leak did not warm the still: ${warm.join(',')} vs ${plain.join(',')}`,
  );

  await writeFile(join(leakDir, 'setcast.yaml'), base);
  const server = await play((await loadLeak()).project, { projectDir: leakDir, port: 0 });
  try {
    const response = await fetch(new URL('project.json?effects=leak', server.url));
    assert.equal(response.status, 400);
    assert((await response.json()).message.includes('Unknown effect "leak"'));
  } finally {
    await server.close();
  }
}

/**
 * A project directory outside the installation, with no node_modules, lists a local package that
 * provides a visualizer and an effect with one stylesheet. The installed CLI validates it and
 * renders it; the package's CSS places both squares, and the project's theme recolors one.
 */
async function checkLocalPackage() {
  const directory = await mkdtemp(join(tmpdir(), 'setcast-local-package-'));
  try {
    await cp(localPair, join(directory, 'plugins/local-pair'), { recursive: true });
    await copyFile(join(projectDir, audio), join(directory, audio));
    await writeFile(
      join(directory, 'theme.css'),
      '.setcast { background: #111; } .sc-fx-pair-wash-cell { background: #0000ff; }',
    );
    await writeFile(
      join(directory, 'setcast.yaml'),
      `theme: ./theme.css\naudio: ${audio}\nplays: [{at: 0, title: Local}]\npanel: false\nplugins: [./plugins/local-pair]\nvisualizer: { name: pair-marker }\neffects: [{ name: pair-wash }]\noutput: { width: 320, height: 180, fps: 30 }\n`,
    );
    assert.equal(JSON.parse(command('validate', directory, '--json')).valid, true);
    const renderers = compatibility === 'true' ? ['browser', 'remotion'] : ['browser'];
    for (const renderer of renderers) {
      const still = join(directory, `${renderer}.png`);
      command('still', directory, '--at', '0', '--renderer', renderer, '--out', still);
      assertLocalPair(still, renderer);
      const video = join(directory, `${renderer}.mp4`);
      command('render', directory, '--range', '0:00-0:01', '--renderer', renderer, '--out', video);
      assertLocalPair(video, renderer);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function assertLocalPair(file, renderer) {
  const pixels = firstFrame(file);
  const at = (x) => [...pixels.subarray((25 * 320 + x) * 3, (25 * 320 + x) * 3 + 3)];
  const [marker, wash] = [at(25), at(75)];
  assert(
    near(marker, [0, 255, 0]),
    `${renderer}: plugin CSS did not place the marker: ${marker.join(',')}`,
  );
  assert(
    near(wash, [0, 0, 255]),
    `${renderer}: the theme rule did not override plugin CSS: ${wash.join(',')}`,
  );
}

/**
 * The lower third example from a project without node_modules: the installed CLI validates it,
 * and in each exporter its credit plate shows over grey art and, measured through
 * data-sc-measure, darkens over white art beyond its base opacity. The project's CSS widens the
 * plate's padding so one pixel of plate without text sits at a known place.
 */
async function checkLowerThird() {
  const directory = await mkdtemp(join(tmpdir(), 'setcast-lower-third-'));
  try {
    await cp(lowerThird, join(directory, 'plugins/lower-third'), { recursive: true });
    await copyFile(join(projectDir, audio), join(directory, audio));
    await writeFile(join(directory, 'white.svg'), square('#fff'));
    await writeFile(join(directory, 'grey.svg'), square('#555'));
    await writeFile(
      join(directory, 'theme.css'),
      '.setcast { background: #777; } .lower-third .lower-third-credit { left: 40px; bottom: 40px; padding: 24px; }',
    );
    const config = (art) =>
      `theme: ./theme.css\naudio: ${audio}\nbackground: ${art}.svg\nbackgroundFit: cover\npanel: false\nplays: [{at: 0, title: Overlay, label: Smoke Records, extensions: {lower-third:catalog: SMK001}}]\nannotations: [{kind: drop, at: 1}]\nplugins: [./plugins/lower-third]\nvisualizer: [{ name: lower-third }]\noutput: { width: 320, height: 180, fps: 30 }\n`;
    const renderers = compatibility === 'true' ? ['browser', 'remotion'] : ['browser'];
    for (const art of ['grey', 'white']) {
      await writeFile(join(directory, 'setcast.yaml'), config(art));
      assert.equal(JSON.parse(command('validate', directory, '--json')).valid, true);
      for (const renderer of renderers) {
        const out = join(directory, `${art}-${renderer}.png`);
        command('still', directory, '--at', '0.8', '--renderer', renderer, '--out', out);
        assertPlate(out, art, `${renderer} over ${art} art`);
      }
    }
    const video = join(directory, 'lower-third.mp4');
    command('render', directory, '--range', '0.7-0.9', '--out', video);
    assertPlate(video, 'white', 'rendered video over white art');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/**
 * The art beside the plate shows as expected, the plate is clearly darker than it, and over white
 * art the plate is darker than its base opacity of 0.5 allows (about 131).
 */
function assertPlate(file, art, label) {
  const pixels = firstFrame(file);
  const mean = (x, y) => {
    const offset = (y * 320 + x) * 3;
    const [red, green, blue] = pixels.subarray(offset, offset + 3);
    return (red + green + blue) / 3;
  };
  const [plate, beside] = [mean(46, 180 - 44), mean(160, 70)];
  const level = { white: 255, grey: 85 }[art];
  assert(Math.abs(beside - level) < 20, `${label}: the art shows ${beside}, not ${level}`);
  assert(plate < beside - 30, `${label}: no credit plate (plate ${plate}, art ${beside})`);
  if (art === 'white')
    assert(plate < 70, `${label}: the plate over white art was not darkened: ${plate}`);
}

function meanColor(file) {
  const pixels = firstFrame(file);
  const sums = [0, 0, 0];
  for (let index = 0; index < pixels.length; index++) sums[index % 3] += pixels[index];
  return sums.map((sum) => sum / (pixels.length / 3));
}

/**
 * A project without node_modules lists a theme-only package whose theme (slate) extends a theme of
 * a package listed after it (foundry, which extends sterile-tech and draws its own visualizer),
 * and an importer package. The installed CLI validates, renders and lists both themes, a scene
 * saved under slate loads and renders without the theme-only package, and import uses the
 * package importer.
 */
async function checkThemePackages() {
  const fixtures = dirname(localPair);
  const directory = await mkdtemp(join(tmpdir(), 'setcast-theme-packages-'));
  try {
    for (const name of ['local-theme', 'local-theme-only', 'local-importer'])
      await cp(join(fixtures, name), join(directory, 'plugins', name), { recursive: true });
    await copyFile(join(projectDir, audio), join(directory, audio));
    await writeFile(
      join(directory, 'setcast.yaml'),
      `theme: foundry\naudio: ${audio}\nplays: [{at: 0, title: Foundry}]\nplugins: [./plugins/local-theme-only, ./plugins/local-theme, ./plugins/local-importer]\noutput: { width: 320, height: 180, fps: 30 }\n`,
    );
    assert.equal(JSON.parse(command('validate', directory, '--json')).valid, true);
    const renderers = compatibility === 'true' ? ['browser', 'remotion'] : ['browser'];
    for (const renderer of renderers) {
      const file = join(directory, `foundry-${renderer}.png`);
      command('still', directory, '--at', '0', '--renderer', renderer, '--out', file);
      assertEmbers(file, [255, 138, 30], `foundry (${renderer})`);
    }
    const slate = join(directory, 'slate.png');
    command('still', directory, '--at', '0', '--theme', 'slate', '--out', slate);
    assertEmbers(slate, [127, 178, 255], 'slate');
    command('still', directory, '--at', '0', '--theme', 'all', '--out', join(directory, 'all.png'));
    for (const theme of ['sterile-tech', 'foundry', 'slate'])
      assert(existsSync(join(directory, `all-${theme}.png`)), `still --theme all skipped ${theme}`);
    await checkPlayerThemes(directory);
    await checkSavedDerivedScene(directory);
    await checkPackageImporter(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** The hot rule foundry-embers draws along the top edge, in the theme's accent. */
function assertEmbers(file, color, label) {
  const pixels = firstFrame(file);
  const rule = [...pixels.subarray((1 * 320 + 160) * 3, (1 * 320 + 160) * 3 + 3)];
  assert(
    near(rule, color),
    `${label}: the embers rule is not ${color.join(',')}: ${rule.join(',')}`,
  );
}

/** The installed `setcast play` lists both package themes and serves the project with each. */
async function checkPlayerThemes(directory) {
  const port = await freePort();
  const player = spawn(process.execPath, [cli, 'play', directory, '--port', String(port)], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    const url = await new Promise((resolve, reject) => {
      let output = '';
      const read = (chunk) => {
        output += chunk;
        const match = /Open (http:\/\/\S+)/.exec(output);
        if (match) resolve(match[1]);
      };
      player.stdout.on('data', read);
      player.stderr.on('data', read);
      player.once('exit', (code) =>
        reject(new Error(`setcast play exited with ${code}:\n${output}`)),
      );
    });
    const listings = await (await fetch(new URL('themes.json', url))).json();
    for (const name of ['sterile-tech', 'foundry', 'slate'])
      assert(
        listings.some((listing) => listing.name === name),
        `The player does not list ${name}`,
      );
    assert.equal(listings.find((listing) => listing.project).name, 'foundry');
    const response = await fetch(new URL('project.json?theme=slate', url));
    assert.equal(response.status, 200);
    const project = await response.json();
    assert.equal(project.theme, 'slate');
    assert(project.css.includes('.theme-slate') && !/\.theme-foundry(?![\w-])/.test(project.css));
  } finally {
    player.kill('SIGINT');
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/**
 * Save scene stores slate's composed CSS as ./slate.css and lists only the package that draws a
 * visualizer; the saved scene loads and renders with the theme-only package moved away.
 */
async function checkSavedDerivedScene(directory) {
  const options = { themes, probeDuration: (file, root) => probeAudio({ audio: file }, root) };
  const { project } = await loadProject(directory, { ...options, theme: 'slate' });
  const saved = await saveScene(directory, project, { theme: 'slate', art: 'project' });
  const savedDir = join(directory, saved.directory);
  const config = await readConfig(savedDir);
  assert.equal(config.theme, './slate.css');
  assert.deepEqual(config.plugins, ['../plugins/local-theme']);
  await rename(join(directory, 'plugins/local-theme-only'), join(directory, 'set-aside'));
  try {
    const restored = (await loadProject(savedDir, options)).project;
    assert.equal(restored.theme, 'slate');
    assert(
      !/\.theme-(foundry|sterile-tech)(?![\w-])/.test(restored.css),
      'Saved CSS keeps a parent class',
    );
    const file = join(directory, 'saved-slate.png');
    command('still', savedDir, '--at', '0', '--out', file);
    assertEmbers(file, [127, 178, 255], 'saved slate scene');
  } finally {
    await rename(join(directory, 'set-aside'), join(directory, 'plugins/local-theme-only'));
  }
}

/** `setcast import` recognizes the fixture history with the package importer, then writes it. */
async function checkPackageImporter(directory) {
  const history = join(directory, 'history.tsv');
  await writeFile(history, '#setcast-history\n0\tNoisia\tStigma\n0.5\t\tUntitled\n');
  const draft = execFileSync(process.execPath, [cli, 'import', history, directory], {
    encoding: 'utf8',
  });
  assert(draft.includes('title: Stigma') && draft.includes('title: Untitled'), draft);
  command('import', history, directory, '--write');
  const config = await readConfig(directory);
  assert.deepEqual(
    config.plays.map((play) => [play.title, play.artist]),
    [
      ['Stigma', 'Noisia'],
      ['Untitled', undefined],
    ],
  );
}
