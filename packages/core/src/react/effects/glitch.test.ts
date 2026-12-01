import { expect, test } from 'vite-plus/test';
import { SILENCE, type AudioAnalyzer } from '../../audio/audio.ts';
import { random } from '../../effect-random.ts';
import { GlitchConfigSchema } from '../../effects.ts';
import { normalizeMix } from '../../mix/mix.ts';
import { Timeline } from '../../mix/timeline.ts';
import { ModRouteSchema } from '../../modulation.ts';
import type { RenderFrame } from '../frame.tsx';
import { burstAt } from './Glitch.tsx';
import { routeAt } from './routes.ts';
import { liveMixState } from '../../live/cues.ts';

const FPS = 30;
const mix = normalizeMix(
  {
    plays: [
      { id: 'a', title: 'A', at: 0 },
      { id: 'b', title: 'B', at: 1.2 },
      { id: 'c', title: 'C', at: 2.9 },
    ],
    annotations: [1.033333, 1.3, 1.566667, 1.833333, 3.1].map((at) => ({
      kind: 'drop' as const,
      at,
    })),
  },
  30,
);
const timeline = new Timeline(mix);
const analyzer: AudioAnalyzer = {
  featuresAt: (time) => ({
    ...SILENCE,
    onset: random(7, Math.round(time * 5)),
    highs: random(8, Math.round(time * 30)),
  }),
};
const project = {
  mix,
  modulation: [
    ModRouteSchema.parse({ source: 'onset', target: 'fx-glitch-trigger' }),
    ModRouteSchema.parse({ source: 'highs', target: 'fx-glitch' }),
  ],
  bpm: null,
  beatOffset: 0,
};

function frameAt(frame: number): RenderFrame {
  const timeSeconds = frame / FPS;
  const composition = { project };
  return {
    frame,
    fps: FPS,
    timeSeconds,
    mix: timeline.at(timeSeconds),
    analyzer,
    composition,
  } as unknown as RenderFrame;
}

test('glitch bursts start at least 0.6 s apart, whether a drop, an entrance or an onset starts them, as strength moves', () => {
  const config = GlitchConfigSchema.parse({ name: 'glitch', seed: 0, amount: 1 });
  const starts: number[] = [];
  let previous: number | undefined;
  for (let frame = 0; frame < 30 * FPS; frame++) {
    const burst = burstAt(frameAt(frame), config);
    if (burst && burst.id !== previous) starts.push(frame / FPS);
    previous = burst?.id;
  }

  const startFrames = starts.map((start) => Math.round(start * FPS));
  expect(startFrames).toContain(31);
  expect(startFrames).toContain(87);
  expect(starts.length).toBeGreaterThan(8);
  for (const [index, start] of starts.entries()) {
    if (index > 0) expect(start - starts[index - 1]!).toBeGreaterThanOrEqual(0.6 - 1e-6);
  }
});

test('a live drop cue starts a glitch burst, and an earlier-moment route sees cues in its lookback', () => {
  const config = GlitchConfigSchema.parse({ name: 'glitch', seed: 0, amount: 1, on: ['drop'] });
  const live = {
    mix: null,
    modulation: [ModRouteSchema.parse({ source: 'since:drop', target: 'fx-glitch', window: 1 })],
    bpm: null,
    beatOffset: 0,
  };
  const cues = [{ at: 2, kind: 'drop' as const }];
  const liveFrame = (frame: number) =>
    ({
      frame,
      fps: FPS,
      timeSeconds: frame / FPS,
      mix: liveMixState(frame / FPS, cues),
      analyzer,
      composition: { project: live, cues },
    }) as unknown as RenderFrame;
  expect(burstAt(liveFrame(59), config)).toBeNull();
  expect(burstAt(liveFrame(60), config)?.force).toBe(1);
  expect(burstAt(liveFrame(66), config)).toBeNull();
  expect(routeAt(liveFrame(66), 'fx-glitch', 2.1)).toBeCloseTo(0.9);
  expect(routeAt(liveFrame(66), 'fx-glitch', 1.9)).toBe(0);
});

test('a lookback before the start sees no drop at time zero, in a recorded mix or live', () => {
  const modulation = [ModRouteSchema.parse({ source: 'since:drop', target: 'lock', window: 1 })];
  const atZero = normalizeMix(
    { plays: [{ id: 'a', title: 'A', at: 0 }], annotations: [{ kind: 'drop', at: 0 }] },
    30,
  );
  const cues = [{ at: 0, kind: 'drop' as const }];
  for (const mix of [atZero, null]) {
    const first = {
      frame: 0,
      fps: FPS,
      timeSeconds: 0,
      analyzer,
      composition: { project: { mix, modulation, bpm: null, beatOffset: 0 }, cues },
    } as unknown as RenderFrame;
    expect(routeAt(first, 'lock', 0)).toBe(1);
    expect(routeAt(first, 'lock', -0.05)).toBe(0);
  }
});
