import type { CSSProperties, ReactNode } from 'react';
import { random, rollOffset, slotAt, type TornRow } from '../../effect-random.ts';
import type { VhsConfig } from '../../effects.ts';
import type { EffectFrame } from '../effects.tsx';
import { useFrame, type RenderFrame } from '../frame.tsx';
import { ChannelSplit, Roll, Smear, TornRows } from './distortion.tsx';
import { noiseImage, tiledNoise, TILE_SIZE, useTiles } from './textures.ts';

/** Tape noise changes this many times a second. */
const NOISE_RATE = 12;
/** Frame heights a rewind rolls the picture through before it settles. */
const REWIND_TURNS = 2;
/** The head-switching band at the bottom, as a share of the frame height. */
const HEAD_BAND = 0.014;
/** Pixels per second the drifting tracking band climbs, at 1080p. */
const TRACKING_SPEED = 90;
/** The strength at which rewinds and breakdowns reach their full size; below it they shrink. */
const FULL_REACTION = 0.5;
const SALT = 0x7e5;

/** The tape's condition on one frame, shared by the filter and the layers. */
interface Tape {
  /** Baseline wear, 0..1: the strength, cleared by a drop. */
  wear: number;
  /** 1 as a rewind begins, falling to 0 as it settles. */
  rewind: number;
  /** How hard the rewind hits, 0..1, scaled by the strength. */
  rewindLevel: number;
  /** Whole frame heights the rewind rolls through: none on a faint tape. */
  rewindTurns: number;
  /** How far tracking has drifted through a breakdown, 0..1, scaled by the strength. */
  drift: number;
  scale: number;
  slot: number;
}

function tapeOf(frame: RenderFrame, strength: number): Tape {
  const { modulation, composition, timeSeconds } = frame;
  const clean = modulation['fx-vhs-clean'] ?? 0;
  const reaction = Math.min(1, strength / FULL_REACTION);
  const rewind = modulation['fx-vhs-rewind'] ?? 0;
  return {
    wear: strength * (1 - 0.85 * clean),
    rewind,
    rewindLevel: rewind * reaction,
    rewindTurns: Math.round(REWIND_TURNS * reaction),
    drift: (modulation['fx-vhs-drift'] ?? 0) * (1 - clean) * reaction,
    scale: Math.min(composition.width, composition.height) / 1080,
    slot: slotAt(timeSeconds, NOISE_RATE),
  };
}

/**
 * Chroma bleeding right of the luma, a soft picture, a torn head-switching band at the bottom,
 * a tracking band that climbs through a breakdown, and the roll of a rewind.
 */
export function vhsFilter({ strength, frame }: EffectFrame<VhsConfig>): ReactNode {
  const tape = tapeOf(frame, strength);
  const { height } = frame.composition;
  const bleed = Math.round((1 + 2.5 * tape.wear + 2 * tape.drift) * tape.scale);
  const rows = [...headRows(tape, height), ...trackingRows(tape, frame.timeSeconds, height)];
  const roll = tape.rewind > 0 ? rollOffset((1 - tape.rewind) * tape.rewindTurns, height) : 0;
  return (
    <>
      <ChannelSplit red={bleed} blue={-Math.ceil(bleed / 2)} input="SourceGraphic" result="bleed" />
      <Smear spread={(0.4 + 1.2 * tape.wear) * tape.scale} input="bleed" result="soft" />
      <feColorMatrix
        in="soft"
        type="saturate"
        values={(1 - 0.15 * tape.wear - 0.55 * tape.drift).toFixed(4)}
        result="faded"
      />
      <TornRows rows={rows} input="faded" result="torn" />
      <Roll
        offset={roll}
        height={height}
        bar={Math.round(height * 0.035)}
        input="torn"
        result="rolled"
      />
    </>
  );
}

/** The bottom rows pulled sideways where the video heads switch, jittering each slot. */
function headRows(tape: Tape, height: number): TornRow[] {
  if (tape.wear === 0) return [];
  const band = Math.max(2, Math.round(height * HEAD_BAND));
  const dx = Math.round((6 + 14 * random(SALT, tape.slot, 1)) * tape.wear * tape.scale);
  return [{ y: height - band, height: band, dx: Math.max(1, dx) }];
}

/** Through a breakdown, a band of rows that climbs the frame and shivers sideways. */
function trackingRows(tape: Tape, time: number, height: number): TornRow[] {
  if (tape.drift === 0 && tape.rewindLevel === 0) return [];
  const band = Math.round(height * (0.05 + 0.08 * tape.rewindLevel));
  const y = height - Math.round((time * TRACKING_SPEED * tape.scale) % (height + band));
  const reach = (4 + 10 * tape.drift + 30 * tape.rewindLevel) * tape.scale;
  const dx = Math.round(reach * (random(SALT, tape.slot, 2) - 0.3));
  return dx === 0 ? [] : [{ y, height: band, dx }];
}

/** Head-switching noise, tape dropouts, and the noise bars of tracking and a rewind. */
export function Vhs({ strength }: { config: VhsConfig; strength: number }) {
  const frame = useFrame();
  const tape = tapeOf(frame, strength);
  const noise = noiseImage(SALT);
  useTiles('vhs', noise);
  const { height } = frame.composition;
  return (
    <>
      <div className="sc-fx-vhs-head" style={headNoise(noise, tape, height)} />
      {dropouts(tape)}
      {trackingBars(noise, tape, frame.timeSeconds, height)}
    </>
  );
}

/** The noise tile stretched into horizontal streaks, at a new whole-pixel place each slot. */
function streaks(noise: string, tape: Tape, salt: number): CSSProperties {
  return tiledNoise(noise, {
    width: Math.round(TILE_SIZE * 6 * tape.scale),
    height: Math.max(TILE_SIZE / 2, Math.round((TILE_SIZE / 2) * tape.scale)),
    slot: tape.slot,
    salt: SALT + salt,
  });
}

function headNoise(noise: string, tape: Tape, height: number): CSSProperties {
  const band = Math.max(2, Math.round(height * HEAD_BAND));
  return { ...streaks(noise, tape, 3), height: band, opacity: tape.wear.toFixed(4) };
}

/** A few thin white streaks where the oxide has worn off, more as the tape wears. */
function dropouts(tape: Tape) {
  const count = Math.floor(random(SALT, tape.slot, 5) * (1 + 3 * tape.wear + 4 * tape.drift));
  return Array.from({ length: count }, (_, index) => {
    const style: CSSProperties = {
      left: `${(random(SALT, tape.slot, index, 6) * 90).toFixed(2)}%`,
      top: `${(random(SALT, tape.slot, index, 7) * 100).toFixed(2)}%`,
      width: `${(2 + random(SALT, tape.slot, index, 8) * 12).toFixed(2)}%`,
      height: Math.max(1, Math.round(tape.scale * (1 + random(SALT, tape.slot, index, 9)))),
      opacity: (0.3 + 0.5 * random(SALT, tape.slot, index, 10)).toFixed(3),
    };
    return <div key={index} className="sc-fx-vhs-dropout" style={style} />;
  });
}

/** Noise bars over the drifting tracking band, and two more rolling with a rewind. */
function trackingBars(noise: string, tape: Tape, time: number, height: number) {
  const level = Math.max(tape.drift * 0.6, tape.rewindLevel);
  if (level === 0) return null;
  const band = Math.round(height * (0.03 + 0.05 * tape.rewindLevel));
  const climb = Math.round(time * TRACKING_SPEED * tape.scale);
  const count = tape.rewindLevel > 0 ? 3 : 1;
  return Array.from({ length: count }, (_, index) => {
    const y = height - ((climb + Math.round((index * height) / 3)) % (height + band));
    const style: CSSProperties = {
      ...streaks(noise, tape, 11 + index * 2),
      top: y,
      height: band,
      opacity: level.toFixed(4),
    };
    return <div key={index} className="sc-fx-vhs-tracking" style={style} />;
  });
}
