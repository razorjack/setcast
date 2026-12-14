import { expect, test } from 'vite-plus/test';
import { SILENCE, silentAnalyzer, WAVE_POINTS, WAVE_SECONDS } from './audio/audio.ts';
import { pulses, veinMap } from './mycelium.ts';

function stereo(signal: (time: number) => number) {
  return {
    featuresAt: (end: number) => {
      const left = Array.from({ length: WAVE_POINTS }, (_, i) =>
        signal(end - WAVE_SECONDS * (1 - i / WAVE_POINTS)),
      );
      return { ...SILENCE, wave: { left, right: left.map((v) => -v) } };
    },
  };
}

test('a single stereo attack crosses the picture, with treble arriving first', () => {
  const analyzer = stereo((t) =>
    t >= 1 && t < 1.035
      ? 0.6 * Math.sin(2 * Math.PI * 70 * t) + 0.25 * Math.sin(2 * Math.PI * 4200 * t)
      : 0,
  );
  const start = pulses(analyzer, 1.02, 0.32);
  expect(start.bass[0]).toBeGreaterThan(0.8);
  expect(start.bass.at(-1)).toBe(0);
  const early = pulses(analyzer, 1.196, 0.32);
  expect(early.highs.at(-1)).toBeGreaterThan(0.5);
  expect(early.bass.at(-1)).toBe(0);
  const late = pulses(analyzer, 1.34, 0.32);
  expect(late.bass.at(-1)).toBeGreaterThan(0.8);
  expect(late.highs.at(-1)).toBeLessThan(0.01);
  expect(pulses(analyzer, 1.02, 0.32)).toEqual(start);
});

test('silence and steady levels launch no pulses', () => {
  for (const analyzer of [silentAnalyzer, stereo(() => 0.65)]) {
    const { bass, highs } = pulses(analyzer, 5, 0.32);
    expect(Math.max(...bass, ...highs)).toBeLessThan(0.001);
  }
});

test('paths follow the image and are repeatable after an origin change', () => {
  const size = { width: 31, height: 31 };
  const photo = Float32Array.from({ length: 961 }, (_, p) => (p < 15 * 31 ? 1 : 0));
  const map = veinMap(photo, size, 0.5, 0.5);
  expect(map.delay[15 * 31 + 15]).toBe(0);
  expect(map.delay[15 * 31 + 25]).toBeLessThan(map.delay[25 * 31 + 15]!);
  expect(map.fine[15 * 31 + 25]).toBeGreaterThan(0);
  expect(map.fine[25 * 31 + 15]).toBe(0);
  expect(veinMap(photo, size, 0, 1).delay).not.toEqual(map.delay);
  expect(veinMap(photo, size, 0.5, 0.5)).toEqual(map);
});
