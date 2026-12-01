import { describe, expect, test } from 'vite-plus/test';
import {
  BIN_COUNT,
  BIN_HIGH_HZ,
  BIN_LOW_HZ,
  bandEnergy,
  bandLevel,
  historyTimes,
  logBins,
  PEAK_FALL_SECONDS,
  peakHold,
  rms,
  sampleBins,
  softLimit,
  spectrumFeatures,
  waveSlice,
} from './audio.ts';

const sampleRate = 48000;
const bins = 1024;
const hz = sampleRate / 2 / bins;
const toneAt = (freq: number, level = 1) => {
  const magnitudes = new Array<number>(bins).fill(0);
  magnitudes[Math.round(freq / hz)] = level;
  return { magnitudes, sampleRate };
};

describe('spectrum features', () => {
  test('bandEnergy averages the right bins', () => {
    const bassTone = toneAt(60);
    expect(bandEnergy(bassTone, 20, 150)).toBeGreaterThan(0);
    expect(bandEnergy(bassTone, 150, 2000)).toBe(0);
  });

  test('a bass tone lights bass, a hat lights highs', () => {
    const low = spectrumFeatures(toneAt(55));
    const high = spectrumFeatures(toneAt(8000, 0.3));
    expect(low.bass).toBeGreaterThan(low.highs);
    expect(high.highs).toBeGreaterThan(high.bass);
    const firstLit = (bins: readonly number[]) => bins.findIndex((bin) => bin > 0);
    expect(firstLit(low.bins)).toBeLessThan(firstLit(high.bins));
  });

  test('logBins flatten a tilted spectrum into a roughly even picture', () => {
    const tilt = 0.7;
    const magnitudes = Array.from({ length: bins }, (_, i) =>
      i === 0 ? 0 : 0.02 / ((i * hz) / 100) ** tilt,
    );
    const flattened = logBins({ magnitudes, sampleRate }, { tilt });
    expect(flattened).toHaveLength(64);
    for (const bin of flattened) {
      expect(bin).toBeGreaterThan(0);
      expect(bin).toBeLessThanOrEqual(1);
    }

    // The edge bins run off the ends of the spectrum, so only the inner ones should be level.
    const inner = flattened.slice(4, -4);
    expect(Math.max(...inner) / Math.min(...inner)).toBeLessThan(1.5);
  });
});

test('soft and rms', () => {
  expect(softLimit(0)).toBe(0);
  expect(softLimit(100)).toBeCloseTo(1);
  expect(rms([])).toBe(0);
  expect(rms([0.5, -0.5])).toBeCloseTo(softLimit(0.5, 3));
});

test('sampleBins keeps the ends and interpolates between them', () => {
  const curve = [0, 1, 2, 3];
  expect(sampleBins(curve, 4)).toEqual(curve);
  expect(sampleBins(curve, 7)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3]);
  expect(sampleBins(curve, 2)).toEqual([0, 3]);
  expect(sampleBins(curve, 1)).toEqual([0]);
});

test('waveSlice averages each share of the samples and reads past the ends as silence', () => {
  const samples = [1, 1, -1, -1, 0.5, 0.5];
  expect(waveSlice(samples, 0, 6, 3)).toEqual([1, -1, 0.5]);
  expect(waveSlice(samples, -2, 2, 2)).toEqual([0, 1]);
  expect(waveSlice(samples, 4, 8, 2)).toEqual([0.5, 0]);
});

test('historyTimes sit on a grid that the next frame shares', () => {
  const now = historyTimes(10.01, 2, 4);
  const next = historyTimes(10.51, 2, 4);
  expect(now).toEqual([8.5, 9, 9.5, 10]);
  expect(next.slice(0, 3)).toEqual(now.slice(1));
  expect(historyTimes(0.2, 2, 4)).toEqual([-1.5, -1, -0.5, 0]);
  expect(() => historyTimes(0, 30, 10)).toThrow(/HISTORY_SECONDS/);
});

test('historyTimes rejects durations and counts that cannot define a history grid', () => {
  for (const seconds of [0, -1, NaN, Infinity, -Infinity]) {
    expect(() => historyTimes(1, seconds, 4)).toThrow(
      `historyTimes() received seconds=${seconds}; ask for a positive finite duration up to 8 s (HISTORY_SECONDS).`,
    );
  }
  for (const count of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    expect(() => historyTimes(1, 2, count)).toThrow(
      `historyTimes() received count=${count}; ask for a positive safe integer number of moments.`,
    );
  }
  expect(historyTimes(8, 8, 1)).toEqual([8]);
});

describe('peakHold', () => {
  test('holds the highest level for the hold time, then falls at a steady rate', () => {
    const loud = { age: 0.5, levels: [0.9] };
    expect(peakHold([0.2], [loud], 1)).toEqual([0.9]);

    const fallen = { age: 1 + PEAK_FALL_SECONDS / 2, levels: [0.9] };
    expect(peakHold([0.2], [fallen], 1)[0]).toBeCloseTo(0.4);

    const gone = { age: 1 + PEAK_FALL_SECONDS, levels: [0.9] };
    expect(peakHold([0.2], [gone], 1)).toEqual([0.2]);
  });

  test('keeps each level to its own peak', () => {
    expect(peakHold([0.1, 0.8], [{ age: 0.2, levels: [0.6, 0.3] }], 1)).toEqual([0.6, 0.8]);
  });
});

describe('bandLevel', () => {
  /** The log-frequency edge of bin `index`, in Hz. */
  const edge = (index: number) => BIN_LOW_HZ * (BIN_HIGH_HZ / BIN_LOW_HZ) ** (index / BIN_COUNT);
  const ramp = Array.from({ length: BIN_COUNT }, (_, bin) => bin / BIN_COUNT);

  test('is the mean of the bins a band covers exactly', () => {
    expect(bandLevel(ramp, edge(2), edge(4))).toBeCloseTo((2 + 3) / 2 / BIN_COUNT, 12);
    expect(bandLevel(ramp, BIN_LOW_HZ, BIN_HIGH_HZ)).toBeCloseTo(
      ramp.reduce((sum, level) => sum + level, 0) / BIN_COUNT,
      12,
    );
  });

  test('weights a partly covered bin by the share of its log span inside the band', () => {
    const halfway = Math.sqrt(edge(3) * edge(4));
    const expected = (2 / BIN_COUNT + 0.5 * (3 / BIN_COUNT)) / 1.5;
    expect(bandLevel(ramp, edge(2), halfway)).toBeCloseTo(expected, 12);
  });

  test('a band narrower than one bin reads that bin', () => {
    const inside = [edge(5) * 1.01, edge(6) * 0.99] as const;
    expect(bandLevel(ramp, ...inside)).toBeCloseTo(5 / BIN_COUNT, 12);
    const full = new Array<number>(BIN_COUNT).fill(1);
    expect(bandLevel(full, 1000, 1000.0000000000001)).toBe(1);
    const alternating = Array.from({ length: BIN_COUNT }, (_, bin) => bin % 2);
    expect(edge(43)).toBeGreaterThan(2038.5601252609545);
    expect(bandLevel(alternating, 2038.5601252609542, 2038.5601252609545)).toBe(0);
  });

  test('rejects a band outside the bins or written backwards', () => {
    expect(() => bandLevel(ramp, 20, 90)).toThrow(/bandLevel\(\) received 20-90 Hz; use 30 <=/);
    expect(() => bandLevel(ramp, 90, 40)).toThrow(RangeError);
    expect(() => bandLevel([], 40, 90)).toThrow('bandLevel() received 0 bins');
  });
});
