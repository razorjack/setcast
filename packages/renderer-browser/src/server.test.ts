import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  normalizeMix,
  effectRoutes,
  resolveEffectConfig,
  ConfigError,
  SetcastError,
  type ResolvedProject,
} from '@setcast/core';
import { expect, test, vi } from 'vite-plus/test';

vi.mock('./bundle.ts', () => ({
  bundlePlayer: async () => new Map([['/player.js', Buffer.from('fixture')]]),
}));
const { play, serveCapture } = await import('./server.ts');
const project: ResolvedProject = {
  title: 'Server fixture',
  audio: 'set.mp3',
  background: null,
  backgroundFit: 'auto',
  theme: 'test',
  css: '',
  width: 640,
  height: 360,
  fps: 30,
  mix: normalizeMix({}, 10),
  presentation: 'playlist',
  visualizers: [],
  effects: [],
  modulation: [],
  envelope: null,
  travel: null,
  branding: null,
  announcements: [],
  panel: null,
  tracklist: null,
  bpm: null,
  beatOffset: 0,
  clockOffset: 0,
  clockTotal: null,
};

test('player serves project, bundles and seekable assets, then releases its port', async () => {
  const root = await mkdtemp(join(tmpdir(), 'setcast-player-server-'));
  await writeFile(join(root, 'set.mp3'), '0123456789');
  const server = await play(project, { projectDir: root, port: 0 });
  try {
    expect(await (await fetch(server.url + '/project.json')).json()).toEqual(project);
    expect(await (await fetch(server.url)).text()).toContain('/player.js');
    const script = await fetch(server.url + '/player.js');
    expect(script.headers.get('content-type')).toBe('text/javascript');
    const worklet = await fetch(server.url + '/capture-worklet.js');
    expect(worklet.headers.get('content-type')).toBe('text/javascript');
    expect(await worklet.text()).toContain("registerProcessor('setcast-capture'");
    const ranged = await fetch(server.url + '/assets/set.mp3', { headers: { Range: 'bytes=2-5' } });
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(await ranged.text()).toBe('2345');
    const head = await fetch(server.url + '/assets/set.mp3', { method: 'HEAD' });
    expect(head.headers.get('content-length')).toBe('10');
    expect(await head.text()).toBe('');
    expect(
      (await fetch(server.url + '/assets/set.mp3', { headers: { Range: 'bytes=11-' } })).status,
    ).toBe(416);
    expect((await fetch(server.url + '/assets/missing')).status).toBe(404);
    expect((await fetch(server.url + '/assets/%ZZ')).status).toBe(400);
    expect((await fetch(server.url, { method: 'POST' })).status).toBe(405);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
  await expect(fetch(server.url)).rejects.toThrow();
});

test('player resolves each offered theme once, lists the project theme first and reports failures', async () => {
  const load = vi.fn(async (theme?: string, _effects?: readonly string[]) => {
    if (theme === 'broken') throw new SetcastError('Theme CSS is missing', 'Reinstall the theme.');
    if (theme === 'invalid')
      throw new ConfigError('portrait.yaml', [
        { path: 'output.fps', message: 'Use 24, 25, 30 or 60.' },
      ]);
    return { ...project, theme: theme ?? project.theme };
  });
  const choices = [
    { name: 'pirate', description: 'Paper' },
    { name: 'broken' },
    { name: 'invalid' },
    { name: 'test' },
  ];
  const server = await play(project, { projectDir: '.', port: 0, themes: { choices, load } });
  try {
    expect(await (await fetch(server.url + '/themes.json')).json()).toEqual([
      { name: 'test', project: true },
      { name: 'pirate', description: 'Paper', project: false },
      { name: 'broken', project: false },
      { name: 'invalid', project: false },
    ]);
    for (let request = 0; request < 2; request++) {
      const themed = await fetch(server.url + '/project.json?theme=pirate');
      expect(await themed.json()).toMatchObject({ theme: 'pirate' });
    }
    expect(load).toHaveBeenCalledTimes(1);
    expect(await (await fetch(server.url + '/project.json?theme=test')).json()).toEqual(project);

    const unknown = await fetch(server.url + '/project.json?theme=nope');
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual({
      message: 'Unknown theme "nope"',
      hint: 'Choose one of: test, pirate, broken, invalid.',
    });
    const broken = await fetch(server.url + '/project.json?theme=broken');
    expect(broken.status).toBe(500);
    expect(await broken.json()).toEqual({
      message: 'Theme CSS is missing',
      hint: 'Reinstall the theme.',
    });
    await fetch(server.url + '/project.json?theme=broken');
    expect(load).toHaveBeenCalledTimes(3);

    for (let request = 0; request < 2; request++)
      await fetch(server.url + '/project.json?theme=pirate&effects=vhs,grain');
    await fetch(server.url + '/project.json?effects=');
    expect(load).toHaveBeenCalledTimes(5);
    expect(load).toHaveBeenNthCalledWith(4, 'pirate', ['grain', 'vhs']);
    expect(load).toHaveBeenNthCalledWith(5, undefined, []);
    const invalid = await fetch(server.url + '/project.json?theme=invalid');
    expect((await invalid.json()).message).toBe(
      'portrait.yaml has 1 problem: output.fps: Use 24, 25, 30 or 60.',
    );
  } finally {
    await server.close();
  }
});

test('preview effect selections are validated, cached per revision and must match it', async () => {
  const { preview } = await import('./preview/server.ts');
  let files = project;
  let grain = resolveEffectConfig({ name: 'grain' });
  const loadWithEffects = vi.fn(async (names: readonly string[]) => {
    const effects = names.map((name) => (name === 'grain' ? grain : resolveEffectConfig({ name })));
    return { ...files, effects, modulation: [...effectRoutes(effects), ...files.modulation] };
  });
  const server = await preview(project, { projectDir: '.', port: 0, loadWithEffects });
  const effects = async (query: string) => {
    const response = await fetch(`${server.url}/project.json?effects=${query}`);
    return { status: response.status, body: await response.json() };
  };
  try {
    expect((await effects('grain,vhs')).body.effects).toHaveLength(2);
    await effects('vhs,grain,vhs');
    expect(loadWithEffects).toHaveBeenCalledTimes(1);
    expect(loadWithEffects).toHaveBeenCalledWith(['grain', 'vhs']);
    expect(await effects('blur')).toEqual({
      status: 400,
      body: {
        message:
          'Unknown effect "blur" in the address. Available effects: grain, grade, crt, haze, glitch, vhs, signal.',
      },
    });
    grain = { ...grain, amount: 0.9 };
    expect((await effects('grain')).body.message).toBe(
      'The project changed while these effects loaded.',
    );
    files = { ...project, title: 'Unpublished edit' };
    expect((await effects('crt')).body.message).toBe(
      'The project changed while these effects loaded.',
    );
    server.update(files);
    expect((await effects('crt')).body.title).toBe('Unpublished edit');
  } finally {
    await server.close();
  }
});

test('invalid ports fail before bundling or opening files', async () => {
  await expect(play(project, { projectDir: '/missing', port: -1 })).rejects.toMatchObject({
    message: 'Invalid player port: -1',
    hint: expect.stringContaining('1 to 65535'),
  });
});

test('scene writes require an exact origin and header, validate paths, and leave source config intact', async () => {
  const root = await mkdtemp(join(tmpdir(), 'setcast-player-save-'));
  const yaml = 'audio: set.mp3\ntheme: ./test.css\n';
  await writeFile(join(root, 'setcast.yaml'), yaml);
  await writeFile(join(root, 'set.mp3'), 'audio');
  const server = await play(project, { projectDir: root, port: 0 });
  const body = JSON.stringify({ theme: 'test', art: 'none' });
  const headers = { Origin: server.url, 'X-Setcast-Player': '1' };
  try {
    const invalidHeaders: Record<string, string>[] = [
      {},
      { Origin: 'http://evil.example', 'X-Setcast-Player': '1' },
      { Origin: server.url },
    ];
    for (const invalid of invalidHeaders)
      expect(
        (await fetch(server.url + '/save', { method: 'POST', headers: invalid, body })).status,
      ).toBe(403);
    const saved = await fetch(server.url + '/save', { method: 'POST', headers, body });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      directory: expect.stringMatching(/^saved-scene-/),
      config: 'setcast.yaml',
    });
    const escaped = await fetch(server.url + '/save', {
      method: 'POST',
      headers,
      body: JSON.stringify({ theme: 'test', art: 'file', artwork: '../outside.png' }),
    });
    expect(escaped.status).toBe(400);
    const invalidType = await fetch(server.url + '/art?name=code.html', {
      method: 'POST',
      headers,
      body: 'html',
    });
    expect(invalidType.status).toBe(400);
    expect(await (await fetch(server.url + '/assets/setcast.yaml')).text()).toBe(yaml);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('export asset servers reject all player writes', async () => {
  const server = await serveCapture(project, { projectDir: '.', files: new Map() });
  try {
    const response = await fetch(server.url + '/journal/start', {
      method: 'POST',
      headers: { Origin: server.url, 'X-Setcast-Player': '1' },
      body: '{}',
    });
    expect(response.status).toBe(405);
  } finally {
    await server.close();
  }
});

test('preview revisions publish valid projects and retain them after an invalid edit', async () => {
  const { preview } = await import('./preview/server.ts');
  const server = await preview(project, { projectDir: '.', port: 0 });
  const revision = async (known = -1) =>
    (await fetch(`${server.url}/preview.json?revision=${known}`)).json();
  try {
    expect(await revision()).toEqual({ revision: 0, project, error: null, selectsEffects: false });
    expect(await revision(0)).toEqual({ revision: 0, error: null, selectsEffects: false });
    server.report('Invalid annotation');
    expect(await revision(0)).toEqual({
      revision: 0,
      error: 'Invalid annotation',
      selectsEffects: false,
    });
    expect(await (await fetch(`${server.url}/project.json`)).json()).toEqual(project);
    const next = { ...project, title: 'Updated' };
    server.update(next);
    expect(await revision(0)).toEqual({
      revision: 1,
      project: next,
      error: null,
      selectsEffects: false,
    });
    expect(await (await fetch(`${server.url}/project.json`)).json()).toEqual(next);
    const frame = await fetch(`${server.url}/frame.html`);
    expect(frame.headers.get('content-type')).toBe('text/html');
    expect(await frame.text()).toContain('/frame/player.js');
    expect((await fetch(`${server.url}/save`, { method: 'POST' })).status).toBe(405);
  } finally {
    await server.close();
  }
});
