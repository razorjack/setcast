import type { Size } from './background.ts';
import { boxMeans } from './lights.ts';
import { clamp } from './motion.ts';

function source(lamps: Float32Array, { width, height }: Size) {
  let x = 0,
    y = 0,
    weight = 0;
  for (let i = 0; i < lamps.length; i++) {
    const light = lamps[i]!;
    x += light * (i % width);
    y += light * Math.floor(i / width);
    weight += light;
  }
  if (!weight) return { x: width / 2, y: height / 2 };
  // Place the vanishing point beyond off-center windows so light fans into the room.
  return {
    x: width / 2 + (x / weight - width / 2) * 1.8,
    y: height / 2 + (y / weight - height / 2) * 2.25,
  };
}

export function lightShafts(luma: Float32Array, size: Size, share: number) {
  const { width, height } = size;
  // A blown-out window may fill more than the chosen share with identical white pixels.
  const sorted = luma.toSorted();
  const cutoff = sorted[Math.floor(luma.length * (1 - share))]!;
  const peak = sorted[sorted.length - 1]!;
  const threshold =
    cutoff === peak ? Math.max(sorted[Math.floor(luma.length / 2)]!, peak - 1 / 6) : cutoff;
  const lamps = luma.map((v) => clamp((v - threshold) * 6, 0, 1));
  const origin = source(lamps, size);
  const rays = new Float32Array(luma.length);
  const steps = 96;
  for (let p = 0; p < luma.length; p++) {
    const x = p % width,
      y = Math.floor(p / width);
    let beam = 0;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const sx = Math.floor(x + (origin.x - x) * t * 0.79);
      const sy = Math.floor(y + (origin.y - y) * t * 0.83);
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) break;
      beam += lamps[sy * width + sx]! * (1 - t * 0.84);
    }
    rays[p] = Math.min(1, beam / 13);
  }
  const shafts = boxMeans(rays, size, 2).map((v, p) => v * (1 - luma[p]!));
  return { lamps, shafts };
}
