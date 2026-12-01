import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ConfigError, zodIssues } from '../errors.ts';
import { importers } from '../importers/index.ts';
import type { ListedImporter } from '../importers/importer.ts';
import { PluginsSchema } from '../plugins.ts';
import { loadPlugins } from './plugins.ts';
import { CONFIG_FILE, parseConfigYaml } from './project.ts';

/**
 * The importers `setcast import` offers in `dir`: the importers of the packages its
 * `setcast.yaml` lists, in `plugins:` order, then the built-ins. Only `plugins:` is read, so a
 * project whose plays are still to be imported works; without `setcast.yaml` only the built-ins
 * are offered.
 */
export async function loadImporters(dir: string): Promise<ListedImporter[]> {
  const root = resolve(dir);
  const builtIn = importers
    .names()
    .map((name) => ({ importer: importers.get(name), package: null }));
  const entries = await listedPackages(root);
  if (!entries.length) return builtIn;
  const loaded = await loadPlugins(root, entries);
  return [...loaded.importers, ...builtIn];
}

async function listedPackages(root: string): Promise<string[]> {
  const text = await readFile(join(root, CONFIG_FILE), 'utf8').catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    },
  );
  if (text === null) return [];
  const config = parseConfigYaml(text) as { plugins?: unknown } | null;
  const parsed = PluginsSchema.optional().safeParse(config?.plugins);
  if (parsed.success) return parsed.data ?? [];
  const issues = zodIssues(parsed.error).map((issue) => ({
    path: issue.path ? `plugins${issue.path.startsWith('[') ? '' : '.'}${issue.path}` : 'plugins',
    message: issue.message,
  }));
  throw new ConfigError(CONFIG_FILE, issues);
}
