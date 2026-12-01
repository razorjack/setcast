// Renders a Setcast project from a script, through package entry points only.
//
//   node render.mjs <project-dir> [--config portrait.yaml] [--range 0:30-0:40] [--out set.mp4]
//
// See docs/library.md for what each step does and what the CLI would otherwise do for you.
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ConfigError, exportSettings, parseTime, SetcastError } from '@setcast/core';
import { loadProject, probeAudio, readWholeSet, readsWholeSet } from '@setcast/core/node';
import { themes } from '@setcast/themes';
import { render, withRenderSession } from '@setcast/renderer-browser/export';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { config: { type: 'string' }, range: { type: 'string' }, out: { type: 'string' } },
});

try {
  const file = await renderProject(positionals[0] ?? '.', values);
  process.stdout.write(`Wrote ${file}\n`);
} catch (error) {
  if (!(error instanceof SetcastError)) throw error;
  reportError(error);
  process.exitCode = error.exitCode;
}

/** A failure the user can fix: what is wrong, each configuration issue, and what to do. */
function reportError(error) {
  console.error(error.message);
  for (const issue of error instanceof ConfigError ? error.issues : [])
    console.error(`  ${issue.path || '(root)'}: ${issue.message}`);
  if (error.hint) console.error(error.hint);
}

async function renderProject(projectDir, options) {
  const range = options.range ? parseRange(options.range) : undefined;
  const loaded = await loadProject(projectDir, {
    themes,
    configFile: options.config,
    probeDuration: (audio, root) => probeAudio({ audio }, root),
  });
  for (const warning of loaded.warnings) console.warn(`warning: ${warning}`);

  const out = options.out ? resolve(options.out) : resolve(loaded.dir, loaded.config.output.file);

  const project = readsWholeSet(loaded.project)
    ? await readWholeSet(loaded.project, loaded.dir)
    : loaded.project;

  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort(new Error('Render interrupted.')));
  const result = await withRenderSession(() =>
    render(project, {
      ...exportSettings(loaded.config.output),
      projectDir: loaded.dir,
      out,
      range,
      signal: stop.signal,
      onProgress: ({ stage, progress }) =>
        process.stderr.write(`\r${stage} ${Math.round(progress * 100)}%   `),
    }),
  );
  process.stderr.write('\n');
  return result.file;
}

/** `0:30-0:40` as seconds. `render` clips the end to the recording and rejects a late start. */
function parseRange(text) {
  const parts = text.split('-');
  const [start, end] = parts.map((part) => parseTime(part));
  if (parts.length !== 2 || start === null || end === null || end <= start)
    throw new SetcastError(`Invalid --range "${text}".`, 'Use START-END, e.g. 0:30-0:40.');
  return [start, end];
}
