import type { CSSProperties } from 'react';
import { random, randomInt, slotAt } from '../../effect-random.ts';
import type { GrainConfig } from '../../effects.ts';
import { useFrame } from '../frame.tsx';
import { noiseMask, TILE_SIZE, useTiles } from './textures.ts';

/** New grain this many times a second: film's own rate, and half the bits of a new pattern per frame. */
const GRAIN_RATE = 12;
/** A scratch stays this long, jittering, before another may take its place. */
const SCRATCH_SECONDS = 1.5;
/** The flicker's largest step in luminance; far below the 10% that counts as a flash. */
const FLICKER_STEP = 0.04;
const SALT = 0x67a1;

/** Film emulsion: grain, sparse dust and scratches, and an exposure that flickers with the bass. */
export function Grain({ config, strength }: { config: GrainConfig; strength: number }) {
  const { timeSeconds, composition, modulation } = useFrame();
  const mask = noiseMask(SALT, 0.55);
  useTiles('grain', mask);

  const slot = slotAt(timeSeconds, GRAIN_RATE);
  const scale = Math.min(composition.width, composition.height) / 1080;
  const wear = modulation['fx-grain-wear'] ?? 0;
  const bass = modulation['fx-grain-flicker'] ?? 0;
  return (
    <>
      <div className="sc-fx-grain-grain" style={grainStyle(mask, slot, scale * config.size)} />
      {dust(slot, config.dust * strength, wear, scale)}
      {scratch({ time: timeSeconds, slot, density: config.dust * strength, wear, scale })}
      <div className="sc-fx-grain-flicker" style={flicker(slot, config.flicker * strength, bass)} />
    </>
  );
}

/** The tile at twice its size per unit of `size`, moved to a new whole-pixel place each slot. */
function grainStyle(mask: string, slot: number, size: number): CSSProperties {
  const side = Math.max(TILE_SIZE, Math.round(TILE_SIZE * 2 * size));
  const x = randomInt(0, side - 1, SALT, slot, 1);
  const y = randomInt(0, side - 1, SALT, slot, 2);
  return {
    maskImage: `url(${mask})`,
    maskSize: `${side}px ${side}px`,
    maskPosition: `${x}px ${y}px`,
  };
}

/** A few specks for one slot, more as the film wears through a breakdown. */
function dust(slot: number, density: number, wear: number, scale: number) {
  const count = Math.floor(random(SALT, slot, 3) * (1 + 4 * density * (0.6 + wear)));
  return Array.from({ length: count }, (_, index) => {
    const size = Math.max(1, Math.round((1.5 + 4 * random(SALT, slot, index, 4)) * scale));
    const style: CSSProperties = {
      left: `${(random(SALT, slot, index, 5) * 100).toFixed(2)}%`,
      top: `${(random(SALT, slot, index, 6) * 100).toFixed(2)}%`,
      width: size,
      height: Math.max(1, Math.round(size * (0.6 + random(SALT, slot, index, 7)))),
      opacity: (0.35 + 0.55 * random(SALT, slot, index, 8)).toFixed(3),
    };
    return <div key={index} className="sc-fx-grain-dust" style={style} />;
  });
}

/** At most one scratch at a time, which holds its place for a while and jitters by a pixel. */
interface Wear {
  time: number;
  slot: number;
  density: number;
  wear: number;
  scale: number;
}

function scratch({ time, slot, density, wear, scale }: Wear) {
  const span = slotAt(time, 1 / SCRATCH_SECONDS);
  if (random(SALT, span, 9) > density * (0.35 + 0.5 * wear)) return null;
  const jitter = randomInt(-1, 1, SALT, slot, 10);
  const x = Math.round(random(SALT, span, 11) * 1000) / 10;
  const style: CSSProperties = {
    left: `calc(${x}% + ${jitter}px)`,
    top: `${(random(SALT, span, 12) * 30).toFixed(2)}%`,
    bottom: `${(random(SALT, span, 13) * 30).toFixed(2)}%`,
    width: Math.max(1, Math.round(scale)),
    opacity: (0.25 + 0.3 * random(SALT, slot, 14)).toFixed(3),
  };
  return <div className="sc-fx-grain-scratch" style={style} />;
}

/** Brighter on the bass, with a little unsteadiness of its own; never a flash. */
function flicker(slot: number, depth: number, bass: number): CSSProperties {
  const unsteady = random(SALT, slot, 15) - 0.5;
  const step = FLICKER_STEP * depth * (0.7 * bass + 0.6 * unsteady);
  return {
    background: step >= 0 ? 'white' : 'black',
    opacity: Math.abs(step).toFixed(4),
  };
}
