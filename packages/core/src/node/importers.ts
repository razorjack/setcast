import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ConfigError, zodIssues } from '../errors.ts';
import { importers } from '../importers/index.ts';
import type { ListedImporter } from '../importers/importer.ts';
import { PluginsSchema } from '../plugins.ts';
import { loadPlugins } from './plugins.ts';
import { missingConfig, parseConfigYaml } from './project.ts';
import { CONFIG_FILE, requireConfigName } from '../config-file.ts';

/**
 * The importers `setcast import` offers in `dir`: the importers of the packages its configuration
 * lists, in `plugins:` order, then the built-ins. Only `plugins:` is read, so a project whose plays
 * are still to be imported works. Without `setcast.yaml` only the built-ins are offered; a
 * `configFile` that does not exist is an error, because naming one means it should be read.
 */
export async function loadImporters(
  dir: string,
  { configFile }: { configFile?: string } = {},
): Promise<ListedImporter[]> {
  const root = resolve(dir);
  const builtIn = importers
    .names()
    .map((name) => ({ importer: importers.get(name), package: null }));
  const file = configFile === undefined ? null : requireConfigName(configFile);
  const entries = await listedPackages(root, file);
  if (!entries.length) return builtIn;
  const loaded = await loadPlugins(root, entries);
  return [...loaded.importers, ...builtIn];
}

async function listedPackages(root: string, named: string | null): Promise<string[]> {
  const file = named ?? CONFIG_FILE;
  const text = await readFile(join(root, file), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    if (named) throw missingConfig(root, named, error);
    return null;
  });
  if (text === null) return [];
  const config = parseConfigYaml(text, file) as { plugins?: unknown } | null;
  const parsed = PluginsSchema.optional().safeParse(config?.plugins);
  if (parsed.success) return parsed.data ?? [];
  const issues = zodIssues(parsed.error).map((issue) => ({
    path: issue.path ? `plugins${issue.path.startsWith('[') ? '' : '.'}${issue.path}` : 'plugins',
    message: issue.message,
  }));
  throw new ConfigError(file, issues);
}
