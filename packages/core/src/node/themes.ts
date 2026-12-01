import { SetcastError } from '../errors.ts';
import type { Theme } from '../theme.ts';
import { loadCss } from './css.ts';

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
