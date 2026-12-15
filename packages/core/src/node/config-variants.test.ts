import { chmod, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import { linkFile } from '../../../../scripts/test-links.ts';
import { ConfigError } from '../errors.ts';
import { loadImporters } from './importers.ts';
import { loadProject } from './project.ts';
import { requireConfigName } from '../config-file.ts';
import { saveScene } from './save-scene.ts';
import { validateProject } from './validate.ts';

let root: string;
const probeDuration = async () => 60;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'setcast-variants-'));
  await write('mix.wav', 'RIFF');
  await write('own.css', '.theme-own { color: red; }');
  await write('setcast.yaml', project('output: {width: 1920, height: 1080}'));
  await write('portrait.yaml', project('output: {width: 1080, height: 1920}'));
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function write(file: string, text: string) {
  await mkdir(join(root, file, '..'), { recursive: true });
  await writeFile(join(root, file), text);
}

const project = (extra: string) =>
  `audio: mix.wav\ntheme: ./own.css\nplays: [{at: 0, title: Track}]\n${extra}\n`;

test('a configuration name is a YAML file in the project directory; each other value says what to pass', () => {
  expect(requireConfigName('portrait.yml', '--config')).toBe('portrait.yml');
  const cases = [
    ['', '--config is empty.', 'e.g. --config portrait.yaml'],
    [
      '/sets/portrait.yaml',
      '--config "/sets/portrait.yaml" is an absolute or drive-qualified path',
      'Pass --config portrait.yaml with the file in the project directory',
    ],
    [
      'variants/portrait.yaml',
      '--config "variants/portrait.yaml" has a directory part',
      'pass --config portrait.yaml, or select the directory that holds it as the project',
    ],
    ['portrait.json', '--config "portrait.json" is not a YAML file name.', 'Name a .yaml or .yml'],
    ['C:portrait.yaml', 'is an absolute or drive-qualified path', 'Pass --config portrait.yaml'],
    ['live.yaml', '--config live.yaml names the live configuration', 'setcast validate --live'],
  ];
  for (const [name, message, hint] of cases) {
    expect(() => requireConfigName(name!, '--config')).toThrow(
      expect.objectContaining({
        message: expect.stringContaining(message!),
        hint: expect.stringContaining(hint!),
      }),
    );
  }
});

test('configFile loads the variant and names it in issues and hints', async () => {
  const dependencies = new Set<string>();
  const { project: portrait, configFile } = await loadProject(root, {
    probeDuration,
    configFile: 'portrait.yaml',
    dependencies,
  });
  expect(configFile).toBe('portrait.yaml');
  expect(dependencies).toContain(join(root, 'portrait.yaml'));
  expect(dependencies).not.toContain(join(root, 'setcast.yaml'));
  expect([portrait.width, portrait.height]).toEqual([1080, 1920]);

  await write('broken.yaml', project('visualizer: {name: nothing}'));
  const unknown = await loadProject(root, { probeDuration, configFile: 'broken.yaml' }).catch(
    (thrown: unknown) => thrown,
  );
  expect(unknown).toBeInstanceOf(ConfigError);
  expect(unknown).toMatchObject({ file: 'broken.yaml', issues: [{ path: 'visualizer.name' }] });

  await write('silent.yaml', 'audio: missing.wav\ntheme: ./own.css\n');
  await expect(loadProject(root, { probeDuration, configFile: 'silent.yaml' })).rejects.toThrow(
    expect.objectContaining({ hint: expect.stringContaining('Paths in silent.yaml are relative') }),
  );
  await expect(loadProject(root, { probeDuration, configFile: 'typo.yaml' })).rejects.toThrow(
    expect.objectContaining({
      message: `No typo.yaml found in ${root}`,
      hint: expect.stringContaining('Check the name, or create typo.yaml there'),
    }),
  );
  await write('themed.yaml', 'audio: mix.wav\ntheme: neon\n');
  await expect(loadProject(root, { probeDuration, configFile: 'themed.yaml' })).rejects.toThrow(
    'Unknown theme "neon" in themed.yaml',
  );
  await expect(
    loadProject(root, { probeDuration, configFile: 'themed.yaml', theme: 'neon' }),
  ).rejects.toThrow('Unknown theme "neon" in the theme option');
  await mkdir(join(root, 'folder.yaml'));
  await expect(loadProject(root, { probeDuration, configFile: 'folder.yaml' })).rejects.toThrow(
    expect.objectContaining({
      message: `folder.yaml in ${root} is a directory, not a configuration file.`,
      hint: expect.stringContaining('rename the folder.yaml directory'),
    }),
  );
  await expect(loadImporters(root, { configFile: 'folder.yaml' })).rejects.toThrow(
    'is a directory, not a configuration file',
  );
});

test('a variant must resolve inside the project', async (context) => {
  const outside = await mkdtemp(join(tmpdir(), 'setcast-outside-'));
  try {
    await writeFile(join(outside, 'elsewhere.yaml'), project(''));
    await linkFile(join(outside, 'elsewhere.yaml'), join(root, 'linked.yaml'), context);
    await expect(loadProject(root, { probeDuration, configFile: 'linked.yaml' })).rejects.toThrow(
      expect.objectContaining({
        message: `linked.yaml in ${root} links to a file outside the project directory.`,
        hint: expect.stringContaining('Move the configuration into the project directory'),
      }),
    );
    await linkFile(join(root, 'portrait.yaml'), join(root, 'alias.yaml'), context);
    const aliased = await loadProject(root, { probeDuration, configFile: 'alias.yaml' });
    expect(aliased.project.height).toBe(1920);
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});

test.skipIf(process.platform === 'win32')(
  'an unreadable variant reports permission denied',
  async () => {
    await write('private.yaml', project(''));
    try {
      await chmod(join(root, 'private.yaml'), 0o000);
      await expect(
        loadProject(root, { probeDuration, configFile: 'private.yaml' }),
      ).rejects.toThrow(
        expect.objectContaining({
          message: `Cannot read private.yaml in ${root}: permission denied.`,
          cause: expect.objectContaining({ code: 'EACCES' }),
        }),
      );
    } finally {
      await chmod(join(root, 'private.yaml'), 0o644);
    }
  },
);

test('config takes an object in authoring form; paths resolve from the project directory', async () => {
  const config = { audio: 'mix.wav', theme: './own.css', plays: [{ at: 0, title: 'Track' }] };
  const loaded = await loadProject(root, { probeDuration, config });
  expect(loaded.configFile).toBeNull();
  expect(loaded.project.css).toContain('.theme-own { color: red; }');

  const invalid = await loadProject(root, {
    probeDuration,
    config: { ...config, output: { fps: 17 } },
  }).catch((thrown: unknown) => thrown);
  expect(invalid).toMatchObject({ file: 'config', issues: [{ path: 'output.fps' }] });

  await expect(
    loadProject(root, { probeDuration, config: { ...config, visualizer: { name: 'nothing' } } }),
  ).rejects.toMatchObject({ file: 'config', issues: [{ path: 'visualizer.name' }] });
  await expect(
    loadProject(root, { probeDuration, config: { ...config, audio: 'missing.wav' } }),
  ).rejects.toThrow(expect.objectContaining({ hint: expect.stringContaining('Paths in config') }));
  await expect(
    loadProject(root, { probeDuration, config, configFile: 'portrait.yaml' }),
  ).rejects.toThrow(
    expect.objectContaining({
      name: 'TypeError',
      message: expect.stringContaining('both configFile and config'),
    }),
  );
});

test('validation reports name the selected file and refuse it for live.yaml', async () => {
  await write('broken.yaml', `${project('')}output: {fps: 17}\n`);
  const report = await validateProject(root, { probeDuration, configFile: 'broken.yaml' });
  expect(report.documents).toMatchObject([{ file: 'broken.yaml', valid: false }]);
  expect(report.diagnostics).toMatchObject([{ file: 'broken.yaml', path: 'output.fps' }]);

  const portrait = await validateProject(root, { probeDuration, configFile: 'portrait.yaml' });
  expect(portrait.documents).toMatchObject([{ file: 'portrait.yaml', summary: { width: 1080 } }]);

  await expect(
    validateProject(root, { kind: 'live', configFile: 'portrait.yaml' }),
  ).rejects.toThrow('configFile selects a recorded configuration');
});

test('importers come from the selected file, which must exist when named', async () => {
  expect((await loadImporters(root)).map((listed) => listed.package)).not.toContain('x');
  await expect(loadImporters(root, { configFile: 'typo.yaml' })).rejects.toThrow(
    `No typo.yaml found in ${root}`,
  );
  await write('plugins.yaml', 'plugins: 7\n');
  await expect(loadImporters(root, { configFile: 'plugins.yaml' })).rejects.toMatchObject({
    file: 'plugins.yaml',
  });
});

test('a scene saved from a variant starts from it and loads without a configuration flag', async () => {
  await write('portrait.yaml', project('output: {width: 1080, height: 1920}\ntitle: Portrait'));
  const options = { probeDuration, configFile: 'portrait.yaml' };
  const { project: portrait } = await loadProject(root, options);
  const saved = await saveScene(
    root,
    portrait,
    { theme: 'own', art: 'none' },
    { configFile: 'portrait.yaml' },
  );
  expect(saved.config).toBe('setcast.yaml');
  await expect(
    saveScene(root, portrait, { theme: 'own', art: 'none' }, 'journal' as never),
  ).rejects.toThrow('Pass { kind: "journal" } instead.');
  const written = await readFile(join(root, saved.directory, 'setcast.yaml'), 'utf8');
  expect(written).toContain('title: Portrait');

  const reloaded = await loadProject(join(root, saved.directory), { probeDuration });
  expect([reloaded.project.width, reloaded.project.height]).toEqual([1080, 1920]);
  expect(reloaded.project.title).toBe('Portrait');
  expect(await readFile(join(root, 'setcast.yaml'), 'utf8')).toContain('width: 1920');
});
