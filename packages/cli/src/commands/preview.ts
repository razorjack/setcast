import {
  requireRendererFormat,
  parseRendererFlag,
  preview,
  type PreviewOptions,
  type Renderer,
} from '../renderer.ts';
import { CONFIG_OPTION, parseCommandArgs, parseConfigFlag, parseNumber } from '../args.ts';
import { load, withHardwareEncoding, withWholeSet } from '../project.ts';
import { watchInputs } from '../watch.ts';
import { browserPreview } from '../browser-preview.ts';
import { dim, intro, log, printError } from '../ui.ts';
import { WholeSetReader } from '@setcast/core/node';

export const help = `setcast preview [dir] [--port N] [--theme name] [--renderer remotion|browser] [--config file.yaml]

Preview with the configured renderer (default: browser inspector with audible playback).
  --renderer  remotion or browser; overrides renderer: in the configuration
  --port      localhost port (browser default 3210)
  --theme     a built-in theme, a theme of the project's plugins or a .css file to use instead
              of the configuration's theme:
  --config    a YAML file in <dir>, by name only, to read and watch instead of setcast.yaml`;

interface PreviewCommandOptions {
  dir: string | undefined;
  configFile: string | undefined;
  port: number | undefined;
  theme: string | undefined;
  renderer: Renderer | undefined;
}

export async function run(argv: string[]): Promise<void> {
  const options = parseOptions(argv);

  intro('preview');
  const dependencies = new Set<string>();
  const initial = await load(options.dir, {
    configFile: options.configFile,
    theme: options.theme,
    dependencies,
  });
  await requireRendererFormat(options.renderer ?? initial.config.renderer, initial.config.output);
  if ((options.renderer ?? initial.config.renderer) === 'browser') {
    await browserPreview(initial, dependencies, options);
    return;
  }
  const loaded = await withHardwareEncoding(initial, 'remotion');
  const { dir } = loaded;
  const reader = new WholeSetReader();
  const project = await withWholeSet(loaded, reader);
  log.info(`Opening Remotion Studio for ${project.title || dir} ${dim('(Ctrl+C to stop)')}`);

  const { gl, crf, hardwareAcceleration, videoBitrate, jpegQuality, x264Preset } =
    loaded.config.output;
  const studio: PreviewOptions = {
    codec: loaded.config.output.codec,
    projectDir: dir,
    watch: (update) =>
      watchInputs(
        dependencies,
        async (files) => {
          const next = await load(dir, {
            configFile: options.configFile,
            theme: options.theme,
            dependencies: files,
          });
          await update(await withWholeSet(next, reader));
        },
        printError,
      ),
    gl,
    crf,
    x264Preset,
    parallelEncoding: loaded.config.output.parallelEncoding,
    hardwareAcceleration,
    videoBitrate,
    jpegQuality,
  };
  if (options.port !== undefined) studio.port = options.port;
  await preview(project, studio);
}

function parseOptions(argv: string[]): PreviewCommandOptions {
  const { values, positionals } = parseCommandArgs(
    argv,
    {
      port: { type: 'string' },
      theme: { type: 'string' },
      renderer: { type: 'string' },
      ...CONFIG_OPTION,
    },
    help,
  );
  const port =
    values.port === undefined
      ? undefined
      : parseNumber('port', values.port, {
          min: 1,
          max: 65535,
          integer: true,
          hint: 'Use a whole number between 1 and 65535.',
        });
  return {
    dir: positionals[0],
    configFile: parseConfigFlag(values.config),
    port,
    theme: values.theme,
    renderer: parseRendererFlag(values.renderer),
  };
}
