import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WebpackOverrideFn } from '@remotion/bundler';
import type { ResolvedPlugin } from '@setcast/core';
import { pluginRegistration } from '@setcast/core/node';
import { ENTRY, PACKAGE_ROOT } from './paths.ts';

const HOST_PEERS = fileURLToPath(new URL('../entry/host-peers.cjs', import.meta.url));
const PEERS = ['@setcast/core', 'react', 'react-dom', 'zod'];

interface HostPeers {
  packageRoots: string[];
  anchors: Record<string, string>;
}

const { withHostPeers } = createRequire(import.meta.url)(HOST_PEERS) as {
  withHostPeers: (
    config: Parameters<WebpackOverrideFn>[0],
    peers: HostPeers,
  ) => ReturnType<WebpackOverrideFn>;
};

/** The composition entry with the project's plugins registered, and how webpack must resolve them. */
export interface PluginEntry {
  entryPoint: string;
  /** Resolves peers imported by plugin packages to the host's copies. */
  webpackOverride: WebpackOverrideFn;
  /** A Remotion config file applying the same override, for Studio; null without plugins. */
  configFile: string | null;
}

export async function pluginCompositionEntry(
  projectDir: string,
  plugins: ResolvedPlugin[],
  directory: string,
): Promise<PluginEntry> {
  if (!plugins.length)
    return { entryPoint: ENTRY, webpackOverride: (config) => config, configFile: null };
  const { source, packageRoots } = await pluginRegistration(projectDir, plugins);
  const remotion = fileURLToPath(import.meta.resolve('remotion'));
  const composition = fileURLToPath(import.meta.resolve('@setcast/renderer-remotion/composition'));
  const entryPoint = join(directory, 'entry.mjs');
  await writeFile(
    entryPoint,
    [
      source,
      `import { registerRoot } from ${JSON.stringify(remotion)};`,
      `import { Root } from ${JSON.stringify(composition)};`,
      'registerRoot(Root);',
    ].join('\n'),
  );
  const peers = { packageRoots, anchors: peerAnchors() };
  const configFile = join(directory, 'remotion.config.js');
  await writeFile(configFile, studioConfig(peers));
  return { entryPoint, webpackOverride: (config) => withHostPeers(config, peers), configFile };
}

/**
 * For each peer, the directory from which the host's own modules resolve it. A peer the host lacks
 * still resolves from the adapter, and fails there, so a package's own copy is never bundled.
 */
function peerAnchors(): Record<string, string> {
  const core = dirname(fileURLToPath(import.meta.resolve('@setcast/core/package.json')));
  const anchors: Record<string, string> = {};
  for (const peer of PEERS) {
    const anchor = [PACKAGE_ROOT, core].find((directory) => resolvesFrom(directory, peer));
    anchors[peer] = anchor ?? PACKAGE_ROOT;
  }
  return anchors;
}

function resolvesFrom(directory: string, specifier: string): boolean {
  try {
    createRequire(join(directory, 'package.json')).resolve(specifier);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'MODULE_NOT_FOUND') return false;
    throw error;
  }
}

/** Studio reads webpack overrides only from a config file, which it bundles and evaluates. */
function studioConfig(peers: HostPeers): string {
  return [
    "const { Config } = require('@remotion/cli/config');",
    `const { withHostPeers } = require(${JSON.stringify(HOST_PEERS)});`,
    `Config.overrideWebpackConfig((config) => withHostPeers(config, ${JSON.stringify(peers)}));`,
  ].join('\n');
}
