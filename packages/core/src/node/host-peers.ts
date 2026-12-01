import { createRequire, registerHooks } from 'node:module';
import { realpathSync } from 'node:fs';
import { sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Setcast's peers. Inside a plugin package they always resolve to the host's copies, so a package
 * needs no `node_modules` of its own and shares the host's Zod classes and React.
 */
export const HOST_PEER = /^(?:@setcast\/core|react|react-dom|zod)(?:\/|$)/;

const NOT_FOUND = ['MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED'];
const packageRoots = new Set<string>();
let installed = false;

/**
 * Makes imports and requires of a peer from files inside `root` resolve as if this file imported
 * them. Rewriting `parentURL` redirects an `import` but not a CommonJS `require`, so a require is
 * resolved here with the host's own `require.resolve`.
 */
export function shareHostPeers(root: string) {
  packageRoots.add(realpathSync(root));
  if (installed) return;
  installed = true;
  const hostRequire = createRequire(import.meta.url);
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (!HOST_PEER.test(specifier) || !insidePackage(context.parentURL))
        return nextResolve(specifier, context);
      try {
        if (context.conditions?.includes('require'))
          return { url: pathToFileURL(hostRequire.resolve(specifier)).href, shortCircuit: true };
        return {
          ...nextResolve(specifier, { ...context, parentURL: import.meta.url }),
          shortCircuit: true,
        };
      } catch (error) {
        // The host does not provide this peer (react-dom in Node, for example): resolve as usual.
        if (!NOT_FOUND.includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
        return nextResolve(specifier, context);
      }
    },
  });
}

function insidePackage(parentURL: string | undefined): boolean {
  if (!parentURL?.startsWith('file:')) return false;
  const parent = fileURLToPath(parentURL);
  for (const root of packageRoots) if (parent.startsWith(root + sep)) return true;
  return false;
}
