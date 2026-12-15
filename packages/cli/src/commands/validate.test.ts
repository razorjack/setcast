import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from 'vite-plus/test';

const cli = fileURLToPath(new URL('../../bin/setcast.js', import.meta.url));
const run = (...args: string[]) =>
  spawnSync(process.execPath, [cli, 'validate', ...args], { encoding: 'utf8' });
/** Each test spawns several CLI processes in series, about 0.35 s each on a quiet machine. */
const SPAWNING_TEST_TIMEOUT = 20_000;

test(
  'validation CLI returns clean JSON for defaults, warnings and configuration failures',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'setcast-validate-cli-'));
    try {
      const defaults = run(root, '--live', '--json');
      expect(defaults.status).toBe(0);
      expect(defaults.stderr).toBe('');
      expect(JSON.parse(defaults.stdout)).toMatchObject({
        version: 1,
        valid: true,
        documents: [{ usesDefaults: true }],
      });
      await writeFile(join(root, 'live.yaml'), 'visualizer: {name: overview}');
      const warning = run(root, '--live', '--json');
      expect(warning.status).toBe(0);
      expect(warning.stderr).toBe('');
      expect(JSON.parse(warning.stdout).diagnostics[0].level).toBe('warning');
      await writeFile(join(root, 'live.yaml'), 'output: {fps: 17}');
      const invalid = run(root, '--live', '--json');
      expect(invalid.status).toBe(2);
      expect(invalid.stderr).toBe('');
      expect(JSON.parse(invalid.stdout)).toMatchObject({
        valid: false,
        exitCode: 2,
        diagnostics: [{ file: 'live.yaml', path: 'output.fps' }],
      });
      const readable = run(root, '--live');
      expect(readable.status).toBe(2);
      expect(readable.stdout).toContain('live.yaml:output.fps');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  SPAWNING_TEST_TIMEOUT,
);

test('validation usage errors do not masquerade as project reports', () => {
  const result = run('one', 'two', '--json');
  expect(result.status).toBe(2);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain('one project directory');
});

test(
  'validation CLI checks configured and overridden renderers without importing rendering libraries',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'setcast-renderer-validation-'));
    try {
      await copyFile(
        new URL('../../../core/src/node/fixtures/probe-tone.mp3', import.meta.url),
        join(root, 'tone.mp3'),
      );
      await writeFile(
        join(root, 'setcast.yaml'),
        'audio: tone.mp3\nrenderer: remotion\noutput: {parallelEncoding: false}',
      );
      const source = `
      import { registerHooks } from 'node:module';
      registerHooks({ resolve(specifier, context, next) {
        if (['remotion', '@remotion/', 'playwright'].some(name => specifier.startsWith(name)))
          throw new Error('Validation must not load a rendering library');
        return next(specifier, context);
      }});
      process.argv = [process.execPath, ${JSON.stringify(cli)}, 'validate', ${JSON.stringify(root)}, '--json', ...process.argv.slice(1)];
      await import(${JSON.stringify(pathToFileURL(cli).href)});
    `;
      const invoke = (...args: string[]) =>
        spawnSync(process.execPath, ['--input-type=module', '-e', source, '--', ...args], {
          encoding: 'utf8',
        });
      const original = await readFile(join(root, 'setcast.yaml'), 'utf8');
      const remotion = invoke();
      expect(remotion.status, remotion.stderr).toBe(0);
      expect(JSON.parse(remotion.stdout).renderer).toEqual({ name: 'remotion', checked: true });
      const browser = invoke('--renderer', 'browser');
      expect(browser.status, browser.stderr).toBe(2);
      expect(browser.stderr).toBe('');
      expect(JSON.parse(browser.stdout)).toMatchObject({
        renderer: { name: 'browser', checked: true },
        diagnostics: expect.arrayContaining([
          expect.objectContaining({
            code: 'renderer',
            file: 'setcast.yaml',
            path: 'output.parallelEncoding',
          }),
        ]),
      });
      expect(await readFile(join(root, 'setcast.yaml'), 'utf8')).toBe(original);
      const live = run(root, '--live', '--renderer', 'browser', '--json');
      expect(live.status).toBe(2);
      expect(live.stdout).toBe('');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  SPAWNING_TEST_TIMEOUT,
);

/** A definition that builds schemas with `zod` through `import` and through `require`. */
const peerDefinition = (name: string) => `import { z } from 'zod';
import { createRequire } from 'node:module';
import { effectSchema } from '@setcast/core';
const required = createRequire(import.meta.url)('zod');
export default { apiVersion: 1, effects: [{ name: '${name}', schema: effectSchema('${name}', 1, {
  level: z.number().optional(), label: required.z.string().optional() }) }] };
`;

async function peerPackage(directory: string, name: string, version?: string) {
  const fakeZod = join(directory, 'node_modules/zod');
  await mkdir(fakeZod, { recursive: true });
  await writeFile(
    join(fakeZod, 'package.json'),
    JSON.stringify({
      name: 'zod',
      version: '0.0.1',
      exports: { '.': { import: './z.mjs', require: './z.cjs' }, './plugin-only': './z.mjs' },
    }),
  );
  await writeFile(join(fakeZod, 'z.mjs'), "export const z = 'not the host zod';");
  await writeFile(join(fakeZod, 'z.cjs'), "exports.z = 'not the host zod';");
  await writeFile(
    join(directory, 'package.json'),
    JSON.stringify({
      name,
      version,
      type: 'module',
      exports: { './setcast': './schema.js', './setcast/browser': './browser.js' },
    }),
  );
  await writeFile(join(directory, 'schema.js'), peerDefinition(name));
  await writeFile(join(directory, 'browser.js'), 'export default {};');
}

test(
  'packages resolve Setcast, React and Zod to the host copies, without node_modules of their own',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'setcast-validate-peers-'));
    try {
      await peerPackage(join(root, 'plugins/local-peers'), 'local-peers');
      await peerPackage(join(root, 'node_modules/installed-peers'), 'installed-peers', '1.0.0');
      await writeFile(
        join(root, 'live.yaml'),
        'plugins: [./plugins/local-peers, installed-peers]\neffects: [{ name: local-peers, level: 1 }, { name: installed-peers, label: x }]\n',
      );
      const result = run(root, '--live', '--json');
      expect(result.stderr).toBe('');
      expect(JSON.parse(result.stdout)).toMatchObject({ valid: true });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  SPAWNING_TEST_TIMEOUT,
);

test(
  'a peer import the host cannot resolve fails instead of loading the package copy',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'setcast-validate-peers-'));
    try {
      await peerPackage(join(root, 'plugins/own-zod'), 'own-zod');
      await writeFile(
        join(root, 'plugins/own-zod/schema.js'),
        `import 'zod/plugin-only';\n${peerDefinition('own-zod')}`,
      );
      await writeFile(join(root, 'live.yaml'), 'plugins: [./plugins/own-zod]\n');
      const result = run(root, '--live');
      expect(result.status).not.toBe(0);
      expect(result.stdout + result.stderr).toContain(
        'imports "zod/plugin-only", which the Setcast running this command does not provide',
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  SPAWNING_TEST_TIMEOUT,
);

test(
  'a definition that fails to load names the package and the fix',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'setcast-validate-load-'));
    try {
      await peerPackage(join(root, 'plugins/syntax'), 'syntax');
      await writeFile(join(root, 'plugins/syntax/schema.js'), 'export default {');
      await peerPackage(join(root, 'plugins/missing'), 'missing');
      await writeFile(join(root, 'plugins/missing/schema.js'), "import './shared';");
      await peerPackage(join(root, 'plugins/hash'), 'hash');
      await writeFile(join(root, 'plugins/hash/schema.js'), "import '#shared';");
      for (const name of ['syntax', 'missing', 'hash']) {
        await writeFile(join(root, 'live.yaml'), `plugins: [./plugins/${name}]\n`);
        const result = run(root, '--live');
        expect(result.status).not.toBe(0);
        expect(result.stdout + result.stderr).toContain(
          `Plugin "${name}" cannot load its /setcast definition`,
        );
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  SPAWNING_TEST_TIMEOUT,
);

test(
  'validation reads a configuration variant by name, and --config never reaches live.yaml',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'setcast-variant-validation-'));
    try {
      await copyFile(
        new URL('../../../core/src/node/fixtures/probe-tone.mp3', import.meta.url),
        join(root, 'tone.mp3'),
      );
      await writeFile(join(root, 'portrait.yaml'), 'audio: tone.mp3\noutput: {fps: 17}');
      const invalid = run(root, '--config', 'portrait.yaml', '--json');
      expect(invalid.status).toBe(2);
      expect(JSON.parse(invalid.stdout)).toMatchObject({
        documents: [{ file: 'portrait.yaml' }],
        diagnostics: [{ file: 'portrait.yaml', path: 'output.fps' }],
      });

      const missing = join(root, 'not-a-project');
      const live = run(missing, '--config', 'portrait.yaml', '--live', '--json');
      expect(live.status).toBe(2);
      expect(live.stdout).toBe('');
      expect(live.stderr).toContain('--config "portrait.yaml" selects a recorded configuration');
      const nested = run(root, '--config', 'variants/portrait.yaml');
      expect(nested.status).toBe(2);
      expect(nested.stderr).toContain('has a directory part');
      const absent = run(root, '--config', 'square.yaml');
      expect(absent.status).toBe(2);
      expect(absent.stdout).toContain(`No square.yaml found in ${root}`);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  SPAWNING_TEST_TIMEOUT,
);
