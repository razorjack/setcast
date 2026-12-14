import { expect, test } from 'vite-plus/test';
import { lightShafts } from './spill.ts';

const size = { width: 80, height: 40 };

test('a blank image has no light source', () => {
  const field = lightShafts(new Float32Array(3200).fill(0.7), size, 0.05);
  expect(field.lamps.every((value) => value === 0)).toBe(true);
  expect(field.shafts.every((value) => value === 0)).toBe(true);
});

test('a high window casts light into shadow and moves when the picture changes', () => {
  const luma = Float32Array.from({ length: 3200 }, (_, p) =>
    p % 80 > 57 && p % 80 < 72 && p >= 320 && p < 800 ? 1 : 0,
  );
  const { lamps, shafts } = lightShafts(luma, size, 0.052);
  expect(lamps[6 * 80 + 65]).toBe(1);
  expect(lightShafts(luma, size, 0.005).lamps[6 * 80 + 65]).toBeCloseTo(1);
  expect(shafts[6 * 80 + 65]).toBe(0);
  expect(shafts[18 * 80 + 50]).toBeGreaterThan(0.1);
  expect(shafts[36 * 80 + 76]).toBe(0);
  const flipped = lightShafts(luma.toReversed(), size, 0.052);
  expect(flipped.shafts[18 * 80 + 50]).toBeLessThan(shafts[18 * 80 + 50]!);
});
