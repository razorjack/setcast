/**
 * Seeded randomness and burst timing for effects. Every value is a pure function of integers
 * derived from frame time, so a still equals the same frame in playback and every render tab
 * draws the same pixels.
 */

import { microseconds } from './time.ts';

/** A 32-bit integer finalizer (lowbias32): every input bit affects every output bit. */
function mix32(value: number): number {
  let mixed = value >>> 0;
  mixed ^= mixed >>> 16;
  mixed = Math.imul(mixed, 0x7feb352d);
  mixed ^= mixed >>> 15;
  mixed = Math.imul(mixed, 0x846ca68b);
  mixed ^= mixed >>> 16;
  return mixed >>> 0;
}

/** An unsigned 32-bit hash of whole numbers, such as a seed, a time slot and a salt. */
export function hash(...values: number[]): number {
  let state = 0x9e3779b9;
  for (const value of values) state = mix32(state ^ mix32(Math.trunc(value)));
  return state;
}

/** A number in [0, 1) for whole-number inputs, the same wherever it is computed. */
export const random = (...values: number[]): number => hash(...values) / 0x1_0000_0000;

/** A whole number in [low, high] for whole-number inputs. */
export const randomInt = (low: number, high: number, ...values: number[]): number =>
  low + Math.floor(random(...values) * (high - low + 1));

/**
 * The index of the slot that `time` falls in when each second holds `rate` slots. The small
 * tolerance keeps `frame / fps * rate` on the slot it reaches exactly despite rounding.
 */
export const slotAt = (time: number, rate: number): number => Math.floor(time * rate + 1e-6);

/** Seconds per glitch slot. */
export const BURST_SLOT_SECONDS = 0.2;
/** How long an onset burst holds its one pattern, from the start of its slot. */
export const ONSET_BURST_SECONDS = 0.1;
/** Any two burst starts are at least this far apart, so no second holds more than two. */
export const BURST_SPACING_SECONDS = 0.6;

/**
 * Whether `slot` starts a burst: its trigger fires and the two slots before it did not. Bursts
 * that start this way are at least three slots (0.6 s) apart, whatever the trigger does.
 */
export const startsBurst = (slot: number, fires: (slot: number) => boolean): boolean =>
  fires(slot) && !fires(slot - 1) && !fires(slot - 2);

/**
 * The events, sorted by `at` in seconds with the preferred one first among equal times, that
 * start at least `spacing` seconds after the event before them. An event dropped for crowding
 * still crowds the next one, so a dense train of events keeps only its first.
 */
export function spacedEvents<Event extends { at: number }>(
  events: readonly Event[],
  spacing: number,
): Event[] {
  const gap = microseconds(spacing);
  return events.filter(
    (event, index) =>
      index === 0 || microseconds(event.at) - microseconds(events[index - 1]!.at) >= gap,
  );
}

/** A horizontal band of rows moved sideways by whole pixels. */
export interface TornRow {
  y: number;
  height: number;
  dx: number;
}

/**
 * `count` bands of rows for a pattern `id`, inside a frame `height` pixels tall, each moved by up
 * to `reach` pixels either way. Bands are at least 2 pixels tall and never wider than a tenth of
 * the frame.
 */
export function tornRows(id: number, count: number, height: number, reach: number): TornRow[] {
  const rows: TornRow[] = [];
  const tallest = Math.max(2, Math.round(height / 10));
  for (let index = 0; index < count; index++) {
    const bandHeight = randomInt(2, tallest, id, index, 1);
    const y = randomInt(0, Math.max(0, height - bandHeight), id, index, 2);
    const direction = random(id, index, 3) < 0.5 ? -1 : 1;
    const dx = direction * Math.max(1, Math.round(reach * (0.3 + 0.7 * random(id, index, 4))));
    rows.push({ y, height: bandHeight, dx });
  }
  return rows;
}

/**
 * How far a rolling picture has moved down, in whole pixels within one frame `height`. `turns`
 * counts frame heights travelled, so the picture wraps rather than leaving.
 */
export const rollOffset = (turns: number, height: number): number => {
  const offset = Math.round((((turns % 1) + 1) % 1) * height);
  return offset === height ? 0 : offset;
};
