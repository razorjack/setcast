import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  toSeconds,
  formatTime,
  formatTimecode,
  importers,
  importPlays,
  recognizes,
  ConfigError,
  SetcastError,
  ProjectConfigSchema,
  zodIssues,
  compileMix,
  type ImportedPlay,
  type ImportSource,
  type ListedImporter,
} from '@setcast/core';
import { CONFIG_FILE, loadImporters } from '@setcast/core/node';
import { parseDocument, stringify, type Document } from 'yaml';
import { load } from '../project.ts';
import { CONFIG_OPTION, parseCommandArgs, parseConfigFlag } from '../args.ts';
import { bold, dim, highlightYaml, intro, log, outro, formatPath, steel } from '../ui.ts';

export const help = `setcast import <tracklist.txt> [--format plain] [--write] [--config file.yaml] [dir]

Parses a tracklist into Setcast tracks and prints them as YAML.
  --write   replace the plays: section of the configuration in <dir> (default: current directory)
  --format  importer to use (default: the first that recognizes the file). Built in:
            ${importers.names().join(', ')}; the importers of the packages in the configuration's
            plugins: are offered too, and tried first
  --config  a YAML file in <dir>, by name only, to read and write instead of setcast.yaml; unlike
            an absent setcast.yaml, which offers the built-in importers only, it must exist`;

interface ImportOptions {
  file: string;
  dir: string;
  format: string | undefined;
  write: boolean;
  configFile: string | undefined;
}

export async function run(argv: string[]): Promise<void> {
  const options = parseOptions(argv);

  intro('import');
  const candidates = await loadImporters(options.dir, { configFile: options.configFile });
  const source = await readTracklist(options.file);
  const listed = selectImporter(source, candidates, options.format);
  const tracks = importPlays(listed, source);
  requireTracks(tracks, options.file);

  showTracks(tracks, listed);

  if (!options.write) {
    printDraft(tracks, options.file, options.configFile ?? CONFIG_FILE);
    return;
  }

  const path = await replaceTracks(options, tracks);
  outro(`Wrote ${tracks.length} tracks to ${formatPath(path)}`);
}

export function requireTracks(tracks: ImportedPlay[], file: string): void {
  if (tracks.length > 0) return;
  throw new SetcastError(
    `No tracks found in ${file}`,
    'Lines should start with a timecode, e.g. "03:45 Artist - Title".',
  );
}

function parseOptions(argv: string[]): ImportOptions {
  const { values, positionals } = parseCommandArgs(
    argv,
    { write: { type: 'boolean' }, format: { type: 'string' }, ...CONFIG_OPTION },
    help,
  );
  const [file, dir = '.'] = positionals;
  if (!file) throw new SetcastError('Missing tracklist file', help);
  return {
    file,
    dir,
    format: values.format,
    write: values.write ?? false,
    configFile: parseConfigFlag(values.config),
  };
}

export async function readTracklist(file: string): Promise<ImportSource> {
  try {
    const bytes = new Uint8Array(await readFile(file));
    return { path: file, bytes, text: new TextDecoder().decode(bytes) };
  } catch (cause) {
    if (!isEnoent(cause)) throw cause;
    throw new SetcastError(
      `Cannot read ${file}`,
      'Pass a path to a text file with one track per line.',
      { cause },
    );
  }
}

/** The importer `--format` names, or the first candidate that recognizes the file. */
function selectImporter(
  source: ImportSource,
  candidates: ListedImporter[],
  format: string | undefined,
): ListedImporter {
  const names = candidates.map((listed) => listed.importer.name).join(', ');
  if (format) {
    const named = candidates.find((listed) => listed.importer.name === format);
    if (named) return named;
    throw new SetcastError(`Unknown importer "${format}" in --format.`, `Importers: ${names}.`);
  }

  const recognized = candidates.find((listed) => recognizes(listed, source));
  if (recognized) return recognized;

  throw new SetcastError(
    `No importer recognizes ${source.path}`,
    `Plain tracklists need lines that start with a timecode, e.g. "03:45 Artist - Title". Choose an importer with --format; importers: ${names}.`,
  );
}

function showTracks(tracks: ImportedPlay[], { importer, package: from }: ListedImporter): void {
  const origin = from ? ` from ${from}` : '';
  log.info(`${bold(String(tracks.length))} tracks via ${steel(importer.name)} importer${origin}`);
  log.message(tracks.map(trackLine));
}

const trackLine = (track: ImportedPlay) => {
  const time = dim(formatTime(track.at).padStart(7));
  const label = track.label ? dim(`  [${track.label}]`) : '';
  const artist = track.artist ? `${track.artist} ${dim('-')} ` : '';
  return `${time}  ${artist}${track.title}${label}`;
};

function printDraft(tracks: ImportedPlay[], file: string, configFile: string): void {
  process.stdout.write(
    `\n${highlightYaml(stringify({ sources: { 'imported-tracklist': importSource(file) }, plays: tracks.map((track) => ({ ...toYaml(track), evidence: ['imported-tracklist'] })) }))}`,
  );
  outro(`Add the block above to ${configFile}, or re-run with --write.`);
}

/** Swaps the `plays:` block, leaving every other key of the file as the user wrote it. */
async function replaceTracks(
  { dir, file, configFile = CONFIG_FILE }: ImportOptions,
  tracks: ImportedPlay[],
): Promise<string> {
  const path = join(resolve(dir), configFile);
  const doc = parseDocument(await readProjectConfig(dir, configFile));
  const loaded = await load(dir, { configFile });
  const sources = loaded.config.sources;
  let source = 'imported-tracklist';
  for (let suffix = 2; source in sources; suffix++) source = `imported-tracklist-${suffix}`;
  doc.setIn(['sources', source], importSource(file));
  doc.set(
    'plays',
    tracks.map((track) => ({ ...toYaml(track), evidence: [source] })),
  );
  requireValidPlays(doc, configFile, toSeconds(loaded.project.mix.duration));
  // padding off so rewriting one block does not reformat `[1, 1.06]` elsewhere in the file
  await writeFile(path, doc.toString({ flowCollectionPadding: false }));
  return path;
}

/** The new plays checked against the recording, with issues reported against the written file. */
function requireValidPlays(doc: Document, configFile: string, durationSeconds: number): void {
  const parsed = ProjectConfigSchema.safeParse(doc.toJS());
  if (!parsed.success) throw new ConfigError(configFile, zodIssues(parsed.error));
  try {
    compileMix(parsed.data, durationSeconds);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    throw new ConfigError(configFile, error.issues);
  }
}

async function readProjectConfig(dir: string, configFile: string): Promise<string> {
  try {
    return await readFile(join(resolve(dir), configFile), 'utf8');
  } catch (cause) {
    if (!isEnoent(cause)) throw cause;
    throw new SetcastError(
      `No ${configFile} found in ${resolve(dir)}`,
      'Create it first (`setcast init` scaffolds setcast.yaml), or drop --write to print the tracks instead.',
      { cause },
    );
  }
}

const isEnoent = (error: unknown): error is NodeJS.ErrnoException =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT';

function toYaml(track: ImportedPlay): Record<string, string> {
  const entry: Record<string, string> = {
    at: formatTimecode(track.at),
    title: track.title,
  };
  if (track.label) entry.label = track.label;
  if (track.artist) entry.artist = track.artist;
  return entry;
}

const importSource = (file: string) => ({
  title: `Imported tracklist: ${file}`,
  note: 'Editorial timestamps imported from a tracklist; fallback participation is inferred, not measured.',
});
