import type { CSSProperties } from 'react';
import { travelAt } from '../../audio/analysis.ts';
import type { HazeConfig } from '../../effects.ts';
import { useFrame } from '../frame.tsx';
import { smokeMask, useTiles } from './textures.ts';

/** Pixels at 1080p that one second of full-scale energy carries each layer. */
const BASS_CARRY = 36;
const HIGH_CARRY = 22;
/** Pixels per second the smoke drifts on its own, so it never stands still in silence. */
const IDLE_DRIFT = 5;
/** Live has no whole-set travel, so the smoke drifts by time alone, this fast. */
const LIVE_DRIFT = 16;

interface Layer {
  salt: number;
  /** Tile side as a share of the frame's long side. */
  size: number;
  /** Direction of travel, in pixels per pixel carried. */
  dx: number;
  dy: number;
}

/** A wide slow bank below and a smaller faster one drifting the other way. */
const LAYERS: Layer[] = [
  { salt: 0x4a2e, size: 1.6, dx: 1, dy: -0.25 },
  { salt: 0x91c3, size: 1.1, dx: -0.8, dy: -0.4 },
];

/**
 * Club smoke over the art, under the visualizers and credits. It moves with the music's
 * accumulated energy, so it surges through loud passages and idles in quiet ones without
 * swinging back on each kick. The light catches it after a drop.
 */
export function Haze({ config, strength }: { config: HazeConfig; strength: number }) {
  const { timeSeconds, composition, modulation } = useFrame();
  const { project, width, height } = composition;
  const scale = Math.min(width, height) / 1080;
  const carried = carriedPixels(project.travel, timeSeconds).map(
    (pixels) => pixels * scale * config.drift,
  );
  const density = modulation['fx-haze-density'] ?? 1;
  const glow = modulation['fx-haze-glow'] ?? 0;
  const masks = LAYERS.map((layer) => smokeMask(layer.salt));
  useTiles('haze', ...masks);

  const style: CSSProperties = {
    '--fx-haze-density': (strength * density).toFixed(4),
    '--fx-haze-glow': glow.toFixed(4),
  };
  return (
    <div className="sc-fx-haze-air" style={style}>
      {LAYERS.map((layer, index) => (
        <div
          key={layer.salt}
          className="sc-fx-haze-bank"
          style={bank(masks[index]!, layer, carried[index]!, Math.max(width, height))}
        />
      ))}
    </div>
  );
}

/** Pixels each layer has travelled at 1080p: the set's travel, or time alone when live. */
function carriedPixels(travel: Parameters<typeof travelAt>[0] | null, time: number): number[] {
  if (!travel) return [LIVE_DRIFT * time, LIVE_DRIFT * 0.7 * time];
  const { bass, high } = travelAt(travel, time);
  return [BASS_CARRY * bass + IDLE_DRIFT * time, HIGH_CARRY * high + IDLE_DRIFT * time];
}

function bank(mask: string, layer: Layer, carried: number, long: number): CSSProperties {
  const side = Math.round(long * layer.size);
  const x = wrap(Math.round(carried * layer.dx), side);
  const y = wrap(Math.round(carried * layer.dy), side);
  return {
    maskImage: `url(${mask})`,
    maskSize: `${side}px ${side}px`,
    maskPosition: `${x}px ${y}px`,
  };
}

const wrap = (offset: number, side: number) => ((offset % side) + side) % side;
