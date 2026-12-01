import type { StillOptions, StillResult } from '@setcast/core';
import {
  requireRendererFormat,
  parseRendererFlag,
  still,
  withRenderSession,
  type Renderer,
} from '../renderer.ts';
import { mkdir } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { defaultStillTime, toSeconds, formatTime, type ResolvedProject } from '@setcast/core';
import { WholeSetReader, type LoadedProject } from '@setcast/core/node';
import { themes } from '@setcast/themes';
import {
  CONFIG_OPTION,
  parseAt,
  parseCommandArgs,
  parseConfigFlag,
  timeWithinAudio,
} from '../args.ts';
import { stem } from '../paths.ts';
import { load, themeChoices, withWholeSet } from '../project.ts';
import { bold, intro, outro, RenderUi, formatPath } from '../ui.ts';

export const help = `setcast still [dir] [--at MM:SS] [--out thumb.jpg] [--theme name|all] [--config file.yaml]

Renders one frame as an image, ready to upload as the YouTube thumbnail.
  --renderer  browser (default) or remotion (optional adapter); overrides renderer: in YAML
  --at      the moment to grab; defaults to the first drop, or a quarter into the set
  --out     .png, .jpg or .webp; default: output.file with .png for transparency, otherwise .jpg
  --theme   a built-in theme, a theme of the project's plugins or a .css file to use instead
            of the configuration's theme:; all grabs one still per theme, built-in and from the
            project's plugins, named after it (thumb-pirate.jpg)
  --config  a YAML file in <dir>, by name only, to read instead of setcast.yaml`;

const EVERY_THEME = 'all';

interface StillCommandOptions {
  dir: string | undefined;
  configFile: string | undefined;
  at: number | undefined;
  out: string | undefined;
  theme: string | undefined;
  renderer: Renderer | undefined;
}

type StillPlan = Omit<StillOptions, 'onProgress'> & { at: number };

export async function run(argv: string[]) {
  const options = parseOptions(argv);
  intro('still');
  const loaded = await load(options.dir, {
    configFile: options.configFile,
    theme: options.theme === EVERY_THEME ? Object.keys(themes)[0] : options.theme,
  });
  await requireRendererFormat(options.renderer ?? loaded.config.renderer, {
    transparent: loaded.project.transparent,
  });
  await withRenderSession(
    () => runCommand(options, loaded),
    options.renderer ?? loaded.config.renderer,
  );
}

async function runCommand(options: StillCommandOptions, loaded: LoadedProject): Promise<void> {
  if (options.theme === EVERY_THEME) {
    await grabEveryTheme(options, loaded);
    return;
  }

  const plan = planStill(loaded, options);
  const project = await withWholeSet(loaded);
  const result = await grabStill(
    project,
    plan,
    (grabbed) => `Grabbed ${bold(formatTime(grabbed.timeSeconds))} of the set`,
  );

  outro(`${bold('Done')}  →  ${formatPath(result.file)}`);
}

/**
 * The same moment in every theme the project can name, one file each, to compare them over the
 * user's art: the built-ins, then its package themes.
 */
async function grabEveryTheme(options: StillCommandOptions, loaded: LoadedProject): Promise<void> {
  const names = themeChoices(loaded.packageThemes).map((theme) => theme.name);
  const stills = await planEveryTheme(options, names);
  const column = Math.max(...names.map((name) => name.length));
  const reader = new WholeSetReader();
  let grabbedAt = 0;

  for (const { theme, loaded, plan } of stills) {
    const project = await withWholeSet(loaded, reader);
    const themedPlan = { ...plan, out: themedFile(plan.out, theme) };
    const result = await grabStill(
      project,
      themedPlan,
      (grabbed) => `${theme.padEnd(column)}  ${formatPath(grabbed.file)}`,
    );
    grabbedAt = result.timeSeconds;
  }

  outro(`${bold('Done')}  →  ${names.length} themes at ${bold(formatTime(grabbedAt))}`);
}

/** Every theme's project and plan, loaded before the first still so an invalid theme writes none. */
async function planEveryTheme(options: StillCommandOptions, names: string[]) {
  const stills = [];
  for (const theme of names) {
    const loaded = await load(options.dir, { configFile: options.configFile, theme });
    stills.push({ theme, loaded, plan: planStill(loaded, options) });
  }
  return stills;
}

function parseOptions(argv: string[]): StillCommandOptions {
  const { values, positionals } = parseCommandArgs(
    argv,
    {
      at: { type: 'string' },
      out: { type: 'string' },
      theme: { type: 'string' },
      renderer: { type: 'string' },
      ...CONFIG_OPTION,
    },
    help,
  );
  return {
    dir: positionals[0],
    configFile: parseConfigFlag(values.config),
    at: values.at ? parseAt(values.at) : undefined,
    out: values.out,
    theme: values.theme,
    renderer: parseRendererFlag(values.renderer),
  };
}

/** Where and when to grab, from the flags and the project. */
function planStill(loaded: LoadedProject, options: StillCommandOptions): StillPlan {
  const { dir, config, project } = loaded;
  const duration = toSeconds(project.mix.duration);
  const at = options.at ?? defaultStillTime(project.mix);
  return {
    projectDir: dir,
    out: options.out
      ? resolve(options.out)
      : defaultOut(dir, config.output.file, project.transparent),
    at: timeWithinAudio(at, duration, '--at'),
    jpegQuality: config.output.jpegQuality,
    gl: config.output.gl,
  };
}

async function grabStill(
  project: ResolvedProject,
  plan: StillPlan,
  describe: (grabbed: StillResult) => string,
): Promise<StillResult> {
  await mkdir(dirname(plan.out), { recursive: true });
  const ui = new RenderUi();
  const result = await ui.run(() => still(project, { ...plan, onProgress: ui.onProgress }));
  ui.done(describe(result));
  return result;
}

/** The video's own name with an image extension, so the thumbnail sits next to the render. */
const defaultOut = (dir: string, videoFile: string, transparent = false) =>
  resolve(dir, `${stem(videoFile)}.${transparent ? 'png' : 'jpg'}`);

/** `out/set.jpg` → `out/set-pirate.jpg`. */
const themedFile = (file: string, theme: string) => `${stem(file)}-${theme}${extname(file)}`;
