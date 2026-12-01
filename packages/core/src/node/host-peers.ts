import { createRequire, registerHooks } from 'node:module';
import { realpathSync } from 'node:fs';
import { sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SetcastError } from '../errors.ts';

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
 * them, and only so. Rewriting `parentURL` redirects an `import` but not a CommonJS `require`, so a
 * require is resolved here with the host's own `require.resolve`.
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
      const parentURL = context.parentURL!;
      try {
        if (context.conditions?.includes('require'))
          return { url: pathToFileURL(hostRequire.resolve(specifier)).href, shortCircuit: true };
        return {
          ...nextResolve(specifier, { ...context, parentURL: import.meta.url }),
          shortCircuit: true,
        };
      } catch (error) {
        if (!NOT_FOUND.includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
        throw unavailablePeer(specifier, parentURL, error);
      }
    },
  });
}

/** A package's own copy of a peer is never used, so a peer the host lacks is an error. */
function unavailablePeer(specifier: string, parentURL: string, cause: unknown) {
  return new SetcastError(
    `Plugin file ${fileURLToPath(parentURL)} imports "${specifier}", which the Setcast running this command does not provide.`,
    'Inside a plugin package, @setcast/core, react, react-dom and zod always come from Setcast itself, never from the package. Import only the entry points those packages export, and keep react-dom out of the /setcast definition, which runs in Node.',
    { cause },
  );
}

function insidePackage(parentURL: string | undefined): boolean {
  if (!parentURL?.startsWith('file:')) return false;
  const parent = fileURLToPath(parentURL);
  for (const root of packageRoots) if (parent.startsWith(root + sep)) return true;
  return false;
}
