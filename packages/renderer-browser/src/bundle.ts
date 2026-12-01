import { HOST_PEER, pluginRegistration } from '@setcast/core/node';
import { SetcastError, type ResolvedPlugin } from '@setcast/core';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Plugin } from 'vite';

export async function bundlePlayer(
  entry = 'index.tsx',
  projectDir = '.',
  plugins: ResolvedPlugin[] = [],
): Promise<Map<string, Buffer>> {
  const original = fileURLToPath(new URL(`../entry/${entry}`, import.meta.url));
  const registration = plugins.length ? await pluginRegistration(projectDir, plugins) : null;
  const source = registration
    ? `${registration.source}\nvoid import(${JSON.stringify(original)});`
    : null;
  const id = fileURLToPath(new URL('../entry/plugins.generated.ts', import.meta.url));
  const built = await build({
    plugins: registration
      ? [
          {
            name: 'setcast-plugins',
            resolveId: (name) => (name === id ? id : null),
            load: (name) => (name === id ? source : null),
          },
          hostPeers(registration.packageRoots),
        ]
      : [],
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    publicDir: false,
    logLevel: 'warn',
    resolve: { dedupe: ['react', 'react-dom', '@setcast/core', 'zod'] },
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      write: false,
      lib: {
        entry: source ? id : original,
        formats: ['es'],
        fileName: () => 'player.js',
        cssFileName: 'player',
      },
    },
  });
  const files = new Map<string, Buffer>();
  for (const output of Array.isArray(built) ? built : [built]) {
    if (!('output' in output)) throw new Error('Player bundling unexpectedly returned a watcher.');
    for (const file of output.output) {
      files.set(`/${file.fileName}`, Buffer.from(file.type === 'chunk' ? file.code : file.source));
    }
  }
  return files;
}

/**
 * Resolves Setcast's peers, when a file inside a plugin package imports them, as the host's own
 * modules resolve them, and only so: a package needs no `node_modules`, shares the host's copies
 * and never bundles its own.
 */
function hostPeers(packageRoots: readonly string[]): Plugin {
  const anchors = [
    fileURLToPath(import.meta.url),
    fileURLToPath(import.meta.resolve('@setcast/core')),
  ];
  const inPackage = (importer: string) => {
    const file = resolve(importer.replace(/[?#].*$/, ''));
    return packageRoots.some((root) => file.startsWith(root + sep));
  };
  return {
    name: 'setcast-host-peers',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!HOST_PEER.test(source) || !importer || !inPackage(importer)) return null;
      for (const anchor of anchors) {
        const resolved = await this.resolve(source, anchor, { ...options, skipSelf: true });
        if (resolved) return resolved;
      }
      throw new SetcastError(
        `Plugin file ${importer} imports "${source}", which the Setcast running this command does not provide.`,
        'Inside a plugin package, @setcast/core, react, react-dom and zod always come from Setcast itself, never from the package. Import only the entry points those packages export.',
      );
    },
  };
}
