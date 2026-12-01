import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vite-plus/test';

const cli = fileURLToPath(new URL('../../bin/setcast.js', import.meta.url));

test('schema CLI emits standalone JSON outside a project without loading a renderer', () => {
  const result = spawnSync(process.execPath, [cli, 'schema', 'live'], {
    cwd: tmpdir(),
    encoding: 'utf8',
  });
  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  const schema = JSON.parse(result.stdout);
  expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
  expect(schema.properties.input).toBeDefined();
  expect(schema.properties.audio).toBeUndefined();
});

test('schema CLI rejects unknown selections and extra arguments with usage status', () => {
  for (const args of [['__proto__'], ['live', 'project'], ['--unknown']]) {
    const result = spawnSync(process.execPath, [cli, 'schema', ...args], {
      cwd: tmpdir(),
      encoding: 'utf8',
    });
    expect(result.status).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('setcast schema');
  }
});

/** Spawns seven CLI processes in series, about 0.35 s each on a quiet machine. */
test('schema --project reads the selected recorded configuration or live.yaml', async () => {
  const root = await mkdtemp(join(tmpdir(), 'setcast-schema-project-'));
  const schema = (...args: string[]) =>
    spawnSync(process.execPath, [cli, 'schema', 'project', '--project', root, ...args], {
      encoding: 'utf8',
    });
  try {
    const live = schema('--live');
    expect(live.status).toBe(0);
    expect(JSON.parse(live.stdout).$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(schema().stderr).toContain(`No setcast.yaml found in ${root}`);

    await writeFile(join(root, 'live.yaml'), 'plugins: 7\n');
    expect(schema('--live').stderr).toContain('live.yaml has 1 problem');
    await writeFile(join(root, 'portrait.yaml'), 'plugins: 7\n');
    expect(schema('--config', 'portrait.yaml').stderr).toContain('portrait.yaml has 2 problems');

    const both = schema('--config', 'portrait.yaml', '--live');
    expect(both.status).toBe(2);
    expect(both.stderr).toContain('--live reads live.yaml');
    const empty = spawnSync(process.execPath, [cli, 'schema', '--project=', '--config', 'x.yaml'], {
      encoding: 'utf8',
    });
    expect(empty.status).toBe(2);
    expect(empty.stderr).toContain('--project is empty.');
    const detached = spawnSync(process.execPath, [cli, 'schema', '--live'], { encoding: 'utf8' });
    expect(detached.status).toBe(2);
    expect(detached.stderr).toContain('no --project was given');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 20_000);
