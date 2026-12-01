'use strict';
// CommonJS so that a generated Remotion Studio config file can require it; see plugin-entry.ts.
const { sep } = require('node:path');

const HOST_PEER = /^(?:@setcast\/core|react|react-dom|zod)(?:\/|$)/;

/** The package name of a bare specifier: `@setcast/core/react` → `@setcast/core`. */
function packageOf(request) {
  const parts = request.split('/');
  return request.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

/**
 * Adds a webpack plugin that resolves Setcast's peers, when a file inside a plugin package imports
 * or requires them, from the directory where the host resolves them (`anchors`, by package name).
 * Webpack resolves both module systems itself, so moving the request's context is enough.
 */
exports.withHostPeers = function withHostPeers(config, { packageRoots, anchors }) {
  const inPackage = (issuer) => packageRoots.some((root) => issuer.startsWith(root + sep));
  const hostPeers = {
    apply(compiler) {
      compiler.hooks.normalModuleFactory.tap('SetcastHostPeers', (factory) => {
        factory.hooks.beforeResolve.tap('SetcastHostPeers', (data) => {
          const issuer = data.contextInfo && data.contextInfo.issuer;
          if (!issuer || !HOST_PEER.test(data.request) || !inPackage(issuer)) return undefined;
          const anchor = anchors[packageOf(data.request)];
          if (anchor) data.context = anchor;
          return undefined;
        });
      });
    },
  };
  return { ...config, plugins: [...(config.plugins || []), hostPeers] };
};
