import { describe, expect, test } from 'vite-plus/test';
import { SILENCE, type AudioAnalyzer } from './audio/audio.ts';
import { normalizeMix } from './mix/mix.ts';
import { evaluateModulation, ModRouteSchema, modulationAt, modulationVars } from './modulation.ts';
import { Timeline } from './mix/timeline.ts';

const constant = (bass: number): AudioAnalyzer => ({ featuresAt: () => ({ ...SILENCE, bass }) });
const route = (over: object) =>
  ModRouteSchema.parse({ source: 'bass', target: 'bg-zoom', ...over });

const timeline = new Timeline(
  normalizeMix(
    {
      annotations: [
        { kind: 'drop', at: 10, intensity: 1 },
        { kind: 'drop', at: 20, intensity: 1 },
        { kind: 'drop', at: 50, intensity: 1 },
      ],
    },
    300,
  ),
);
/** A `ModContext` at `time`, with no tempo unless the test overrides one. */
const at = (time: number, analyzer: AudioAnalyzer = constant(0)) => ({
  time,
  fps: 30,
  mix: timeline.at(time),
  analyzer,
  bpm: null,
  beatOffset: 0,
});

describe('evaluateModulation', () => {
  test('beat and bar sources follow the tempo and rest at 0 without one', () => {
    const beat = route({ source: 'beat', range: [0, 1] });
    const bar = route({ source: 'bar', range: [0, 1] });
    const context = { ...at(0.75), bpm: 120, beatOffset: 0 };

    expect(evaluateModulation([beat], context)['bg-zoom']).toBeCloseTo(0.5);
    expect(evaluateModulation([bar], context)['bg-zoom']).toBeCloseTo(0.625);
    expect(evaluateModulation([beat], at(0.75))['bg-zoom']).toBe(0);
  });

  test('maps source through range and curve', () => {
    const context = at(1, constant(0.5));
    expect(evaluateModulation([route({ range: [1, 2] })], context)).toEqual({ 'bg-zoom': 1.5 });
    expect(evaluateModulation([route({ range: [1, 2], curve: 'pow2' })], context)).toEqual({
      'bg-zoom': 1.25,
    });
  });

  test('gated routes rest at range[0] outside their section', () => {
    const gated = route({ range: [1, 2], when: 'drop' });
    const analyzer = constant(1);

    expect(evaluateModulation([gated], at(5, analyzer))['bg-zoom']).toBe(1);
    expect(evaluateModulation([gated], at(11, analyzer))['bg-zoom']).toBe(2);
    expect(evaluateModulation([gated], at(51, analyzer))['bg-zoom']).toBe(2);
  });

  test('later routes override earlier ones with the same target, which are not evaluated', () => {
    let calls = 0;
    const counting: AudioAnalyzer = {
      featuresAt: () => {
        calls++;
        return { ...SILENCE, bass: 1 };
      },
    };
    const context = at(1, counting);
    const values = evaluateModulation(
      [route({ range: [0, 5] }), route({ range: [0, 9] })],
      context,
    );

    expect(values).toEqual({ 'bg-zoom': 9 });
    expect(calls).toBe(1);
  });

  test('smoothing does not depend on output frame rate', () => {
    const analyzer: AudioAnalyzer = {
      featuresAt: (time) => ({ ...SILENCE, bass: time >= 1 ? 1 : 0 }),
    };
    const patch = [route({ smooth: 0.1 })];
    expect(evaluateModulation(patch, { ...at(1, analyzer), fps: 30 })).toEqual(
      evaluateModulation(patch, { ...at(1, analyzer), fps: 60 }),
    );
  });

  test('smoothing averages the trailing window', () => {
    const analyzer: AudioAnalyzer = {
      featuresAt: (time) => ({ ...SILENCE, bass: time >= 1 ? 1 : 0 }),
    };
    const sharp = evaluateModulation([route({})], at(1, analyzer));
    const smooth = evaluateModulation([route({ smooth: 0.5 })], at(1, analyzer));
    expect(sharp['bg-zoom']).toBe(1);
    expect(smooth['bg-zoom']).toBeGreaterThan(0);
    expect(smooth['bg-zoom']).toBeLessThan(1);
  });

  test('smoothing uses a recency-weighted window and never queries negative audio time', () => {
    const requested: number[] = [];
    const analyzer: AudioAnalyzer = {
      featuresAt: (time) => {
        requested.push(time);
        return { ...SILENCE, bass: time >= 1 ? 1 : 0 };
      },
    };
    const patch = [route({ smooth: 0.1 })];
    expect(evaluateModulation(patch, at(1.05, analyzer))['bg-zoom']).toBeCloseTo(5 / 6);
    expect(requested).toHaveLength(3);
    for (const [index, time] of [1.05, 1, 0.95].entries()) {
      expect(requested[index]).toBeCloseTo(time, 12);
    }
    requested.length = 0;
    expect(evaluateModulation(patch, at(0.025, analyzer))['bg-zoom']).toBe(0);
    expect(requested).toEqual([0.025, 0, 0]);
  });

  test('audio smoothing, event ramps and tempo return the same values after arbitrary seeks', () => {
    const analyzer: AudioAnalyzer = {
      featuresAt: (time) => ({ ...SILENCE, bass: time >= 10 ? 1 : 0 }),
    };
    const patch = [
      route({ target: 'audio', smooth: 0.1 }),
      route({ target: 'since', source: 'since:drop', window: 4 }),
      route({ target: 'until', source: 'until:drop', window: 4 }),
      route({ target: 'beat', source: 'beat' }),
      route({ target: 'bar', source: 'bar' }),
    ];
    const expected = new Map([
      [9, { audio: 0, since: 0, until: 0.75, beat: 1, bar: 0.5 }],
      [10, { audio: 0.5, since: 1, until: 0, beat: 1, bar: 1 }],
      [11, { audio: 1, since: 0.75, until: 0, beat: 1, bar: 0.5 }],
      [19, { audio: 1, since: 0, until: 0.75, beat: 1, bar: 0.5 }],
      [20, { audio: 1, since: 1, until: 0, beat: 1, bar: 1 }],
      [21, { audio: 1, since: 0.75, until: 0, beat: 1, bar: 0.5 }],
    ]);
    for (const fps of [24, 30, 60]) {
      for (const time of [21, 9, 20, 10, 19, 11, 9, 21]) {
        expect(evaluateModulation(patch, { ...at(time, analyzer), fps, bpm: 120 })).toEqual(
          expected.get(time),
        );
      }
    }
  });

  test('schema rejects non-kebab targets and unknown sources', () => {
    expect(() => route({ target: 'bgZoom' })).toThrow(/kebab-case/);
    expect(() => route({ source: 'kick' })).toThrow();
    expect(() => route({ source: 'since:kick' })).toThrow();
  });
});

describe('timeline sources', () => {
  const decay = (over: object = {}) =>
    route({ source: 'since:drop', window: 4, range: [0, 1], ...over });

  test('since: is 1 at the event and 0 once the window has passed', () => {
    expect(evaluateModulation([decay()], at(10))['bg-zoom']).toBe(1);
    expect(evaluateModulation([decay()], at(11))['bg-zoom']).toBe(0.75);
    expect(evaluateModulation([decay()], at(14))['bg-zoom']).toBe(0);
    expect(evaluateModulation([decay()], at(30))['bg-zoom']).toBe(0);
  });

  test('until: climbs to the next event and releases when it lands', () => {
    const ramp = decay({ source: 'until:drop' });
    expect(evaluateModulation([ramp], at(14))['bg-zoom']).toBe(0);
    expect(evaluateModulation([ramp], at(17))['bg-zoom']).toBe(0.25);
    expect(evaluateModulation([ramp], at(19.9))['bg-zoom']).toBeCloseTo(0.975);
    expect(evaluateModulation([ramp], at(20))['bg-zoom']).toBe(0);
  });

  test('in: climbs over the window after a section starts and holds until another begins', () => {
    const sections = new Timeline(
      normalizeMix(
        {
          annotations: [
            { kind: 'breakdown', at: 10 },
            { kind: 'drop', at: 30, intensity: 1 },
          ],
        },
        60,
      ),
    );
    const held = route({ source: 'in:breakdown', window: 4 });
    const value = (time: number) =>
      evaluateModulation([held], { ...at(time), mix: sections.at(time) })['bg-zoom'];

    expect(value(9)).toBe(0);
    expect(value(11)).toBe(0.25);
    expect(value(29)).toBe(1);
    expect(value(30)).toBe(0);
  });

  test('an event that never happens rests at range[0]', () => {
    const never = decay({ source: 'since:rewind', range: [0.2, 1] });
    expect(evaluateModulation([never], at(10))['bg-zoom']).toBe(0.2);
  });

  test('curve shapes the ramp', () => {
    const curved = decay({ curve: 'pow2' });
    expect(evaluateModulation([curved], at(12))['bg-zoom']).toBe(0.25);
  });
});

test('modulationAt evaluates the last mix route on a target at any moment', () => {
  const analyzer: AudioAnalyzer = { featuresAt: (time) => ({ ...SILENCE, onset: time / 10 }) };
  const patch = [
    route({ source: 'bass', target: 'fx-glitch-trigger' }),
    route({ source: 'onset', target: 'fx-glitch-trigger' }),
    route({ source: 'onset', target: 'fx-glitch-trigger', scope: 'play' }),
  ];
  expect(modulationAt(patch, 'fx-glitch-trigger', at(5, analyzer))).toBe(0.5);
  expect(modulationAt(patch, 'fx-other', at(5, analyzer))).toBeUndefined();
});

test('modulationVars prefixes and rounds', () => {
  expect(modulationVars({ 'bg-zoom': 1.23456789 })).toEqual({ '--mod-bg-zoom': '1.2346' });
});

test('play routes use local sections and run history while mix routes stay on the stage', () => {
  const mix = new Timeline(
    normalizeMix(
      {
        plays: [
          {
            id: 'a',
            title: 'A',
            contributions: [
              { from: 0, until: 20 },
              { from: 21, until: 100 },
            ],
          },
          { id: 'b', title: 'B', at: 0 },
        ],
        annotations: [
          { at: 10, kind: 'drop', participants: ['a'] },
          { at: 10, kind: 'breakdown', scope: { plays: ['b'] } },
        ],
      },
      100,
    ),
  );
  const routes = [
    route({ source: 'since:drop', window: 60 }),
    route({ source: 'since:drop', scope: 'play', window: 60 }),
  ];
  const state = mix.at(11);
  const context = { ...at(11), mix: state };
  expect(evaluateModulation(routes, context)['bg-zoom']).toBeCloseTo(59 / 60);
  expect(
    evaluateModulation(routes, { ...context, play: state.currentPlays[0] })['bg-zoom'],
  ).toBeCloseTo(59 / 60);
  expect(evaluateModulation(routes, { ...context, play: state.currentPlays[1] })['bg-zoom']).toBe(
    0,
  );
  const returned = mix.at(21);
  expect(
    evaluateModulation(routes, {
      ...context,
      time: 21,
      mix: returned,
      play: returned.currentPlays[0],
    })['bg-zoom'],
  ).toBe(0);
});
