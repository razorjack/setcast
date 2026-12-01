import { readFile } from 'node:fs/promises';
import { basename, dirname, extname, resolve } from 'node:path';
import { SetcastError } from '../errors.ts';

const MIME: Record<string, string> = {
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

/**
 * A comment, a `url()` or a string, whichever starts first, so a `url(` inside a comment or a
 * string such as `content: "url(x)"` is not a reference. Groups: url quote, quoted url, bare url.
 */
const TOKEN_RE =
  /\/\*[\s\S]*?\*\/|url\(\s*(?:(['"])(.*?)\1|([^)'"]*?))\s*\)|(["'])(?:\\[\s\S]|(?!\4)[^\\\n])*\4/gi;
/** A scheme, a protocol-relative or absolute path, or a fragment: nothing on disk to inline. */
const ELSEWHERE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i;

const urlValue = (quoted?: string, bare?: string): string => (quoted ?? bare ?? '').trim();

/** Reads a stylesheet and inlines relative `url()` references as data URIs, so the CSS is self-contained. */
export async function loadCss(file: string, dependencies?: Set<string>): Promise<string> {
  dependencies?.add(file);
  const css = await readFile(file, 'utf8');
  const dir = dirname(file);

  const inlined = new Map<string, string>();
  for (const reference of localReferences(css)) {
    const asset = resolve(dir, stripQuery(reference));
    dependencies?.add(asset);
    try {
      const fragment = reference.includes('#') ? reference.slice(reference.indexOf('#')) : '';
      inlined.set(reference, (await dataUri(asset)) + fragment);
    } catch (cause) {
      if (!isEnoent(cause)) throw cause;
      throw new SetcastError(
        `${basename(file)} references ${reference}, which does not exist`,
        `url() paths are relative to the stylesheet. Expected it at ${asset}.`,
        { cause },
      );
    }
  }

  return css.replace(TOKEN_RE, (match, _quote, quoted?: string, bare?: string) => {
    if (quoted === undefined && bare === undefined) return match;
    const uri = inlined.get(urlValue(quoted, bare));
    return uri ? `url("${uri}")` : match;
  });
}

/** The files a stylesheet's relative `url()` references name, as `loadCss` would inline them. */
export function cssAssets(file: string, css: string): { reference: string; path: string }[] {
  return [...localReferences(css)].map((reference) => ({
    reference,
    path: resolve(dirname(file), stripQuery(reference)),
  }));
}

/** Each distinct `url()` that names a file next to the stylesheet, outside comments and strings. */
function localReferences(css: string): Set<string> {
  const urls = [...css.matchAll(TOKEN_RE)].filter((match) => match[2] ?? match[3]);
  const references = urls.map((match) => urlValue(match[2], match[3]));
  return new Set(references.filter((reference) => !ELSEWHERE.test(reference)));
}

async function dataUri(path: string): Promise<string> {
  const mime = MIME[extname(path).toLowerCase()] ?? 'application/octet-stream';
  const bytes = await readFile(path);
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

/** Query strings and fragments are not part of the file's path on disk. */
const stripQuery = (reference: string) => reference.replace(/[?#].*$/, '');

const isEnoent = (error: unknown): error is NodeJS.ErrnoException =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT';
