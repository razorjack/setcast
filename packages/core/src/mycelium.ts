import {
  WAVE_SECONDS,
  WAVE_POINTS,
  SILENCE,
  type AudioAnalyzer,
  type Wave,
} from './audio/audio.ts';
import type { Size } from './background.ts';
import { boxMeans, quantile } from './lights.ts';
import { clamp, lerp } from './motion.ts';

const DELAYS = 256;
const HZ = 200;
const SAMPLE_RATE = WAVE_POINTS / WAVE_SECONDS;

export function veinMap(luma: Float32Array, size: Size, x: number, y: number) {
  const { width, height } = size;
  const edge = new Float32Array(luma.length);
  const cost = new Float32Array(luma.length);
  for (let p = width + 1; p < luma.length - width - 1; p++) {
    if (p % width === 0 || p % width === width - 1) continue;
    const dx = luma[p + 1]! - luma[p - 1]!;
    const dy = luma[p + width]! - luma[p - width]!;
    edge[p] = clamp((Math.hypot(dx, dy) - 0.022) * 4.1, 0, 1);
    cost[p] = 1 / (0.64 + edge[p]! * 3.5 + luma[p]! * 1.3);
  }

  // Relax paths in both directions. Strong contours conduct faster than open shadow.
  const distance = new Float32Array(luma.length).fill(Infinity);
  const origin = (fraction: number, length: number) =>
    clamp(Math.floor(fraction * length), 1, length - 2);
  distance[origin(y, height) * width + origin(x, width)] = 0;
  for (const step of [1, -1, 1, -1]) {
    for (let i = width + 1; i < luma.length - width - 1; i++) {
      const p = step === 1 ? i : luma.length - i - 1;
      if (p % width === 0 || p % width === width - 1) continue;
      const above = p - step * width;
      distance[p] = Math.min(
        distance[p]!,
        Math.min(distance[p - step]!, distance[above]!) + cost[p]!,
        Math.min(distance[above - 1]!, distance[above + 1]!) + Math.SQRT2 * cost[p]!,
      );
    }
  }
  const reach =
    quantile(
      distance.filter((_, p) => edge[p]! > 0.1),
      0.99,
    ) || 1;
  const delay = Uint8Array.from(distance, (d) => Math.round((DELAYS - 1) * Math.min(1, d / reach)));
  const halo = boxMeans(edge, size, Math.max(1, Math.round(Math.max(width, height) / 270)));
  return {
    delay,
    broad: edge.map((v, i) => v + 0.92 * halo[i]!),
    fine: edge.map((v) => v * (0.35 + 0.85 * v)),
  };
}

// The spectrum is smoothed across several attacks. Use the same short stereo windows as
// the oscilloscope, measuring power separately so out-of-phase bass still launches a pulse.
function powers(waves: Wave[], count: number) {
  const bass = new Float32Array(count);
  const highs = new Float32Array(count);
  const lowPass = 1 - Math.exp((-2 * Math.PI * 135) / SAMPLE_RATE);
  const highPass = 1 - Math.exp((-2 * Math.PI * 2600) / SAMPLE_RATE);
  for (const channel of ['left', 'right'] as const) {
    let low = 0,
      sub = 0,
      smooth = 0;
    let offset = waves.length * WAVE_POINTS - Math.round((count * SAMPLE_RATE) / HZ);
    for (let i = 0; i < count; i++) {
      const end = waves.length * WAVE_POINTS - Math.round(((count - 1 - i) * SAMPLE_RATE) / HZ);
      const length = end - offset;
      let lowPower = 0,
        highPower = 0;
      for (; offset < end; offset++) {
        const sample = waves[Math.floor(offset / WAVE_POINTS)]![channel][offset % WAVE_POINTS]!;
        low += lowPass * (sample - low);
        sub += lowPass * (low - sub);
        smooth += highPass * (sample - smooth);
        lowPower += sub * sub;
        highPower += (sample - smooth) ** 2;
      }
      bass[i] = bass[i]! + lowPower / (2 * length);
      highs[i] = highs[i]! + highPower / (2 * length);
    }
  }
  return { bass, highs };
}

function attacks(power: Float32Array, low: boolean) {
  const window = low ? 4 : 2;
  const fade = Math.exp(-1 / (HZ * (low ? 0.043 : 0.024)));
  let sum = 0,
    baseline = 0,
    level = 0;
  return power.map((value, i) => {
    sum += value - (power[i - window] ?? 0);
    const rms = Math.sqrt(Math.max(0, sum / window));
    const rise = rms - (low ? 1.03 : 1.22) * baseline;
    const strength = low ? (rise - 0.022) / 0.115 : (rise - 0.004) / 0.032;
    baseline += (rms - baseline) * (rms > baseline ? 0.19 : 0.065);
    level = Math.max(clamp(strength, 0, 1), level * fade);
    return level;
  });
}

function delayed(signal: Float32Array, travel: number) {
  return Float32Array.from({ length: DELAYS }, (_, index) => {
    const position = signal.length - 1 - (travel * index * HZ) / (DELAYS - 1);
    const first = Math.floor(position);
    return lerp(signal[first]!, signal[first + 1] ?? signal[first]!, position - first);
  });
}

export function pulses(analyzer: AudioAnalyzer, time: number, travel: number) {
  // Warm up both filters and the baseline before the oldest visible wavefront.
  const count = Math.ceil((travel + 0.4) * HZ);
  const length = Math.ceil(count / (HZ * WAVE_SECONDS));
  const waves = Array.from({ length }, (_, i) => {
    const at = time - (length - 1 - i) * WAVE_SECONDS;
    return at <= 0 ? SILENCE.wave : analyzer.featuresAt(at).wave;
  });
  const { bass, highs } = powers(waves, count);
  return {
    bass: delayed(attacks(bass, true), travel),
    highs: delayed(attacks(highs, false), travel * 0.55),
  };
}
