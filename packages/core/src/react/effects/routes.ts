import type { MixDocument } from '../../mix/mix-schema.ts';
import { emptyMixState, Timeline, type MixState } from '../../mix/timeline.ts';
import { liveMixState } from '../../live/cues.ts';
import { modulationAt } from '../../modulation.ts';
import type { RenderFrame } from '../frame.tsx';

const timelines = new WeakMap<MixDocument, Timeline>();

/** One `Timeline` per mix document, built on first use. */
export function timelineOf(document: MixDocument): Timeline {
  let timeline = timelines.get(document);
  if (!timeline) {
    timeline = new Timeline(document);
    timelines.set(document, timeline);
  }
  return timeline;
}

/**
 * The value of the last mix route on `target` at `time`, with the mix as it stood then; undefined
 * without a route. A live scene derives that mix from the session's cues. Controls are the frame's
 * own, because a live session keeps no history of them.
 */
export function routeAt(frame: RenderFrame, target: string, time: number): number | undefined {
  const { project } = frame.composition;
  const context = {
    time: Math.max(0, time),
    fps: frame.fps,
    mix: mixAt(frame, time),
    analyzer: frame.analyzer,
    bpm: project.bpm,
    beatOffset: project.beatOffset,
    controls: frame.composition.performance?.controls,
  };
  return modulationAt(project.modulation, target, context);
}

/**
 * The mix at `time`. Before the start nothing has happened, so a lookback from the first frames
 * does not see an annotation or cue at time zero, live or in a replay.
 */
function mixAt(frame: RenderFrame, time: number): MixState {
  const { project, cues } = frame.composition;
  if (time < 0) return emptyMixState(0);
  if (project.mix) return timelineOf(project.mix).at(time);
  return liveMixState(time, cues);
}
