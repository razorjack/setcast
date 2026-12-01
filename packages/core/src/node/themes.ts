import { SetcastError } from '../errors.ts';
import { extendTheme, type Theme } from '../theme.ts';
import { loadCss } from './css.ts';
import type { PackageTheme } from './plugins.ts';

/** `setcast still --theme all` selects every theme, so no theme may take the name. */
const RESERVED_THEME = 'all';

/** The themes one configuration can name. */
export interface ThemeCatalog {
  /** The host's built-ins, then the packages' themes in listing order. */
  names: string[];
  /** The named theme, extended from its parents; undefined when no theme has the name. */
  find(name: string): Theme | undefined;
}

/**
 * The host's built-ins and the packages' themes. Names are checked here; a derived theme's parents
 * and cycles are checked when the theme is named, before any CSS is composed, so a package theme
 * whose parent comes from a package the configuration does not list fails only when it is used.
 */
export function themeCatalog(
  builtIns: Record<string, Theme>,
  packageThemes: readonly PackageTheme[],
): ThemeCatalog {
  const listed = new Map<string, PackageTheme>();
  for (const theme of packageThemes) {
    requireThemeName(theme, builtIns, listed);
    listed.set(theme.definition.name, theme);
  }
  const names = [...Object.keys(builtIns), ...listed.keys()];
  const resolved = new Map<string, Theme>();
  const resolveNamed = (name: string, chain: string[]): Theme => {
    if (Object.hasOwn(builtIns, name)) return builtIns[name]!;
    const known = resolved.get(name);
    if (known) return known;
    const packageTheme = listed.get(name)!;
    const theme = extendedTheme(packageTheme, chain, names, resolveNamed);
    resolved.set(name, theme);
    return theme;
  };
  const find = (name: string) => (names.includes(name) ? resolveNamed(name, []) : undefined);
  return { names, find };
}

function extendedTheme(
  packageTheme: PackageTheme,
  chain: string[],
  names: string[],
  resolveNamed: (name: string, chain: string[]) => Theme,
): Theme {
  const own = ownTheme(packageTheme);
  const parent = packageTheme.definition.extends;
  if (parent === undefined) return own;
  requireParent(packageTheme, parent, chain, names);
  return extendTheme(resolveNamed(parent, [...chain, own.name]), own);
}

/** How errors name a theme: with its package when one provides it. */
export const themeLabel = (theme: Pick<Theme, 'name' | 'package'>): string =>
  theme.package ? `Theme "${theme.name}" from ${theme.package}` : `Theme "${theme.name}"`;

function ownTheme({ package: packageName, definition, cssFile }: PackageTheme): Theme {
  const { name, description, modulation = [], visualizer, effects, tracklist } = definition;
  return {
    name,
    description,
    cssFile,
    modulation,
    visualizer,
    effects,
    tracklist,
    package: packageName,
  };
}

function requireThemeName(
  { package: packageName, definition: { name } }: PackageTheme,
  builtIns: Record<string, Theme>,
  listed: Map<string, PackageTheme>,
) {
  if (name === RESERVED_THEME)
    throw new SetcastError(
      `Plugin "${packageName}" provides theme "all", a name Setcast reserves: setcast still --theme all selects every theme.`,
      'Rename the theme.',
    );
  const owner = themeOwner(name, builtIns, listed);
  if (!owner) return;
  throw new SetcastError(
    `Plugin "${packageName}" provides theme "${name}", which is already ${owner}.`,
    `Rename the package's theme, or list only one of the packages that provide "${name}". Themes: ${[...Object.keys(builtIns), ...listed.keys()].join(', ')}.`,
  );
}

function themeOwner(
  name: string,
  builtIns: Record<string, Theme>,
  listed: Map<string, PackageTheme>,
) {
  if (Object.hasOwn(builtIns, name)) return 'a built-in theme';
  const other = listed.get(name);
  return other ? `a theme of "${other.package}"` : null;
}

function requireParent(theme: PackageTheme, parent: string, chain: string[], names: string[]) {
  const { name } = theme.definition;
  const label = themeLabel({ name, package: theme.package });
  if (!names.includes(parent))
    throw new SetcastError(
      `${label} extends "${parent}", which is not a theme.`,
      `Name a built-in theme or a theme of a package listed in plugins:. Themes: ${names.join(', ')}.`,
    );
  const cycle = [...chain, name];
  if (cycle.includes(parent))
    throw new SetcastError(
      `${label} extends "${parent}", which leads back to it: ${[...cycle.slice(cycle.indexOf(parent)), parent].join(' extends ')}.`,
      `Remove one extends so the chain ends at a theme without one. Themes: ${names.join(', ')}.`,
    );
}

/**
 * A theme's stylesheet with its `url()`s inlined. A derived theme's starts with its parent's
 * stylesheet, whose `.theme-<parent>` selectors now name the derived theme.
 */
export async function themeStylesheet(theme: Theme, dependencies?: Set<string>): Promise<string> {
  const own = await loadCss(theme.cssFile, dependencies);
  if (!theme.parent) return own;
  const inherited = await themeStylesheet(theme.parent, dependencies);
  return `${retargetThemeClass(inherited, theme.parent.name, theme.name)}\n${own}`;
}

/**
 * `css` with every `.theme-<parent>` that no name character follows replaced by
 * `.theme-<child>`, strings included. Any other spelling of the parent's class is refused, because
 * it would keep matching only the parent.
 */
export function retargetThemeClass(css: string, parent: string, child: string): string {
  const name = escapeRegExp(`theme-${parent}`);
  const bare = new RegExp(`(?<![.\\w-])${name}(?![\\w-])`).exec(css);
  if (bare)
    throw new SetcastError(
      `Theme "${child}" extends "${parent}", whose stylesheet names its class as ${JSON.stringify(enclosingToken(css, bare.index, bare[0].length))}.`,
      `Setcast retargets only the class selector .theme-${parent} to .theme-${child}. Write the parent's class as .theme-${parent} in its stylesheet (see docs/theme-plugins.md#retargeting).`,
    );
  return css.replace(new RegExp(`\\.${name}(?![\\w-])`, 'g'), `.theme-${child}`);
}

/** The selector or value around a match, as far as whitespace, braces, commas and semicolons. */
function enclosingToken(css: string, index: number, length: number): string {
  const boundary = /[\s{};,]/;
  let start = index;
  let end = index + length;
  while (start > 0 && !boundary.test(css[start - 1]!) && index - start < 60) start--;
  while (end < css.length && !boundary.test(css[end]!) && end - index < 60) end++;
  return css.slice(start, end);
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
