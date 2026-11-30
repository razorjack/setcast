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

/**
 * The names among `names` that the project can apply (`available`, its `effectNames`), and a
 * message naming the others when there are any.
 */
export function knownEffects(names: readonly string[], available: readonly string[]) {
  const known = names.filter((name) => available.includes(name));
  const unknown = names.filter((name) => !available.includes(name));
  if (unknown.length === 0) return { known, problem: null };
  const listed = unknown.map((name) => `"${name}"`).join(', ');
  return {
    known,
    problem: `Unknown effect ${listed} in the address. Available effects: ${available.join(', ')}.`,
  };
}

/**
 * `names` once each, available effects in catalog order, for cache keys. Unknown names follow, so
 * loading still reports them.
 */
export function canonicalEffects(names: readonly string[], available: readonly string[]): string[] {
  const unknown = names.filter((name) => !available.includes(name));
  return [...available.filter((name) => names.includes(name)), ...new Set(unknown)];
}

/** `active` with `name` switched on or off, in catalog order. */
export function toggledEffects(
  active: readonly string[],
  name: string,
  available: readonly string[],
): string[] {
  const on = active.includes(name);
  return available.filter((effect) => (effect === name ? !on : active.includes(effect)));
}
