import { z } from 'zod';
import { HISTORY_SECONDS } from '../audio/audio.ts';
import { describeValue } from '../errors.ts';
import {
  ANNOTATION_KINDS,
  SECTION_KINDS,
  type Annotation,
  type SectionKind,
} from '../mix/mix-schema.ts';
import { emptyMixState, type MixState, type Section } from '../mix/timeline.ts';
import { SECONDS_CAP } from '../stage.ts';
import { microseconds } from '../time.ts';

/** The cue kinds a live session can fire without a namespace. */
export const CUE_KINDS = ['drop', 'breakdown', 'buildup', 'rewind', 'section_end'] as const;
/** A built-in cue kind or a namespaced kind such as `vj:strobe`. */
export type CueKind = (typeof CUE_KINDS)[number] | `${string}:${string}`;

const CUE_SECTION_KINDS: readonly string[] = [...SECTION_KINDS, 'section_end'];
/** Seconds of cues a session keeps whole: the `--since-*` cap plus the renderer's lookback. */
export const CUE_WINDOW_SECONDS = SECONDS_CAP + HISTORY_SECONDS;
export const MAX_CUE_KINDS = 256;
export const MAX_CUES = 4096;
/** The serialized size of a namespaced cue's data, which a session holds and journals. */
export const MAX_CUE_DATA_BYTES = 1024;
/** A cue kind's length, which keeps a journal line and a MIDI mapping small. */
export const MAX_CUE_KIND_LENGTH = 100;

/**
 * A namespaced kind whose namespace is not a built-in annotation kind: `drop:x` reads as a drop
 * with something appended, so it is refused rather than taken as the namespace `drop`.
 */
const NAMESPACED_CUE = `(?!(?:${ANNOTATION_KINDS.join('|')}):)[^:]+:[^:]+`;
export const CUE_KIND_PATTERN = `(?:${CUE_KINDS.join('|')}|${NAMESPACED_CUE})`;
const CUE_GRAMMAR = `Use ${CUE_KINDS.join(', ')}, or a namespaced kind with two nonempty parts, <namespace>:<name>, such as vj:strobe.`;

/** What `kind` names as a cue kind, or what is wrong with it. The one classifier of cue kinds. */
export function readCueKind(kind: string): { kind: CueKind } | { problem: string } {
  if ((CUE_KINDS as readonly string[]).includes(kind)) return { kind: kind as CueKind };
  if (kind === '') return { problem: `The cue has no kind. ${CUE_GRAMMAR}` };
  if (kind.length > MAX_CUE_KIND_LENGTH)
    return {
      problem: `Cue kind "${kind.slice(0, 24)}…" has ${kind.length} characters. Keep a cue kind to ${MAX_CUE_KIND_LENGTH} characters, such as vj:strobe.`,
    };
  const parts = kind.split(':');
  if (parts.length === 1) {
    if ((ANNOTATION_KINDS as readonly string[]).includes(kind))
      return {
        problem: `"${kind}" is an annotation kind that a cue cannot carry, because it needs ${kind === 'note' ? 'text' : 'tags'}. Write it under annotations: in setcast.yaml, or use a namespaced kind such as vj:${kind}.`,
      };
    return {
      problem: `Cue kind "${kind}" is not built in. ${CUE_GRAMMAR} A kind of your own needs a namespace, as in vj:${kind}.`,
    };
  }
  if (parts.length > 2 || parts.some((part) => part === ''))
    return {
      problem: `Cue kind "${kind}" is not <namespace>:<name>. A namespaced kind has exactly two nonempty parts and one colon, as in vj:strobe.`,
    };
  if ((CUE_KINDS as readonly string[]).includes(parts[0]!))
    return {
      problem: `Cue kind "${kind}" uses the built-in kind ${parts[0]} as its namespace. Write ${parts[0]} alone for that cue, or choose a namespace of your own, as in vj:${parts[1]}.`,
    };
  if ((ANNOTATION_KINDS as readonly string[]).includes(parts[0]!))
    return {
      problem: `Cue kind "${kind}" uses the annotation kind ${parts[0]} as its namespace. Choose a namespace of your own, as in vj:${parts[1]}.`,
    };
  return { kind: kind as CueKind };
}

function cueKindError(input: unknown, label: string): string {
  if (typeof input !== 'string')
    return `${label} must be text, such as drop or vj:strobe; received ${describeValue(input)}. ${CUE_GRAMMAR}`;
  const read = readCueKind(input);
  return 'problem' in read ? read.problem : `Unknown cue kind "${input}". ${CUE_GRAMMAR}`;
}

/**
 * A cue kind as written in a journal: a built-in kind or a namespaced kind. The union keeps the
 * JSON Schema an `anyOf` of the names and the pattern. A text input fails only the pattern branch,
 * whose own message names the problem; anything else fails both and reaches the union's message.
 * The refinement adds what the pattern cannot say (the length).
 */
export function cueKindSchema(label: string) {
  const error = (issue: { input: unknown }) => cueKindError(issue.input, label);
  return z
    .union([z.enum(CUE_KINDS), z.string().regex(new RegExp(`^${NAMESPACED_CUE}$`), { error })], {
      error,
    })
    .refine((kind) => !('problem' in readCueKind(kind)), { error })
    .transform((kind) => kind as CueKind);
}

const anyJson = z.json();

/**
 * What is wrong with a namespaced cue's data, or null: it must be JSON with finite numbers, at most
 * `MAX_CUE_DATA_BYTES` serialized, without a `__proto__` key, which JSON parsing in JavaScript
 * would not keep.
 */
export function cueDataProblem(data: unknown): string | null {
  const notJson = () =>
    `Cue data must be JSON with finite numbers and no __proto__ key; received ${describeValue(data)}. Send plain JSON values.`;
  const serialized = serializedData(data);
  if (serialized === null) return notJson();
  // The size comes first: the checks below recurse, and only small data is shallow enough for them.
  const bytes = new TextEncoder().encode(serialized).length;
  if (bytes > MAX_CUE_DATA_BYTES)
    return `Cue data is ${bytes} bytes of JSON; a cue carries at most ${MAX_CUE_DATA_BYTES}. Send a smaller value, such as an id that names a larger setting.`;
  if (!anyJson.safeParse(data).success || hasProtoKey(data)) return notJson();
  return null;
}

/** `data` as JSON text, or null when it has no JSON form (a BigInt, a cycle, a function). */
function serializedData(data: unknown): string | null {
  try {
    return JSON.stringify(data) ?? null;
  } catch {
    return null;
  }
}

function hasProtoKey(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  if (Object.hasOwn(value, '__proto__')) return true;
  return Object.values(value).some(hasProtoKey);
}

/** A namespaced cue's data as written in a journal; see `cueDataProblem`. */
export const CueDataSchema = z
  .unknown()
  .superRefine((data, context) => {
    const problem = cueDataProblem(data);
    if (problem) context.addIssue({ code: 'custom', message: problem });
  })
  .transform((data) => data as CueData);
export type CueData = z.infer<typeof anyJson>;

/**
 * What is wrong with a cue a caller is about to fire, or null: its kind, and its data, which only
 * a namespaced kind may carry. The journal checks the same rules when it reads a line.
 */
export function cueProblem(kind: string, data: unknown): string | null {
  const read = readCueKind(kind);
  if ('problem' in read) return read.problem;
  if (data === undefined) return null;
  if ((CUE_KINDS as readonly string[]).includes(kind))
    return `A ${kind} cue carries no data; received ${describeValue(data)}. Only namespaced kinds such as vj:strobe carry data; fire it without data.`;
  return cueDataProblem(data);
}

/** One cue of a live session: `at` in seconds on the capture clock. */
export interface LiveCue {
  at: number;
  kind: CueKind;
  /** Optional data of a namespaced kind. */
  data?: CueData;
}

export type CueRefusal = 'kind-limit' | 'cue-limit';

/**
 * `cues` with `cue` added, after the cues no longer needed have gone (`retainCues`), or the limit
 * that refuses it. `cue` must not be earlier than the last of `cues`.
 */
export function withCue(
  cues: readonly LiveCue[],
  cue: LiveCue,
): { cues: LiveCue[] } | { refused: CueRefusal; message: string } {
  const last = cues.at(-1);
  if (last && cue.at < last.at)
    throw new RangeError(
      `withCue() received a cue at ${cue.at} s after one at ${last.at} s; add cues in capture order.`,
    );
  const kept = retainCues(withoutTiedSections([...cues, cue]), cue.at);
  if (new Set(kept.map((entry) => entry.kind)).size > MAX_CUE_KINDS)
    return {
      refused: 'kind-limit',
      message: `Cue ${cue.kind} was refused: a session holds at most ${MAX_CUE_KINDS} cue kinds. Reuse the kinds you have, or restart capture to clear them.`,
    };
  if (kept.length > MAX_CUES)
    return {
      refused: 'cue-limit',
      message: `Cue ${cue.kind} was refused: a session holds at most ${MAX_CUES} cues from the last ${CUE_WINDOW_SECONDS} seconds. Fire fewer cues; a cue leaves the count ${CUE_WINDOW_SECONDS} seconds after it unless it is the latest of its kind.`,
    };
  return { cues: kept };
}

/**
 * The cues needed to derive the mix state exactly from `now - CUE_WINDOW_SECONDS` onward: every cue
 * in that window and, from before it, the latest cue of each kind. Of cues tied at that moment only
 * the first stays, with its data and annotation id, so a burst at one moment frees its share of the
 * limit once the window passes, and an old group's annotations shrink to one. The section cue in
 * force when the window begins is the latest of its kind, so it stays. `cues` must be in capture
 * order and without tied sections.
 */
export function retainCues(cues: readonly LiveCue[], now: number): LiveCue[] {
  const start = now - CUE_WINDOW_SECONDS;
  const latest = new Map<string, LiveCue>();
  for (const cue of cues) {
    if (cue.at >= start) break;
    const held = latest.get(cue.kind);
    if (!held || microseconds(held.at) !== microseconds(cue.at)) latest.set(cue.kind, cue);
  }
  return cues.filter((cue) => cue.at >= start || latest.get(cue.kind) === cue);
}

/**
 * `entries` without each section cue that another section cue follows at the same moment: mix
 * validation rejects two section writes at one time, so live state and replay keep the last one.
 */
export function withoutTiedSections<Entry extends { at: number; kind: string }>(
  entries: readonly Entry[],
): Entry[] {
  const kept: Entry[] = [];
  let tiedSection = -1;
  for (const entry of entries) {
    const previous = kept.at(-1);
    if (!previous || microseconds(previous.at) !== microseconds(entry.at)) tiedSection = -1;
    if (CUE_SECTION_KINDS.includes(entry.kind)) {
      if (tiedSection >= 0) kept.splice(tiedSection, 1);
      tiedSection = kept.length;
    }
    kept.push(entry);
  }
  return kept;
}

/**
 * The mix state of a live frame at `timeSeconds` from the session's cues, in capture order: the
 * latest cues of each kind in mix scope and the mix section under the timeline's rules. A drop has
 * intensity 1 and no participants. Nothing is next, so `until:` sources rest, and a live session
 * has no plays, listings or duration.
 */
export function liveMixState(timeSeconds: number, cues: readonly LiveCue[]): MixState {
  const state = emptyMixState(microseconds(timeSeconds));
  const heard = withoutTiedSections(cues).filter((cue) => microseconds(cue.at) <= state.time);
  const latest = new Map<string, number>();
  let section: Section | null = null;
  let sectionFound = false;
  for (let index = heard.length - 1; index >= 0; index--) {
    const cue = heard[index]!;
    const at = microseconds(cue.at);
    if (!latest.has(cue.kind)) latest.set(cue.kind, at);
    if (!sectionFound && CUE_SECTION_KINDS.includes(cue.kind)) {
      sectionFound = true;
      if (cue.kind !== 'section_end') section = { kind: cue.kind as SectionKind, start: at };
    }
  }
  const last: Record<string, Annotation[]> = {};
  for (const [order, cue] of heard.entries()) {
    const at = microseconds(cue.at);
    if (latest.get(cue.kind) !== at) continue;
    const group = (last[cue.kind] ??= []);
    group.push(cueAnnotation(cue, at, order, group.length));
  }
  state.mixSection = section;
  state.annotations.mix.last = last;
  return state;
}

/** The annotation a cue stands for; its id names its moment, kind and place among tied cues. */
function cueAnnotation(cue: LiveCue, at: number, order: number, tie: number): Annotation {
  const stamp = { id: `$cue:${at}:${cue.kind}:${tie}`, order, at, scope: 'mix' as const };
  if (cue.kind === 'drop') return { ...stamp, kind: 'drop', intensity: 1 };
  if ((CUE_KINDS as readonly string[]).includes(cue.kind))
    return { ...stamp, kind: cue.kind as Exclude<(typeof CUE_KINDS)[number], 'drop'> };
  return { ...stamp, kind: cue.kind as `${string}:${string}`, data: cue.data ?? null };
}
