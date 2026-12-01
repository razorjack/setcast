import type { ResolvedProject } from '@setcast/core';
import { readWholeSet, readsWholeSet, type LoadedProject } from '@setcast/core/node';
import { play, type ThemeCatalog } from '@setcast/renderer-browser';
import { parseCommandArgs, parseNumber } from '../args.ts';
import { load, themeChoices, withWholeSet } from '../project.ts';
import { themes } from '@setcast/themes';
import { intro, log } from '../ui.ts';

export const help = `setcast play [dir] [--port N] [--theme name]

Play a recorded project in a local browser (prototype).
  --port   localhost port (default 3210)
  --theme  a built-in theme, a theme of the project's plugins or a .css file instead of
           setcast.yaml's theme:

Open the printed URL in current Chrome. The player switches between the built-in themes and
the themes of the project's plugin packages, credits
with panels or the tracklist, switches effects on and off, and tries other art without changing
the project. Press ? in the
player for its keyboard shortcuts. Seeking and missing assets may pause playback while they are
prepared. Ctrl+C stops the server.
This is recorded-project playback; live audio input and broadcasting are not implemented.`;

export async function run(argv: string[]): Promise<void> {
  const { values, positionals } = parseCommandArgs(
    argv,
    { port: { type: 'string' }, theme: { type: 'string' } },
    help,
  );
  const port =
    values.port === undefined
      ? 3210
      : parseNumber('port', values.port, {
          min: 1,
          max: 65535,
          integer: true,
          hint: 'Use a whole number between 1 and 65535.',
        });
  intro('play');
  const loaded = await load(positionals[0], values.theme);
  const project = await withWholeSet(loaded);
  log.info('Preparing the browser player');
  const server = await play(project, {
    projectDir: loaded.dir,
    port,
    themes: themeCatalog(loaded, values.theme),
  });
  log.info(`Open ${server.url} in your browser (Ctrl+C to stop)`);
  try {
    await untilStopped();
  } finally {
    await server.close();
  }
}

/**
 * The built-in themes and the project's package themes. The player loads each theme and effect
 * selection the first time the viewer chooses it; the server keeps the result. `own` is the
 * `--theme` the player started with.
 */
function themeCatalog(loaded: LoadedProject, own: string | undefined): ThemeCatalog {
  return {
    choices: themeChoices(loaded.packageThemes),
    load: (theme, effects) => loadSelection(loaded.dir, theme ?? own, effects),
    builtIns: themes,
  };
}

async function loadSelection(
  dir: string,
  theme: string | undefined,
  effects: readonly string[] | undefined,
): Promise<ResolvedProject> {
  const { project } = await load(dir, theme, undefined, effects);
  if (!readsWholeSet(project)) return project;
  return readWholeSet(project, dir);
}

function untilStopped(): Promise<void> {
  return new Promise((resolve) => {
    const stop = () => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      resolve();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
}
