import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { isAlias, isSeq, parseDocument, type Document } from 'yaml';
import type { DraftAnnotation } from '../audio/analysis.ts';
import { ProjectConfigSchema, type ProjectConfig } from '../config.ts';
import { ConfigError, zodIssues } from '../errors.ts';
import { compileMix } from '../mix/mix.ts';
import { formatTimecode, toSeconds } from '../time.ts';
import { missingConfig, parseConfigYaml, readConfigText, reportedAgainst } from './project.ts';
import { CONFIG_FILE, requireConfigName } from '../config-file.ts';

/** A drafted annotation this close to one of the same kind already written is the same one. */
export const SAME_ANNOTATION_SECONDS = 2;

/** What an analysis drafted: annotations at detected times, and the tempo when one is steady. */
export interface AnnotationDraft {
  annotations: readonly DraftAnnotation[];
  bpm: number | null;
  /** The first beat in seconds, written beside `bpm`. */
  beatOffset: number | null;
}

/** What merging a draft adds to a configuration. */
export interface DraftChanges {
  /** The drafted annotations without a written mix annotation of their kind within 2 s. */
  annotations: DraftAnnotation[];
  /** The tempo rounded to 0.1 BPM, or null when the configuration already states `bpm`. */
  bpm: number | null;
  beatOffset: number | null;
}

/** The part of `draft` that `config` does not already state. */
export function draftChanges(
  config: Pick<ProjectConfig, 'annotations' | 'bpm'>,
  draft: AnnotationDraft,
): DraftChanges {
  const isNew = (drafted: DraftAnnotation) =>
    !config.annotations.some(
      (annotation) =>
        annotation.scope === 'mix' &&
        annotation.kind === drafted.kind &&
        Math.abs(toSeconds(annotation.at) - drafted.at) < SAME_ANNOTATION_SECONDS,
    );
  return {
    annotations: draft.annotations.filter(isNew),
    bpm: newTempo(config.bpm, draft.bpm),
    beatOffset: draft.beatOffset,
  };
}

const newTempo = (stated: number | undefined, detected: number | null): number | null => {
  if (stated !== undefined || !detected) return null;
  return Math.round(detected * 10) / 10;
};

/** A drafted annotation as a configuration writes it. */
export function draftAnnotationEntry(annotation: DraftAnnotation): Record<string, string | number> {
  const entry: Record<string, string | number> = {
    kind: annotation.kind,
    at: formatTimecode(annotation.at),
  };
  if (annotation.kind === 'drop') entry.intensity = annotation.intensity;
  return entry;
}

export interface MergeDraftOptions {
  /** The configuration file in the project directory to write (default `setcast.yaml`). */
  configFile?: string;
  /** The recording's duration, against which the merged timeline is validated before writing. */
  durationSeconds: number;
}

/**
 * Merges a draft into a configuration file, as `setcast analyze --write` does: drafted annotations
 * are appended to `annotations:` unless one of the same kind is written within 2 s, and `bpm` with
 * `beatOffset` are set only when the file has no `bpm`. Nothing else in the file is rewritten.
 * The merged timeline is validated first; the file is written only when something changes.
 */
export async function mergeDraftAnnotations(
  projectDir: string,
  draft: AnnotationDraft,
  { configFile = CONFIG_FILE, durationSeconds }: MergeDraftOptions,
): Promise<{ file: string; changes: DraftChanges }> {
  const name = requireConfigName(configFile);
  const file = join(resolve(projectDir), name);
  const document = parseDocument(await readWritableConfig(projectDir, name));
  const changes = draftChanges(parsedConfig(document, name), draft);
  if (changes.annotations.length === 0 && !changes.bpm) return { file, changes };

  if (changes.bpm) {
    document.set('bpm', changes.bpm);
    if (!document.has('beatOffset')) document.set('beatOffset', changes.beatOffset);
  }
  appendAnnotations(document, changes.annotations);
  try {
    compileMix(parsedConfig(document, name), durationSeconds);
  } catch (error) {
    throw reportedAgainst(error, name);
  }
  // padding off so rewriting one block does not reformat `[1, 1.06]` elsewhere in the file
  await writeFile(file, document.toString({ flowCollectionPadding: false }));
  return { file, changes };
}

async function readWritableConfig(projectDir: string, name: string): Promise<string> {
  const root = resolve(projectDir);
  const text = await readConfigText(root, name);
  if (text === null) throw missingConfig(root, name);
  parseConfigYaml(text, name);
  return text;
}

function parsedConfig(document: Document, name: string): ProjectConfig {
  const parsed = ProjectConfigSchema.safeParse(document.toJS() ?? {});
  if (!parsed.success) throw new ConfigError(name, zodIssues(parsed.error));
  return parsed.data;
}

/** Adds to the `annotations:` the user already wrote, so nothing of theirs is rewritten. */
function appendAnnotations(document: Document, annotations: DraftAnnotation[]): void {
  if (annotations.length === 0) return;
  const existing = writtenAnnotations(document);
  if (isSeq(existing)) {
    existing.flow = false;
    for (const annotation of annotations)
      existing.add(document.createNode(draftAnnotationEntry(annotation)));
    return;
  }
  document.set('annotations', annotations.map(draftAnnotationEntry));
}

/**
 * The `annotations:` sequence to append to. An alias (`annotations: *shared`) is replaced by the
 * values it names, written out without anchors or aliases, so appending neither drops the written
 * entries nor moves an anchor that other keys refer to.
 */
function writtenAnnotations(document: Document): unknown {
  const written = document.get('annotations', true);
  if (!isAlias(written)) return written;
  const values: unknown = written.resolve(document)?.toJS(document);
  if (!Array.isArray(values)) return written;
  const copy = document.createNode(values, { aliasDuplicateObjects: false });
  document.set('annotations', copy);
  return copy;
}
