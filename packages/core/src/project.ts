import type { ResolvedPlugin } from './plugins.ts';
import type { PerformanceState, PerformanceEvent } from './live/performance.ts';
import type { SetEnvelope, SetTravel } from './audio/analysis.ts';
import type { BackgroundFit } from './background.ts';
import type { Announcement, Branding } from './branding.ts';
import type { MixDocument } from './mix/mix-schema.ts';
import type { ModRoute } from './modulation.ts';
import type { TracklistCounts } from './mix/tracklist.ts';
import type { EffectConfig } from './effects.ts';
import type { VisualizerConfig } from './visualizers.ts';

/**
 * Everything a renderer needs, fully resolved and JSON-serializable. Paths are relative to the
 * project directory, which the renderer serves as its public root.
 */
export type ResolvedProject = {
  title: string;
  /** Seconds added to the displayed clock and its endpoint, without shifting the timeline. */
  clockOffset: number;
  /** Displayed total duration, or null to use the offset plus audio duration. */
  clockTotal: number | null;
  audio: string;
  background: string | null;
  /** How art of another shape than the frame is shown; `auto` decides per image. */
  backgroundFit: BackgroundFit;
  theme: string;
  /** Base CSS + theme CSS (fonts inlined) + user CSS, in that order. */
  css: string;
  width: number;
  /** Omit the stage backdrop and preserve foreground alpha for compositing. */
  transparent?: boolean;
  height: number;
  fps: number;
  mix: MixDocument;
  presentation: 'playlist' | 'dj';
  /** Theme defaults followed by the project's own routes. */
  modulation: ModRoute[];
  /** The `visualizer:` entries in drawing order, each after its own schema filled in the defaults. */
  visualizers: VisualizerConfig[];
  /** The `effects:` entries in the order they apply, each after its own schema filled in the defaults. */
  effects: EffectConfig[];
  plugins?: ResolvedPlugin[];
  /**
   * The whole set's energy, when a visualizer draws it (`drawsWholeSet`). Loading a project leaves
   * it null; commands that render read the audio and fill it in.
   */
  envelope: SetEnvelope | null;
  /**
   * How far the music has carried the set, when the CSS reads `--travel-*` (`readsTravel`).
   * Loading a project leaves it null; commands that render read the audio and fill it in.
   */
  travel: SetTravel | null;
  /**
   * How long the now-playing panel stays up after a track change, and how long it takes to leave;
   * null when the project shows no panels.
   */
  panel: { dwell: number; fade: number } | null;
  /** How many listings the tracklist shows around the current one, or null when it is off. */
  tracklist: TracklistCounts | null;
  /** Tempo, or null when the project does not state one. */
  bpm: number | null;
  /** Seconds into the audio of a bar's first beat; `--bar` counts bars from it. */
  beatOffset: number;
  /** Logo, identity and rotating messages, or null when the project shows no branding. */
  branding: Branding | null;
  /** Timed lines in the message line, ordered by `at`. */
  announcements: Announcement[];
  /** Finite replay changes, resolved from saved live scene directories. */
  performance?: PerformanceState;
  automation?: PerformanceEvent[];
  scenes?: { at: number; scene: ResolvedLiveProject }[];
};

/** A live session: open-ended, with no recorded file or finite mix document. */
export type ResolvedLiveProject = Omit<
  ResolvedProject,
  'audio' | 'mix' | 'panel' | 'tracklist' | 'announcements'
> & {
  audio: null;
  mix: null;
  panel: null;
  tracklist: null;
  live: {
    sequence?: import('./live/sequence.ts').SceneSequence;
    projection?: import('./live/projection.ts').Projection;
    testPattern?: import('./live/test-pattern.ts').TestPatternConfig;
    beatTracking?: import('./audio/beat.ts').BeatTrackingConfig;
    midi?: import('./live/midi.ts').MidiConfig;
    clock: boolean;
    input: {
      device?: string;
      channels: [number, number] | null;
      gain: number;
      delay: number;
    };
  };
};

export type SceneProject = ResolvedProject | ResolvedLiveProject;

/** How a scene looks and moves: what a saved scene sets and recorded `scenes:` switch. */
export type SceneAppearance = Pick<
  ResolvedProject,
  | 'title'
  | 'background'
  | 'backgroundFit'
  | 'theme'
  | 'css'
  | 'visualizers'
  | 'effects'
  | 'plugins'
  | 'modulation'
  | 'bpm'
  | 'beatOffset'
  | 'branding'
>;

export function sceneAppearance(scene: SceneProject): SceneAppearance {
  return {
    title: scene.title,
    background: scene.background,
    backgroundFit: scene.backgroundFit,
    theme: scene.theme,
    css: scene.css,
    visualizers: scene.visualizers,
    effects: scene.effects,
    ...(scene.plugins ? { plugins: scene.plugins } : {}),
    modulation: scene.modulation,
    bpm: scene.bpm,
    beatOffset: scene.beatOffset,
    branding: scene.branding,
  };
}
