import type { ReactNode } from 'react';
import {
  BURST_CLEARANCE_SECONDS,
  BURST_SLOT_SECONDS,
  ONSET_BURST_SECONDS,
  hash,
  random,
  randomInt,
  slotAt,
  startsBurst,
  tornRows,
} from '../../effect-random.ts';
import type { GlitchConfig } from '../../effects.ts';
import {
  lastAnnotations,
  sinceAnnotation,
  untilAnnotation,
  type MixState,
} from '../../mix/timeline.ts';
import { modulationAt } from '../../modulation.ts';
import { toSeconds } from '../../time.ts';
import type { EffectFrame } from '../effects.tsx';
import type { RenderFrame } from '../frame.tsx';
import { ChannelSplit, TornRows } from './distortion.tsx';

/** How long a burst holds its one pattern after a drop, and after a play enters. */
const DROP_BURST_SECONDS = 0.2;
const ENTRANCE_BURST_SECONDS = 0.13;

/** One burst: a pattern id and how hard it hits, 0..1. */
interface Burst {
  id: number;
  level: number;
}

/**
 * Digital breakup in short bursts: rows shifted by whole pixels, the channels split and a band
 * posterized. A burst holds one pattern; between bursts there is no filter at all.
 */
export function glitchFilter({ config, strength, frame }: EffectFrame<GlitchConfig>): ReactNode {
  const burst = burstAt(frame, config, strength);
  if (!burst) return null;
  const { width, height } = frame.composition;
  const scale = Math.min(width, height) / 1080;
  const force = strength * burst.level;
  const rows = tornRows(burst.id, 3 + Math.round(force * 7), height, (16 + 64 * force) * scale);
  const split = Math.max(1, Math.round((3 + 12 * force) * scale));
  const side = random(burst.id, 1) < 0.5 ? -1 : 1;
  return (
    <>
      <ChannelSplit
        red={side * split}
        blue={-side * Math.ceil(split / 2)}
        input="SourceGraphic"
        result="split"
      />
      <TornRows rows={rows} input="split" result="torn" />
      {posterizedBand(burst.id, height, force)}
    </>
  );
}

/** Half the bursts flatten one band of rows to four levels a channel. */
function posterizedBand(id: number, height: number, force: number): ReactNode {
  if (random(id, 2) > 0.5) return null;
  const bandHeight = randomInt(Math.round(height / 40), Math.round(height / 8), id, 3);
  const y = randomInt(0, height - bandHeight, id, 4);
  const levels = force > 0.5 ? '0 0.33 0.67 1' : '0 0.25 0.5 0.75 1';
  return (
    <>
      <feComponentTransfer in="torn" y={y} height={bandHeight} result="band">
        <feFuncR type="discrete" tableValues={levels} />
        <feFuncG type="discrete" tableValues={levels} />
        <feFuncB type="discrete" tableValues={levels} />
      </feComponentTransfer>
      <feMerge>
        <feMergeNode in="torn" />
        <feMergeNode in="band" />
      </feMerge>
    </>
  );
}

/**
 * The burst on this frame, if any. A drop or a play entrance starts one at once. Otherwise onset
 * bursts start on the rising edges of the trigger route sampled at each 0.2 s slot's start, so
 * they are at least two slots apart, under 3 per second, and every frame of a burst agrees.
 */
export function burstAt(frame: RenderFrame, config: GlitchConfig, strength: number): Burst | null {
  const { mix, timeSeconds } = frame;
  const event = eventBurst(mix, config);
  if (event) return event;
  if (!config.on.includes('onset') || nearEvent(mix, config)) return null;

  const slot = slotAt(timeSeconds, 1 / BURST_SLOT_SECONDS);
  if (timeSeconds - slot * BURST_SLOT_SECONDS >= ONSET_BURST_SECONDS) return null;
  const trigger = (index: number) => triggerAt(frame, index * BURST_SLOT_SECONDS);
  const fires = (index: number) =>
    trigger(index) * strength > 0.3 + 0.7 * random(config.seed, index, 0x0b);
  if (!startsBurst(slot, fires)) return null;
  return { id: hash(config.seed, slot), level: Math.min(1, trigger(slot)) };
}

/** The `fx-glitch-trigger` route's value at `time`; 0 without one. */
function triggerAt(frame: RenderFrame, time: number): number {
  const { project } = frame.composition;
  const context = {
    time: Math.max(0, time),
    fps: frame.fps,
    mix: frame.mix,
    analyzer: frame.analyzer,
    bpm: project.bpm,
    beatOffset: project.beatOffset,
  };
  return modulationAt(project.modulation, 'fx-glitch-trigger', context) ?? 0;
}

function eventBurst(mix: MixState, config: GlitchConfig): Burst | null {
  if (config.on.includes('drop')) {
    const drop = lastAnnotations(mix, 'drop')[0];
    if (drop && toSeconds(mix.time - drop.at) < DROP_BURST_SECONDS)
      return { id: hash(config.seed, 0xd0, drop.at), level: 1 };
  }
  if (!config.on.includes('entrance')) return null;
  const entering = mix.currentPlays.find(
    ({ run }) => run.from > 0 && toSeconds(mix.time - run.from) < ENTRANCE_BURST_SECONDS,
  );
  if (!entering) return null;
  return { id: hash(config.seed, 0xe0, entering.run.from), level: 0.7 };
}

/** Whether a drop or an entrance burst is close enough that an onset burst would crowd it. */
function nearEvent(mix: MixState, config: GlitchConfig): boolean {
  const near = (seconds: number) => seconds < BURST_CLEARANCE_SECONDS;
  if (
    config.on.includes('drop') &&
    (near(sinceAnnotation(mix, 'drop')) || near(untilAnnotation(mix, 'drop')))
  )
    return true;
  if (!config.on.includes('entrance')) return false;
  const entered = mix.currentPlays.some(
    ({ run }) => run.from > 0 && near(toSeconds(mix.time - run.from)),
  );
  const entering = mix.nextEntries.some((run) => near(toSeconds(run.from - mix.time)));
  return entered || entering;
}
