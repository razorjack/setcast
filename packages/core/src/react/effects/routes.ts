import type { MixDocument } from '../../mix/mix-schema.ts';
import { emptyMixState, Timeline } from '../../mix/timeline.ts';
import { modulationAt } from '../../modulation.ts';
import { microseconds } from '../../time.ts';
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
 * without a route. A live scene has no mix timeline, so its timeline sources rest. Controls are
 * the frame's own, because a live session keeps no history of them.
 */
export function routeAt(frame: RenderFrame, target: string, time: number): number | undefined {
  const { project } = frame.composition;
  const moment = Math.max(0, time);
  const mix = project.mix
    ? timelineOf(project.mix).at(moment)
    : emptyMixState(microseconds(moment));
  const context = {
    time: moment,
    fps: frame.fps,
    mix,
    analyzer: frame.analyzer,
    bpm: project.bpm,
    beatOffset: project.beatOffset,
    controls: frame.composition.performance?.controls,
  };
  return modulationAt(project.modulation, target, context);
}
