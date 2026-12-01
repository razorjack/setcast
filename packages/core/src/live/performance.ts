import { z } from 'zod';
import type { AudioAnalyzer, AudioFeatures } from '../audio/audio.ts';
import { describeValue } from '../errors.ts';

const level = (name: string, maximum: number) => {
  const error = `performance.${name} must be a number from 0 to ${maximum}.`;
  return z.number({ error }).min(0, { error }).max(maximum, { error });
};
/** Live controls 1 to 8, read by `control:<n>` route sources. */
export const CONTROL_COUNT = 8;
const controlError = (issue: { input?: unknown }) =>
  `Each performance.controls entry must be a number from 0 to 1, the level of one control; received ${describeValue(issue.input)}. Write controls as a list such as [0.5, 0, 1], control 1 first.`;
const controlsError = (issue: { input?: unknown }) =>
  `performance.controls must be a list of up to ${CONTROL_COUNT} numbers from 0 to 1, control 1 first, such as [0.5, 0, 1]; received ${describeValue(issue.input)}. A control without an entry is 0.`;
const ControlsSchema = z
  .array(
    z
      .number({ error: controlError })
      .min(0, { error: controlError })
      .max(1, { error: controlError }),
    {
      error: controlsError,
    },
  )
  .max(CONTROL_COUNT, {
    error: (issue) =>
      `performance.controls has ${(issue.input as unknown[]).length} entries, more than ${CONTROL_COUNT}. Controls run from 1 to ${CONTROL_COUNT}; remove the entries after the eighth.`,
  });
export const PerformanceSchema = z.strictObject(
  {
    intensity: level('intensity', 2).default(1),
    brightness: level('brightness', 1).default(1),
    controls: ControlsSchema.optional(),
  },
  {
    error: `performance accepts intensity (0 to 2), brightness (0 to 1) and controls (up to ${CONTROL_COUNT} levels from 0 to 1).`,
  },
);
export type PerformanceState = z.infer<typeof PerformanceSchema>;
export const DEFAULT_PERFORMANCE: PerformanceState = { intensity: 1, brightness: 1 };
const durationError = 'Performance duration must be seconds from 0 to 30.';
export const PerformanceRampSchema = z.strictObject(
  {
    from: PerformanceSchema,
    to: PerformanceSchema,
    duration: z
      .number({ error: durationError })
      .min(0, { error: durationError })
      .max(30, { error: durationError }),
  },
  { error: 'A performance ramp accepts from, to and duration.' },
);
export const PerformanceEventSchema = PerformanceRampSchema.extend({
  at: z
    .number({ error: 'Performance at must be nonnegative seconds.' })
    .nonnegative({ error: 'Performance at must be nonnegative seconds.' }),
});
export const AutomationSchema = z
  .array(PerformanceEventSchema, {
    error: 'automation must be a list of performance ramps with at, from, to and duration.',
  })
  .refine(
    (events) => events.every((event, index) => index === 0 || event.at >= events[index - 1]!.at),
    {
      error: 'automation entries must be ordered by at. Equal times use the last entry.',
    },
  );
export type PerformanceEvent = z.infer<typeof PerformanceEventSchema>;

export function rampAt(event: PerformanceEvent, time: number): PerformanceState {
  const progress =
    event.duration === 0 ? 1 : Math.max(0, Math.min(1, (time - event.at) / event.duration));
  const between = (from: number, to: number) => from + (to - from) * progress;
  const levels = {
    intensity: between(event.from.intensity, event.to.intensity),
    brightness: between(event.from.brightness, event.to.brightness),
  };
  const { from, to } = event;
  if (!from.controls && !to.controls) return levels;
  const count = Math.max(from.controls?.length ?? 0, to.controls?.length ?? 0);
  const controls = Array.from({ length: count }, (_, index) =>
    between(controlLevel(from, index + 1), controlLevel(to, index + 1)),
  );
  return { ...levels, controls };
}

/** The level of control `control` (1 to 8); a control without an entry is 0. */
export const controlLevel = (state: PerformanceState, control: number): number =>
  state.controls?.[control - 1] ?? 0;

/** `controls` with `control` (1 to 8) set to `level`, padding the controls before it with 0. */
export function withControl(
  controls: readonly number[] | undefined,
  control: number,
  level: number,
): number[] {
  const count = Math.max(controls?.length ?? 0, control);
  return Array.from({ length: count }, (_, index) =>
    index === control - 1 ? level : (controls?.[index] ?? 0),
  );
}

export function performanceAt(
  initial: PerformanceState,
  events: readonly PerformanceEvent[],
  time: number,
) {
  let low = 0;
  let high = events.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (events[middle]!.at <= time) low = middle + 1;
    else high = middle;
  }
  const event = events[low - 1];
  return event ? rampAt(event, time) : initial;
}

/** Visual sensitivity only: input PCM and the recorded master remain unchanged. */
export function performanceAnalyzer(analyzer: AudioAnalyzer, intensity: number): AudioAnalyzer {
  if (intensity === 1) return analyzer;
  return { featuresAt: (time) => scaleFeatures(analyzer.featuresAt(time), intensity) };
}

function scaleFeatures(audio: AudioFeatures, intensity: number): AudioFeatures {
  const scale = (value: number) => Math.min(1, value * intensity);
  return {
    bass: scale(audio.bass),
    mids: scale(audio.mids),
    highs: scale(audio.highs),
    rms: scale(audio.rms),
    onset: scale(audio.onset),
    bins: audio.bins.map(scale),
    wave: {
      left: audio.wave.left.map((value) => Math.max(-1, scale(value))),
      right: audio.wave.right.map((value) => Math.max(-1, scale(value))),
    },
  };
}

export function nextBar(time: number, bpm: number | null, offset: number): number {
  if (!bpm) return time;
  const bar = 240 / bpm;
  return offset + Math.ceil((time - offset) / bar - 1e-9) * bar;
}
