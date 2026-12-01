import { join } from 'node:path';
import { errorMessage, exportSettings, ConfigError, SetcastError } from '@setcast/core';
import { WholeSetReader, type LoadedProject } from '@setcast/core/node';
import { load, withWholeSet } from './project.ts';
import { watchInputs } from './watch.ts';
import { log, printError } from './ui.ts';

export async function browserPreview(
  loaded: LoadedProject,
  dependencies: Set<string>,
  options: { port?: number; theme?: string; configFile?: string },
) {
  const { configFile, theme } = options;
  const { preview } = await import('@setcast/renderer-browser/preview');
  const reader = new WholeSetReader();
  const server = await preview(await withWholeSet(loaded, reader), {
    projectDir: loaded.dir,
    port: options.port,
    exports: {
      directory: join(loaded.dir, 'out', 'preview'),
      settings: exportSettings(loaded.config.output),
    },
    loadWithEffects: async (effects) =>
      withWholeSet(await load(loaded.dir, { configFile, theme, effects }), reader),
  });
  const stopWatching = watchInputs(
    dependencies,
    async (files) => {
      const next = await load(loaded.dir, { configFile, theme, dependencies: files });
      server.update(await withWholeSet(next, reader), exportSettings(next.config.output));
    },
    (error) => {
      printError(error);
      server.report(previewError(error));
    },
  );
  log.info(`Open ${server.url} in your browser (Ctrl+C to stop)`);
  log.info(
    'Exports save under out/preview; stopping preview cancels active work and retains checkpoints.',
  );
  log.info('Audible playback and exact frame inspection with automatic project reload.');
  try {
    await untilStopped();
  } finally {
    await stopWatching();
    await server.close();
  }
}
function untilStopped(): Promise<void> {
  return new Promise((resolve) => {
    const stop = () => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      process.off('SIGHUP', stop);
      resolve();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    process.once('SIGHUP', stop);
  });
}

function previewError(error: unknown) {
  const lines = [errorMessage(error)];
  if (error instanceof ConfigError)
    lines.push(...error.issues.map((issue) => `${issue.path || '(root)'}: ${issue.message}`));
  if (error instanceof SetcastError && error.hint) lines.push(error.hint);
  return lines.join('\n');
}
