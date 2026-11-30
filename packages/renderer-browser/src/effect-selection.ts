import { effects } from '@setcast/core';

/**
 * The effects a viewer switched on, kept in the `effects` URL parameter as comma-separated names.
 * Without the parameter the project's own selection, or its theme's default, applies; an empty
 * value applies none.
 */
export function effectsParam(params: URLSearchParams): string[] | null {
  const value = params.get('effects');
  if (value === null) return null;
  return value === '' ? [] : value.split(',');
}

/** `url` with the selection in its `effects` parameter, or without one for the project's own. */
export function withEffectsParam(url: URL, selection: readonly string[] | null): URL {
  const next = new URL(url);
  if (selection === null) next.searchParams.delete('effects');
  else next.searchParams.set('effects', selection.join(','));
  next.search = next.searchParams.toString().replaceAll('%2C', ',');
  return next;
}

export const effectsQuery = (selection: readonly string[] | null): string =>
  selection === null ? '' : `effects=${selection.map(encodeURIComponent).join(',')}`;

/** The registered effects among `names`, and a message naming the others when there are any. */
export function knownEffects(names: readonly string[]) {
  const known = names.filter((name) => effects.has(name));
  const unknown = names.filter((name) => !effects.has(name));
  if (unknown.length === 0) return { known, problem: null };
  const listed = unknown.map((name) => `"${name}"`).join(', ');
  return {
    known,
    problem: `Unknown effect ${listed} in the address. Available effects: ${effects.names().join(', ')}.`,
  };
}

/**
 * `names` once each, registered effects in registry order, for cache keys. Unknown names follow,
 * so loading still reports them.
 */
export function canonicalEffects(names: readonly string[]): string[] {
  const unknown = names.filter((name) => !effects.has(name));
  return [...effects.names().filter((name) => names.includes(name)), ...new Set(unknown)];
}

/** `active` with `name` switched on or off, in registry order. */
export function toggledEffects(active: readonly string[], name: string): string[] {
  const on = active.includes(name);
  return effects.names().filter((effect) => (effect === name ? !on : active.includes(effect)));
}
