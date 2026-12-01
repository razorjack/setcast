import { createContext, useContext, type ReactNode } from 'react';
import { historyTimes, SILENCE, type AudioAnalyzer, type AudioFeatures } from '../audio/audio.ts';
import type { Announcement } from '../branding.ts';
import type { PerformanceState } from '../live/performance.ts';
import type { LiveCue } from '../live/cues.ts';
import type { SceneProject } from '../project.ts';
import type { MixState } from '../mix/timeline.ts';

export interface CompositionState {
  width: number;
  height: number;
  durationSeconds: number | null;
  project: SceneProject;
  /**
   * The frame's levels and controls; undefined when intensity and brightness are 1, every
   * control is 0 and the project sets no performance.
   */
  performance?: PerformanceState;
  /** Timed lines for the message line: the recorded project's, or the live session's. */
  announcements: readonly Announcement[];
  /** The live session's cues in capture order, from which its mix state derives; empty when recorded. */
  cues: readonly LiveCue[];
}

/** The contract between a renderer and every Setcast component. Renderer-agnostic by design. */
export interface RenderFrame {
  frame: number;
  fps: number;
  timeSeconds: number;
  audio: AudioFeatures;
  /** Features at other moments, for components that look back; see `useAudioHistory`. */
  analyzer: AudioAnalyzer;
  mix: MixState;
  composition: CompositionState;
  /** Resolved modulation targets, e.g. `{ 'bg-zoom': 1.04 }`. Exposed to CSS as `--mod-*`. */
  modulation: Record<string, number>;
}

const FrameContext = createContext<RenderFrame | null>(null);

export function FrameProvider({ frame, children }: { frame: RenderFrame; children: ReactNode }) {
  return <FrameContext value={frame}>{children}</FrameContext>;
}

export function useFrame(): RenderFrame {
  const frame = useContext(FrameContext);
  if (!frame) {
    throw new Error(
      'useFrame() called outside a <FrameProvider>. Setcast components must render inside a renderer adapter (or a test FrameProvider).',
    );
  }
  return frame;
}

export const useTime = (): number => useFrame().timeSeconds;
export const useAudioFeatures = (): AudioFeatures => useFrame().audio;
export const useMixState = (): MixState => useFrame().mix;
export const useComposition = (): CompositionState => useFrame().composition;
export const useModulation = (): Record<string, number> => useFrame().modulation;

export interface AudioMoment {
  time: number;
  audio: AudioFeatures;
}

/**
 * The audio at `count` moments over the last `seconds` (at most `HISTORY_SECONDS`), oldest first.
 * Moments before the set starts are silence.
 */
export const useAudioHistory = (seconds: number, count: number): AudioMoment[] =>
  audioHistory(useFrame(), seconds, count);

/** `useAudioHistory` for a component that already holds the frame and looks back only sometimes. */
export function audioHistory(
  { analyzer, timeSeconds }: RenderFrame,
  seconds: number,
  count: number,
): AudioMoment[] {
  return historyTimes(timeSeconds, seconds, count).map((time) => ({
    time,
    audio: time < 0 ? SILENCE : analyzer.featuresAt(time),
  }));
}
