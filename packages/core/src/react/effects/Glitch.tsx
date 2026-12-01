import type { ReactNode } from 'react';
import {
  BURST_SLOT_SECONDS,
  BURST_SPACING_SECONDS,
  ONSET_BURST_SECONDS,
  hash,
  random,
  randomInt,
  slotAt,
  spacedEvents,
  startsBurst,
  tornRows,
} from '../../effect-random.ts';
import type { GlitchConfig, GlitchTrigger } from '../../effects.ts';
import { withoutTiedSections, type LiveCue } from '../../live/cues.ts';
import type { MixDocument } from '../../mix/mix-schema.ts';
import { microseconds, toSeconds } from '../../time.ts';
import type { EffectFrame } from '../effects.tsx';
import type { RenderFrame } from '../frame.tsx';
import { ChannelSplit, TornRows } from './distortion.tsx';
import { routeAt, timelineOf } from './routes.ts';

/** How long a burst holds its one pattern after a drop, and after a play enters. */
const DROP_BURST_SECONDS = 0.2;
const ENTRANCE_BURST_SECONDS = 0.13;

/** One burst: a pattern id and how hard it hits, its trigger times the strength, 0..1. */
interface Burst {
  id: number;
  force: number;
}

/**
 * Digital breakup in short bursts: rows shifted by whole pixels, the channels split and a band
 * posterized. A burst holds one pattern; between bursts there is no filter at all.
 */
export function glitchFilter({ config, frame }: EffectFrame<GlitchConfig>): ReactNode {
  const burst = burstAt(frame, config);
  if (!burst) return null;
  const { width, height } = frame.composition;
  const scale = Math.min(width, height) / 1080;
  const { force } = burst;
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

/** A drop or an entrance that starts a burst: `at` in seconds, `from` and `until` in µs. */
interface GlitchEvent {
  at: number;
  from: number;
  until: number;
  id: number;
  level: number;
}

/**
 * The burst on this frame, if any. A drop or an entrance starts one at once. Otherwise onset
 * bursts start where the trigger route, sampled at each 0.2 s slot's start, fires after two
 * quiet slots. Every burst starts at least 0.6 s after the one before it, so no second holds more
 * than two, and every frame of a burst agrees.
 */
export function burstAt(frame: RenderFrame, config: GlitchConfig): Burst | null {
  const { mix, timeSeconds } = frame;
  const events = glitchEvents(frame.composition, config.on);
  const event = events.findLast((candidate) => candidate.from <= mix.time);
  if (event && mix.time < event.until) {
    const force = event.level * strengthAt(frame, config, event.at);
    return { id: hash(config.seed, event.id), force };
  }
  if (!config.on.includes('onset')) return null;

  const slot = slotAt(timeSeconds, 1 / BURST_SLOT_SECONDS);
  const start = slot * BURST_SLOT_SECONDS;
  if (timeSeconds - start >= ONSET_BURST_SECONDS || crowds(events, start)) return null;
  const force = (index: number) =>
    Math.min(1, triggerAt(frame, index * BURST_SLOT_SECONDS)) *
    strengthAt(frame, config, index * BURST_SLOT_SECONDS);
  const fires = (index: number) => force(index) > 0.3 + 0.7 * random(config.seed, index, 0x0b);
  if (!startsBurst(slot, fires)) return null;
  return { id: hash(config.seed, slot), force: force(slot) };
}

/**
 * The effect's strength at `time`, as the stage computes it for the current frame, so a route on
 * `fx-glitch` cannot reopen a slot that was quiet when it passed.
 */
function strengthAt(frame: RenderFrame, config: GlitchConfig, time: number): number {
  const strength = config.amount * (routeAt(frame, 'fx-glitch', time) ?? 1);
  return Math.min(1, Math.max(0, strength));
}

/** Whether a drop or an entrance burst starts within the burst spacing of `time`. */
function crowds(events: readonly GlitchEvent[], time: number): boolean {
  const moment = microseconds(time);
  const spacing = microseconds(BURST_SPACING_SECONDS);
  return events.some((event) => Math.abs(event.from - moment) < spacing);
}

/** The `fx-glitch-trigger` route's value at `time`; 0 without a route. */
function triggerAt(frame: RenderFrame, time: number): number {
  return routeAt(frame, 'fx-glitch-trigger', time) ?? 0;
}

const eventLists = new WeakMap<MixDocument | readonly LiveCue[], Map<string, GlitchEvent[]>>();

/**
 * The spaced drop and entrance bursts of a mix, or of a live session's drop cues, computed once
 * per document or cue list and trigger list. A live session knows no drop before its cue, so an
 * onset burst just before a drop cue is not held back as it is in the replay.
 */
function glitchEvents(
  { project, cues }: RenderFrame['composition'],
  on: readonly GlitchTrigger[],
): GlitchEvent[] {
  const source = project.mix ?? cues;
  let byTriggers = eventLists.get(source);
  if (!byTriggers) {
    byTriggers = new Map();
    eventLists.set(source, byTriggers);
  }
  const key = on.join(' ');
  let events = byTriggers.get(key);
  if (!events) {
    const collected = project.mix ? collectEvents(project.mix, on) : cueEvents(cues, on);
    events = spacedEvents(collected, BURST_SPACING_SECONDS);
    byTriggers.set(key, events);
  }
  return events;
}

/** A live session's drop cues, without those that the replay discards. */
function cueEvents(cues: readonly LiveCue[], on: readonly GlitchTrigger[]): GlitchEvent[] {
  if (!on.includes('drop')) return [];
  return withoutTiedSections(cues)
    .filter((cue) => cue.kind === 'drop')
    .map((cue) => glitchEvent(microseconds(cue.at), DROP_BURST_SECONDS, 0xd0, 1));
}

/** Mix drops and play entrances, sorted by time, a drop first where both fall together. */
function collectEvents(document: MixDocument, on: readonly GlitchTrigger[]): GlitchEvent[] {
  const events: GlitchEvent[] = [];
  if (on.includes('drop')) {
    for (const annotation of document.annotations) {
      if (annotation.kind !== 'drop' || annotation.scope !== 'mix') continue;
      events.push(glitchEvent(annotation.at, DROP_BURST_SECONDS, 0xd0, 1));
    }
  }
  if (on.includes('entrance')) {
    for (const run of timelineOf(document).runs) {
      if (run.from > 0) events.push(glitchEvent(run.from, ENTRANCE_BURST_SECONDS, 0xe0, 0.7));
    }
  }
  return events.sort((left, right) => left.at - right.at || right.level - left.level);
}

function glitchEvent(from: number, seconds: number, salt: number, level: number): GlitchEvent {
  return {
    at: toSeconds(from),
    from,
    until: from + microseconds(seconds),
    id: hash(salt, from),
    level,
  };
}
