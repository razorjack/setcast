import { z } from 'zod';
import { SetcastError, describeValue, errorMessage, zodIssues } from '../errors.ts';

export type ImportedPlay = { at: number; title: string; artist?: string; label?: string };

/** A tracklist file as an importer reads it. */
export interface ImportSource {
  /** The path as the user gave it. */
  path: string;
  bytes: Uint8Array;
  /** The bytes decoded as UTF-8. */
  text: string;
}

export interface Importer {
  name: string;
  /** One line on the format, shown in `setcast import --help`. */
  description?: string;
  /** Quick sniff: does this file look like this importer's format? */
  test(source: ImportSource): boolean;
  parse(source: ImportSource): ImportedPlay[];
}

/** An importer with the plugin package that provides it, or null for a built-in. */
export interface ListedImporter {
  importer: Importer;
  package: string | null;
}

/** Whether the importer recognizes `source`. */
export function recognizes(listed: ListedImporter, source: ImportSource): boolean {
  const recognized: unknown = attributed(listed, source, () => listed.importer.test(source));
  if (typeof recognized === 'boolean') return recognized;
  throw new TypeError(
    `${importerLabel(listed)} returned ${describeValue(recognized)} from test for ${source.path}; test must return true or false.`,
  );
}

/**
 * The rows the importer reads from `source`, checked before anything prints or writes them. Rows of
 * the wrong shape are a bug in the importer, so they throw a `TypeError` that keeps its stack.
 */
export function importPlays(listed: ListedImporter, source: ImportSource): ImportedPlay[] {
  const rows = attributed(listed, source, () => listed.importer.parse(source));
  const parsed = RowsSchema.safeParse(rows);
  if (parsed.success) return parsed.data;
  const issue = zodIssues(parsed.error)[0]!;
  const row = /^\[(\d+)\]\.?(.*)$/.exec(issue.path);
  const where = row ? `row ${row[1]}${row[2] ? `, field ${row[2]}` : ''}: ` : '';
  throw new TypeError(
    `${importerLabel(listed)} returned an invalid ${row ? 'row' : 'result'} for ${source.path}: ${where}${issue.message} parse must return a list of rows { at, title, artist?, label? }, with at in seconds from the start of the mix (see docs/plugins.md#importers).`,
  );
}

/**
 * A package importer's failure, in Setcast's terms with the original as `cause`; a built-in's, and
 * any `SetcastError`, unchanged.
 */
function attributed<T>(listed: ListedImporter, source: ImportSource, run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof SetcastError || listed.package === null) throw error;
    throw new SetcastError(
      `${importerLabel(listed)} failed on ${source.path}: ${errorMessage(error)}`,
      'The error comes from the plugin package. Check that the file is in the format the importer reads, choose another importer with --format, or report the failure to the package author.',
      { cause: error },
    );
  }
}

const importerLabel = ({ importer, package: from }: ListedImporter) =>
  from ? `Importer "${importer.name}" from ${from}` : `Importer "${importer.name}"`;

/** The mix stores times as safe integer microseconds. */
const MAX_SECONDS = Math.floor(Number.MAX_SAFE_INTEGER / 1_000_000);

const optionalText = (key: string) =>
  z
    .string({ error: (issue) => `${key} must be text; received ${describeValue(issue.input)}.` })
    .optional();

const RowSchema = z.strictObject(
  {
    at: z
      .number({
        error: (issue) =>
          `at must be a finite number of seconds; received ${describeValue(issue.input)}.`,
      })
      .min(0, {
        error: (issue) => `at must be at least 0; received ${describeValue(issue.input)}.`,
      })
      .max(MAX_SECONDS, {
        error: (issue) =>
          `at must be at most ${MAX_SECONDS} seconds; received ${describeValue(issue.input)}.`,
      }),
    title: z
      .string({
        error: (issue) => `title must be nonempty text; received ${describeValue(issue.input)}.`,
      })
      .min(1, { error: 'title must be nonempty text; received "".' }),
    artist: optionalText('artist'),
    label: optionalText('label'),
  },
  {
    error: (issue) => {
      if (issue.code === 'unrecognized_keys')
        return `unknown key "${issue.keys[0]}" (received ${describeValue((issue.input as Record<string, unknown>)[issue.keys[0]!])}). A row takes: at, title, artist, label.`;
      if (issue.code === 'invalid_type')
        return `a row must be an object such as { at: 0, title: "Stigma" }; received ${describeValue(issue.input)}.`;
      return undefined;
    },
  },
);

const RowsSchema = z.array(RowSchema, {
  error: (issue) =>
    issue.code === 'invalid_type'
      ? `expected a list of rows; received ${describeValue(issue.input)}.`
      : undefined,
});
