import { describe, expect, test } from 'vite-plus/test';
import {
  hash,
  random,
  rollOffset,
  slotAt,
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

test('bursts that start on rising edges are two slots apart, under 3 per second', () => {
  const alwaysFires = () => true;
  const fires = (slot: number) => random(3, slot) < 0.6;
  let starts = 0;
  let previous = -2;
  for (let slot = 0; slot < 1000; slot++) {
    expect(startsBurst(slot, alwaysFires)).toBe(false);
    if (!startsBurst(slot, fires)) continue;
    expect(slot - previous).toBeGreaterThanOrEqual(2);
    previous = slot;
    starts++;
  }
  expect(starts / (1000 * BURST_SLOT_SECONDS)).toBeLessThan(3);
  expect(starts).toBeGreaterThan(100);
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
