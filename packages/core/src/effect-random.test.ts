import { describe, expect, test } from 'vite-plus/test';
import {
  hash,
  random,
  rollOffset,
  slotAt,
  spacedEvents,
  startsBurst,
  tornRows,
  BURST_SLOT_SECONDS,
} from './effect-random.ts';

describe('hash', () => {
  test('is a stable unsigned 32-bit function of its inputs', () => {
    expect(hash(1, 2, 3)).toBe(hash(1, 2, 3));
    expect(hash(1, 2, 3)).not.toBe(hash(3, 2, 1));
    expect(hash(4294967295, 0)).toBeGreaterThanOrEqual(0);
    expect(hash(4294967295, 0)).toBeLessThan(2 ** 32);
  });

  test('random spreads evenly over [0, 1)', () => {
    const buckets = Array.from({ length: 10 }, () => 0);
    for (let slot = 0; slot < 10000; slot++) buckets[Math.floor(random(7, slot) * 10)]!++;
    for (const count of buckets) expect(count).toBeGreaterThan(900);
  });
});

test('slotAt keeps frames on the slot they reach exactly', () => {
  // 6 / 30 * 5 is 0.9999999999999999 in floating point.
  expect(slotAt(6 / 30, 5)).toBe(1);
  expect(slotAt(5 / 30, 5)).toBe(0);
});

test('bursts that start after two quiet slots are 0.6 s apart, at most two in any second', () => {
  const alwaysFires = () => true;
  const fires = (slot: number) => random(3, slot) < 0.6;
  const starts: number[] = [];
  for (let slot = 0; slot < 1000; slot++) {
    expect(startsBurst(slot, alwaysFires)).toBe(false);
    if (startsBurst(slot, fires)) starts.push(slot * BURST_SLOT_SECONDS);
  }
  for (const [index, start] of starts.entries()) {
    if (index > 0) expect(start - starts[index - 1]!).toBeGreaterThanOrEqual(0.6 - 1e-9);
    const withinSecond = starts.filter((other) => other >= start && other < start + 1);
    expect(withinSecond.length).toBeLessThanOrEqual(2);
  }
  expect(starts.length).toBeGreaterThan(50);
});

test('spaced events keep only the first of events crowded together', () => {
  const at = (...times: number[]) => times.map((time) => ({ at: time }));
  expect(spacedEvents(at(1, 1.3, 1.6, 1.9, 3, 3.6, 3.6), 0.6)).toEqual(at(1, 3, 3.6));
  expect(spacedEvents([], 0.6)).toEqual([]);
  expect(spacedEvents(at(10, 10.6), 0.6)).toEqual(at(10, 10.6));
});

test('torn rows stay inside the frame and move by whole pixels', () => {
  const rows = tornRows(42, 12, 1080, 40);
  expect(rows).toEqual(tornRows(42, 12, 1080, 40));
  for (const row of rows) {
    expect(row.y).toBeGreaterThanOrEqual(0);
    expect(row.y + row.height).toBeLessThanOrEqual(1080);
    expect(row.height).toBeGreaterThanOrEqual(2);
    expect(Number.isInteger(row.dx)).toBe(true);
    expect(Math.abs(row.dx)).toBeGreaterThanOrEqual(1);
    expect(Math.abs(row.dx)).toBeLessThanOrEqual(40);
  }
});

test('a rolling picture wraps within one frame height', () => {
  expect(rollOffset(0, 1080)).toBe(0);
  expect(rollOffset(0.5, 1080)).toBe(540);
  expect(rollOffset(2.25, 1080)).toBe(270);
  expect(rollOffset(-0.25, 1080)).toBe(810);
  expect(rollOffset(0.99999999, 1080)).toBe(0);
});
