import { loadPlugins, readConfig, readLiveConfig } from '@setcast/core/node';
import { resolve } from 'node:path';
import {
  CONFIGURATION_SCHEMA_KINDS,
  configurationSchema,
  SetcastError,
  type ConfigurationSchemaKind,
} from '@setcast/core';
import { CONFIG_OPTION, parseCommandArgs, parseConfigFlag, rejectLiveConfig } from '../args.ts';

export const help = `setcast schema [project|live|visualizer|effect|venue|test-pattern|midi] [--project dir [--config file.yaml | --live]]

Print a JSON Schema for authoring configuration (default: project).
Output is draft-2020-12 JSON on stdout. Generate a local file for editor association, e.g.
  setcast schema live > live.schema.json

Schemas come from this installed version and its registered visualizers and effects. They describe input
before normalization. Use setcast validate for runtime configuration, timeline and asset checks.
Use --project <dir> to include the visualizer and effect schemas of the plugins that project's
setcast.yaml lists; --config <file.yaml> reads that file in <dir> instead, by name only, and
--live reads live.yaml.
No renderer, server, media probe or network request is started.`;

export async function run(argv: string[]): Promise<void> {
  const { positionals, values } = parseCommandArgs(
    argv,
    { project: { type: 'string' }, live: { type: 'boolean' }, ...CONFIG_OPTION },
    help,
  );
  rejectLiveConfig(values, help);
  const configFile = parseConfigFlag(values.config);
  const kind = positionals[0] ?? 'project';
  if (
    positionals.length > 1 ||
    !CONFIGURATION_SCHEMA_KINDS.includes(kind as ConfigurationSchemaKind)
  )
    throw new SetcastError(`Unknown schema selection "${positionals.join(' ')}".`, help);
  requireProject(values, configFile);
  const catalogs = values.project
    ? await projectCatalogs(values.project, { configFile, live: values.live ?? false })
    : {};
  process.stdout.write(
    `${JSON.stringify(configurationSchema(kind as ConfigurationSchemaKind, catalogs), null, 2)}\n`,
  );
}

/** `--config` and `--live` select which configuration of `--project` lists the plugins. */
function requireProject(
  values: { project?: string; live?: boolean },
  configFile: string | undefined,
): void {
  if (values.project !== undefined && !values.project.trim())
    throw new SetcastError(
      '--project is empty.',
      `Pass the project directory, e.g. --project path/to/project.\n\n${help}`,
    );
  if (values.project !== undefined || (configFile === undefined && !values.live)) return;
  throw new SetcastError(
    `${values.live ? '--live' : '--config'} selects the configuration of --project, but no --project was given.`,
    `Pass --project <dir> to read that project's plugins.\n\n${help}`,
  );
}

/** The catalogs of the plugin packages that the project's recorded or live configuration lists. */
async function projectCatalogs(
  dir: string,
  { configFile, live }: { configFile: string | undefined; live: boolean },
) {
  const root = resolve(dir);
  const config = live ? await readLiveConfig(root) : await readConfig(root, configFile);
  const { visualizers, effects } = await loadPlugins(root, config.plugins);
  return { visualizers, effects };
}
