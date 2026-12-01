import { z } from 'zod';
import {
  BIN_HIGH_HZ,
  BIN_LOW_HZ,
  FEATURE_SOURCES,
  bandLevel,
  type AudioAnalyzer,
  type AudioFeatures,
  type FeatureSource,
} from './audio/audio.ts';
import {
  ANNOTATION_KINDS,
  SECTION_KINDS,
  type Annotation,
  type SectionKind,
} from './mix/mix-schema.ts';
import { describeValue } from './errors.ts';
import { clamp } from './motion.ts';
import { beatPhase } from './stage.ts';
import { toSeconds } from './time.ts';
import { CONTROL_COUNT } from './live/performance.ts';
import {
  sinceAnnotation,
  untilAnnotation,
  type MixState,
  type CurrentPlay,
} from './mix/timeline.ts';

/** Shapes a 0..1 source into a 0..1 amount before `range` maps it onto the target. */
export const CURVES = {
  linear: (amount: number) => amount,
  sqrt: (amount: number) => Math.sqrt(amount),
  pow2: (amount: number) => amount * amount,
  pow3: (amount: number) => amount * amount * amount,
  smooth: (amount: number) => amount * amount * (3 - 2 * amount),
} as const;
export type Curve = keyof typeof CURVES;

type BuiltInKind = (typeof ANNOTATION_KINDS)[number];
/** A namespaced annotation kind of the mix schema, such as `vj:strobe`. */
export type CustomKind = `${string}:${string}`;

/**
 * Event-driven sources. `since:drop` is 1 at the drop and falls to 0 over `window` seconds.
 * `until:drop` is the anticipation: it climbs to 1 as the drop approaches and releases to 0 once
 * the drop lands, where `since:drop` takes over. `in:breakdown` holds a section: it climbs to 1
 * over `window` seconds after the section starts and stays there until another section begins.
 * `in:vj:strobe` follows the spans of a namespaced kind: it climbs the same way after a span's
 * `at` and falls to 0 at its `until`.
 */
export type TimelineSource =
  | `since:${BuiltInKind | CustomKind}`
  | `until:${BuiltInKind | CustomKind}`
  | `in:${SectionKind | CustomKind}`;
/** The timeline sources on built-in kinds; namespaced kinds add `since:`, `until:` and `in:` sources. */
export const TIMELINE_SOURCES: TimelineSource[] = [
  ...ANNOTATION_KINDS.flatMap((type): TimelineSource[] => [`since:${type}`, `until:${type}`]),
  ...SECTION_KINDS.map((kind): TimelineSource => `in:${kind}`),
];

/** Tempo sources: 1 on the beat (or the bar's downbeat), falling to 0 just before the next. 0 without `bpm:`. */
export const BEAT_SOURCES = ['beat', 'bar'] as const;
export type BeatSource = (typeof BEAT_SOURCES)[number];

/** The level of the spectrum between two frequencies in Hz, such as `band:40-90`. */
export type BandSource = `band:${number}-${number}`;

/** A live control's level, 1 to 8, such as `control:1`: set from the operator panel or MIDI. */
export type ControlSource = `control:${number}`;

export type ModSource = FeatureSource | TimelineSource | BeatSource | BandSource | ControlSource;

/** What a source reads, as `parseSource` classifies it. */
export type ParsedSource =
  | { kind: 'feature'; feature: FeatureSource }
  | { kind: 'band'; low: number; high: number }
  | { kind: 'tempo'; unit: BeatSource }
  /** `since:` or `until:` on a built-in or a namespaced annotation kind. */
  | { kind: 'timeline'; direction: 'since' | 'until'; annotation: string; custom: boolean }
  /** `in:` on a section kind: held until another section begins. */
  | { kind: 'section'; section: SectionKind }
  /** `in:` on a namespaced kind: follows the annotations' spans from `at` to `until`. */
  | { kind: 'span'; annotation: CustomKind }
  /** A live control, counted from 1. */
  | { kind: 'control'; control: number };

const BUILT_IN_SOURCES = [...FEATURE_SOURCES, ...TIMELINE_SOURCES, ...BEAT_SOURCES] as [
  ModSource,
  ...ModSource[],
];
/** `since:`, `until:` or `in:` followed by a namespaced kind: two nonempty parts, one colon. */
const CUSTOM_TIMELINE_PATTERN = /^(since|until|in):([^:]+:[^:]+)$/;
/** Frequencies are digits with an optional decimal part: no sign, exponent or unit. */
const BAND_PATTERN = /^band:(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/;
const CONTROL_PATTERN = new RegExp(`^control:[1-${CONTROL_COUNT}]$`);

const KINDS = `${ANNOTATION_KINDS.join(', ')}`;
const SOURCE_GRAMMAR = `Audio: bass, mids, highs, rms, onset, or band:<low>-<high> in Hz. Timeline: since:<kind> or until:<kind>, where <kind> is ${KINDS} or a namespaced <namespace>:<name>; in:<section> (${SECTION_KINDS.join(', ')}) or in:<namespace>:<name>. Tempo: beat, bar. Live: control:<n>, n from 1 to ${CONTROL_COUNT}.`;
const BAND_GRAMMAR = `Write band:<low>-<high> with two frequencies in Hz as plain numbers (digits with an optional decimal part, no unit), ${BIN_LOW_HZ} <= low < high <= ${BIN_HIGH_HZ}, for example band:40-90.`;

/**
 * What `source` reads. The one classifier of sources: evaluation, loading warnings and renderers
 * that decide whether to analyze audio all use it. `source` must have passed `ModSourceSchema`.
 */
export function parseSource(source: string): ParsedSource {
  const parsed = readSource(source);
  if ('problem' in parsed)
    throw new TypeError(
      `parseSource() received "${source}", which is not a modulation source: ${parsed.problem} Validate routes with ModRouteSchema first.`,
    );
  return parsed;
}

/** True when the source reads the audio analyzer: a feature or a band. */
export const isAudioSource = (source: ParsedSource): boolean =>
  source.kind === 'feature' || source.kind === 'band';

/**
 * The controls that a live scene's `routes` read, control 1 first, each with the targets it
 * drives. A route that a later route with the same scope and target overrides is never evaluated,
 * and a live scene has no panels, so `scope: play` routes never read a control there; both are
 * left out. A route with `when:` reads its control while a cue holds that section.
 */
export function controlTargets(
  routes: readonly ModRoute[],
): { control: number; targets: string[] }[] {
  const effective = new Map(routes.map((route) => [`${route.scope}:${route.target}`, route]));
  const targets = new Map<number, Set<string>>();
  for (const route of effective.values()) {
    const source = parseSource(route.source);
    if (source.kind !== 'control' || route.scope === 'play') continue;
    targets.set(source.control, (targets.get(source.control) ?? new Set()).add(route.target));
  }
  return [...targets]
    .sort(([first], [second]) => first - second)
    .map(([control, driven]) => ({ control, targets: [...driven] }));
}

/** True when the route reads the audio analyzer, so a renderer has to analyze the master. */
export const readsAudio = (route: Pick<ModRoute, 'source'>): boolean =>
  isAudioSource(parseSource(route.source));

function readSource(source: string): ParsedSource | { problem: string } {
  if ((FEATURE_SOURCES as readonly string[]).includes(source))
    return { kind: 'feature', feature: source as FeatureSource };
  if ((BEAT_SOURCES as readonly string[]).includes(source))
    return { kind: 'tempo', unit: source as BeatSource };
  if (source.startsWith('band:')) return readBand(source);
  if (source.startsWith('control:')) return readControl(source);
  const [direction, ...parts] = source.split(':');
  if (direction === 'since' || direction === 'until' || direction === 'in')
    return readTimeline(source, direction, parts);
  return { problem: `Unknown source "${source}". ${SOURCE_GRAMMAR}` };
}

function readBand(source: string): ParsedSource | { problem: string } {
  const match = BAND_PATTERN.exec(source);
  if (!match) {
    const unit = /[a-z]/i.test(source.slice('band:'.length));
    const problem = unit ? 'writes a unit or letters in its frequencies' : 'is not two frequencies';
    return { problem: `Source "${source}" ${problem}. ${BAND_GRAMMAR}` };
  }
  const low = Number(match[1]);
  const high = Number(match[2]);
  if (low >= high)
    return {
      problem: `Source "${source}" has its low frequency (${low} Hz) at or above its high one (${high} Hz). Write the lower frequency first, for example band:40-90.`,
    };
  if (low < BIN_LOW_HZ || high > BIN_HIGH_HZ)
    return {
      problem: `Source "${source}" reaches outside ${BIN_LOW_HZ} to ${BIN_HIGH_HZ} Hz, the range of the spectrum bins. Keep ${BIN_LOW_HZ} <= low < high <= ${BIN_HIGH_HZ}.`,
    };
  return { kind: 'band', low, high };
}

function readControl(source: string): ParsedSource | { problem: string } {
  if (CONTROL_PATTERN.test(source))
    return { kind: 'control', control: Number(source.slice('control:'.length)) };
  return {
    problem: `Source "${source}" names no control. Write control:<n> with n a whole number from 1 to ${CONTROL_COUNT}, without leading zeros, for example control:1; control 1 is the first entry of performance.controls.`,
  };
}

function readTimeline(
  source: string,
  direction: 'since' | 'until' | 'in',
  parts: string[],
): ParsedSource | { problem: string } {
  const kind = parts.join(':');
  if (parts.length === 2 && parts.every((part) => part.length > 0)) {
    const annotation = kind as CustomKind;
    if (direction === 'in') return { kind: 'span', annotation };
    return { kind: 'timeline', direction, annotation, custom: true };
  }
  if (parts.length > 1)
    return {
      problem: `Source "${source}" names the kind "${kind}", which has ${parts.length} parts. A namespaced kind has exactly two nonempty parts, <namespace>:<name>, as in ${direction}:vj:strobe.`,
    };
  if (direction === 'in') {
    if ((SECTION_KINDS as readonly string[]).includes(kind))
      return { kind: 'section', section: kind as SectionKind };
    return {
      problem: `Source "${source}" names neither a section nor a namespaced kind. in: holds a section until another begins (${SECTION_KINDS.map((section) => `in:${section}`).join(', ')}), or follows the spans of a namespaced kind with until (in:vj:strobe).`,
    };
  }
  if ((ANNOTATION_KINDS as readonly string[]).includes(kind))
    return { kind: 'timeline', direction, annotation: kind, custom: false };
  return {
    problem: `Source "${source}" names no annotation kind. Use a built-in kind (${KINDS}) or a namespaced kind with two parts, as in ${direction}:vj:strobe.`,
  };
}

function sourceError(input: unknown): string {
  if (input === undefined) return `source is required. ${SOURCE_GRAMMAR}`;
  if (typeof input !== 'string')
    return `source must be text, such as bass or band:40-90; received ${describeValue(input)}. ${SOURCE_GRAMMAR}`;
  const parsed = readSource(input);
  return 'problem' in parsed ? parsed.problem : `Unknown source "${input}". ${SOURCE_GRAMMAR}`;
}

/**
 * A route's source: a built-in name, a timeline source on a namespaced kind, a band or a control.
 * The union keeps the JSON Schema an `anyOf` of the names and the patterns; the refinement adds
 * what a pattern cannot say (a band's order and range).
 */
export const ModSourceSchema = z
  .union(
    [
      z.enum(BUILT_IN_SOURCES),
      z.string().regex(CUSTOM_TIMELINE_PATTERN),
      z.string().regex(BAND_PATTERN),
      z.string().regex(CONTROL_PATTERN),
    ],
    { error: (issue) => sourceError(issue.input) },
  )
  .refine((source) => !('problem' in readSource(source)), {
    error: (issue) => sourceError(issue.input),
  })
  .transform((source) => source as ModSource);

export const ModRouteSchema = z.strictObject({
  scope: z
    .enum(['mix', 'play'], { error: 'Use mix for stage routes or play for per-panel routes.' })
    .default('mix'),
  source: ModSourceSchema,
  /** Exposed to CSS as `--mod-<target>`. */
  target: z
    .string({ error: 'Target must be kebab-case (e.g. bg-zoom).' })
    .regex(/^[a-z][a-z0-9-]*$/, {
      error: 'Target must be kebab-case (e.g. bg-zoom); it becomes --mod-<target> in CSS.',
    }),
  /** Output when the source is 0 and when it is 1. */
  range: z
    .tuple(
      [
        z.number({ error: 'range must be two numbers, e.g. [1, 1.06].' }),
        z.number({ error: 'range must be two numbers, e.g. [1, 1.06].' }),
      ],
      { error: 'range must be two numbers, e.g. [1, 1.06].' },
    )
    .default([0, 1]),
  curve: z
    .enum(Object.keys(CURVES) as [Curve, ...Curve[]], {
      error: `curve must be ${Object.keys(CURVES).join(', ')}.`,
    })
    .default('linear'),
  /** Smoothing window in seconds; 0 is instantaneous. Audio sources (features and bands) only. */
  smooth: z
    .number({ error: 'smooth must be from 0 to 2 seconds.' })
    .min(0, { error: 'smooth must be from 0 to 2 seconds.' })
    .max(2, { error: 'smooth must be from 0 to 2 seconds.' })
    .default(0),
  /** Seconds a `since:`, `until:` or `in:` source ramps over. Audio sources ignore it. */
  window: z
    .number({ error: 'window must be greater than 0 and no more than 60 seconds.' })
    .positive({ error: 'window must be greater than 0 seconds.' })
    .max(60, { error: 'window must be no more than 60 seconds.' })
    .default(1),
  /** Only active during this section; rests at range[0] otherwise. */
  when: z.enum(SECTION_KINDS, { error: `when must be ${SECTION_KINDS.join(', ')}.` }).optional(),
});
export type ModRoute = z.infer<typeof ModRouteSchema>;
/** A route as written: everything but `source` and `target` has a default. */
export type ModRouteInput = z.input<typeof ModRouteSchema>;

/** A modulation patch: the list a theme ships and the list `modulation:` adds to it. */
export const ModPatchSchema = z.array(ModRouteSchema);

export interface ModContext {
  time: number;
  fps: number;
  mix: MixState;
  play?: CurrentPlay;
  analyzer: AudioAnalyzer;
  /** Tempo, or null when the project states none; beat sources are 0 then. */
  bpm: number | null;
  beatOffset: number;
  /** The live controls' levels, control 1 first; a control without an entry is 0. */
  controls?: readonly number[];
}

/**
 * Resolves every route to a number. Later routes override earlier ones with the same target,
 * which is how a project's routes replace a theme's defaults; an overridden route is not evaluated.
 */
export function evaluateModulation(
  routes: readonly ModRoute[],
  context: ModContext,
): Record<string, number> {
  const byTarget = new Map(
    routes
      .filter((route) => route.scope === (context.play ? 'play' : 'mix'))
      .map((route) => [route.target, route]),
  );
  return Object.fromEntries(
    [...byTarget.values()].map((route) => [route.target, evaluateRoute(route, context)]),
  );
}

/**
 * The value of the mix route that writes `target`, evaluated in `context`, or undefined when no
 * route writes it. An effect uses it to sample its trigger at a moment other than the frame's.
 */
export function modulationAt(
  routes: readonly ModRoute[],
  target: string,
  context: ModContext,
): number | undefined {
  const route = routes.findLast((entry) => entry.scope === 'mix' && entry.target === target);
  return route ? evaluateRoute(route, context) : undefined;
}

export function evaluateRoute(route: ModRoute, context: ModContext): number {
  const [from, to] = route.range;
  const section = context.play ? context.play.section : context.mix.mixSection;
  if (route.when && section?.kind !== route.when) return from;
  const amount = clamp(sourceValue(route, context), 0, 1);
  return from + (to - from) * CURVES[route.curve](amount);
}

function sourceValue(route: ModRoute, context: ModContext): number {
  const source = parseSource(route.source);
  switch (source.kind) {
    case 'feature':
      return smoothedLevel((audio) => audio[source.feature], route.smooth, context);
    case 'band':
      return smoothedLevel(
        (audio) => bandLevel(audio.bins, source.low, source.high),
        route.smooth,
        context,
      );
    case 'tempo':
      if (!context.bpm) return 0;
      return 1 - beatPhase(context.time, context.bpm, context.beatOffset)[source.unit];
    case 'timeline':
      return timelineRamp(source.direction, source.annotation, route.window, context);
    case 'section':
      return sectionRamp(source.section, route.window, context);
    case 'span':
      return spanRamp(source.annotation, route.window, context);
    case 'control':
      return context.controls?.[source.control - 1] ?? 0;
  }
}

/**
 * `since:` falls from 1 at the latest annotation; `until:` climbs to 1 before the next and is 0 on
 * the moment one lands, even when another follows within `window`.
 */
function timelineRamp(
  direction: 'since' | 'until',
  kind: string,
  window: number,
  context: ModContext,
): number {
  const landing = annotationDistance('since', kind, context) === 0;
  if (direction === 'until' && landing) return 0;
  return 1 - annotationDistance(direction, kind, context) / window;
}

/** Seconds since the latest or until the next annotation of `kind`; Infinity without one. */
function annotationDistance(
  direction: 'since' | 'until',
  kind: string,
  { mix, play }: ModContext,
): number {
  const scope = play ? { play: play.play.id } : undefined;
  return direction === 'since'
    ? sinceAnnotation(mix, kind, scope, play?.run)
    : untilAnnotation(mix, kind, scope, play?.run);
}

/** 0 outside the section, rising to 1 over `window` seconds after it starts. */
function sectionRamp(kind: SectionKind, window: number, context: ModContext): number {
  const section = context.play ? context.play.section : context.mix.mixSection;
  if (section?.kind !== kind) return 0;
  return toSeconds(context.mix.time - section.start) / window;
}

/** 0 outside every span of `kind`, rising to 1 over `window` seconds after the active span's `at`. */
function spanRamp(kind: CustomKind, window: number, context: ModContext): number {
  const span = activeSpan(kind, context);
  if (!span) return 0;
  return toSeconds(context.mix.time - span.at) / window;
}

/**
 * The active span of `kind` in the route's scope that started first. A play route reads spans
 * scoped to its play that started within its current run, as play sections do.
 */
function activeSpan(kind: CustomKind, { mix, play }: ModContext): Annotation | undefined {
  const inScope = (annotation: Annotation) =>
    play
      ? annotation.scope !== 'mix' &&
        annotation.scope.plays.includes(play.play.id) &&
        annotation.at >= play.run.from
      : annotation.scope === 'mix';
  const spans = mix.activeAnnotations.filter(
    (annotation) => annotation.kind === kind && inScope(annotation),
  );
  return spans.reduce<Annotation | undefined>(
    (first, span) =>
      !first || span.at < first.at || (span.at === first.at && span.order < first.order)
        ? span
        : first,
    undefined,
  );
}

/** Frame-independent smoothing of one audio feature; see `smoothedLevel`. */
export function smoothedFeature(
  source: FeatureSource,
  seconds: number,
  context: Pick<ModContext, 'time' | 'fps' | 'analyzer'>,
): number {
  return smoothedLevel((audio) => audio[source], seconds, context);
}

/** Frame-independent smoothing: a recency-weighted average of `read` over the trailing window. */
export function smoothedLevel(
  read: (audio: AudioFeatures) => number,
  seconds: number,
  { time, analyzer }: Pick<ModContext, 'time' | 'fps' | 'analyzer'>,
): number {
  if (seconds <= 0) return read(analyzer.featuresAt(time));

  const sampleCount = Math.min(8, Math.max(2, Math.ceil(seconds * 30)));
  let weightedSum = 0;
  let totalWeight = 0;
  for (let i = 0; i < sampleCount; i++) {
    const sampleTime = time - (seconds * i) / (sampleCount - 1);
    const weight = sampleCount - i;
    weightedSum += weight * read(analyzer.featuresAt(Math.max(0, sampleTime)));
    totalWeight += weight;
  }
  return weightedSum / totalWeight;
}

/** CSS custom properties for a modulation result: `{ '--mod-bg-zoom': '1.04' }`. */
export const modulationVars = (values: Record<string, number>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(values).map(([target, value]) => [`--mod-${target}`, String(round(value))]),
  );

const round = (value: number) => Math.round(value * 10000) / 10000;
