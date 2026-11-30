import type { CSSProperties, ReactNode } from 'react';
import { hash, rollOffset, slotAt, tornRows } from '../../effect-random.ts';
import type { SignalConfig } from '../../effects.ts';
import type { EffectFrame } from '../effects.tsx';
import { useFrame, type RenderFrame } from '../frame.tsx';
import { Ghost, Roll, Smear, TornRows } from './distortion.tsx';
import { routeAt } from './routes.ts';
import { noiseImage, tiledNoise, TILE_SIZE, useTiles } from './textures.ts';

/** Snow and tearing change this many times a second. */
const NOISE_RATE = 15;
/** How far a breakdown weakens the signal, as a share of its strength. */
const FADE_DEPTH = 0.5;
/**
 * Above this weakness the picture loses vertical hold: the rolling picture fades in over the next
 * `ROLL_FADE` of weakness, at a fixed speed in frame heights per second.
 */
const ROLL_WEAKNESS = 0.55;
const ROLL_FADE = 0.2;
const ROLL_SPEED = 0.3;
/** Frame heights per second the hum bars climb. */
const HUM_SPEED = 0.12;
/**
 * The most snow and hum bars ever cover, so credits stay readable on no signal at all and the
 * picture changes by a bounded step when the signal locks at a drop.
 */
const SNOW_COVER = 0.4;
const HUM_COVER = 0.5;
/** The lock eases in over this long, so locking at a drop is not a one-frame jump. */
const LOCK_EASE_SECONDS = 0.3;
const LOCK_SAMPLES = 6;
const SALT = 0x5167;

/** How the signal stands on one frame, shared by the filter and the layers. */
interface Reception {
  /** 0 for a clean picture, 1 for snow. */
  weakness: number;
  hum: number;
  scale: number;
  slot: number;
}

/**
 * The signal weakens through a breakdown and locks at the drop. `signal` is its strength between
 * those; `amount` scales how much of the weakness shows.
 */
function receptionOf(frame: RenderFrame, config: SignalConfig, strength: number): Reception {
  const { modulation, composition, timeSeconds } = frame;
  const fade = modulation['fx-signal-fade'] ?? 0;
  const lock = easedLock(frame);
  const faded = config.signal * (1 - FADE_DEPTH * fade);
  const signal = faded + (1 - faded) * lock;
  return {
    weakness: strength * (1 - signal),
    hum: modulation['fx-signal-hum'] ?? 0,
    scale: Math.min(composition.width, composition.height) / 1080,
    slot: slotAt(timeSeconds, NOISE_RATE),
  };
}

/** The lock route averaged over the last 0.3 s, each moment with the mix as it stood then. */
function easedLock(frame: RenderFrame): number {
  let total = 0;
  for (let sample = 0; sample < LOCK_SAMPLES; sample++) {
    const time = frame.timeSeconds - (sample * LOCK_EASE_SECONDS) / LOCK_SAMPLES;
    total += routeAt(frame, 'fx-signal-lock', time) ?? 0;
  }
  return total / LOCK_SAMPLES;
}

/** A ghost of the picture, its color and sharpness draining, torn rows and a rolling frame. */
export function signalFilter({ config, strength, frame }: EffectFrame<SignalConfig>): ReactNode {
  const { weakness, scale, slot } = receptionOf(frame, config, strength);
  if (weakness === 0) return null;
  const { height } = frame.composition;
  const tears = Math.round(weakness * weakness * 8);
  const rows = tornRows(hash(SALT, slot), tears, height, (8 + 50 * weakness) * scale);
  const rolling = Math.min(1, Math.max(0, (weakness - ROLL_WEAKNESS) / ROLL_FADE));
  const roll = rollOffset(frame.timeSeconds * ROLL_SPEED, height);
  return (
    <>
      <Ghost
        dx={Math.round((14 + 22 * weakness) * scale)}
        opacity={Math.min(0.4, 0.55 * weakness)}
        input="SourceGraphic"
        result="ghost"
      />
      <Smear spread={(0.3 + 1.8 * weakness) * scale} input="ghost" result="soft" />
      <feColorMatrix
        in="soft"
        type="saturate"
        values={(1 - 0.75 * weakness).toFixed(4)}
        result="pale"
      />
      <TornRows rows={rows} input="pale" result="torn" />
      <Roll
        offset={roll}
        height={height}
        bar={Math.round(height * 0.05)}
        amount={rolling}
        input="torn"
        result="rolled"
      />
    </>
  );
}

/** Hum bars climbing with the bass, a fine herringbone, and snow as the signal fails. */
export function Signal({ config, strength }: { config: SignalConfig; strength: number }) {
  const frame = useFrame();
  const reception = receptionOf(frame, config, strength);
  const snow = noiseImage(SALT);
  useTiles('signal', snow);
  if (reception.weakness === 0) return null;
  const { height } = frame.composition;
  return (
    <>
      {[0, 0.5].map((phase) => (
        <div
          key={phase}
          className="sc-fx-signal-hum"
          style={humBar(reception, frame.timeSeconds + phase / HUM_SPEED, height)}
        />
      ))}
      <div className="sc-fx-signal-herringbone" style={herringbone(reception)} />
      <div className="sc-fx-signal-snow" style={snowStyle(snow, reception)} />
    </>
  );
}

/** A soft dark band a third of the frame tall, climbing by whole pixels and wrapping. */
function humBar({ weakness, hum }: Reception, time: number, height: number): CSSProperties {
  const band = Math.round(height / 3);
  const climb = Math.round(time * HUM_SPEED * (height + band)) % (height + band);
  return {
    top: height - climb,
    height: band,
    opacity: (HUM_COVER * weakness * (0.25 + 0.75 * hum)).toFixed(4),
  };
}

/** Diagonal stripes a few pixels apart that crawl a pixel each slot, faint unless the signal fails. */
function herringbone({ weakness, scale, slot }: Reception): CSSProperties {
  const period = Math.max(3, Math.round(4 * scale));
  return {
    '--fx-signal-period': `${period}px`,
    backgroundPosition: `${slot % period}px 0`,
    opacity: weakness.toFixed(4),
  };
}

/** Coarse snow, a new pattern each slot, nearly invisible until the signal is weak. */
function snowStyle(snow: string, { weakness, scale, slot }: Reception): CSSProperties {
  const side = Math.round(TILE_SIZE * 2 * Math.max(1, scale));
  const level = Math.max(0, (weakness - 0.3) / 0.7);
  return {
    ...tiledNoise(snow, { width: side, height: side, slot, salt: SALT }),
    opacity: (SNOW_COVER * level * level).toFixed(4),
  };
}
