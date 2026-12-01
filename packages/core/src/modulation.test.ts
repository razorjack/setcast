import { describe, expect, test } from 'vite-plus/test';
import { BIN_COUNT, SILENCE, type AudioAnalyzer } from './audio/audio.ts';
import { normalizeMix } from './mix/mix.ts';
import {
  controlTargets,
  evaluateModulation,
  ModRouteSchema,
  modulationAt,
  modulationVars,
  parseSource,
  readsAudio,
} from './modulation.ts';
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

describe('source grammar', () => {
  const problem = (source: unknown) => {
    const parsed = ModRouteSchema.safeParse({ source, target: 'flash' });
    if (parsed.success) throw new Error(`${String(source)} was accepted`);
    return parsed.error.issues.map((issue) => issue.message).join('\n');
  };

  test('accepts built-in names, namespaced timeline kinds and bands', () => {
    for (const source of [
      'bass',
      'beat',
      'since:technique',
      'in:breakdown',
      'since:vj:strobe',
      'until:vj:strobe',
      'in:vj:strobe',
      'in:drop:x',
      'band:40-90',
      'band:30-16000',
      'band:62.5-125',
    ])
      expect(route({ source }).source).toBe(source);
  });

  test('classifies each source once, keeping built-in sections apart from namespaced spans', () => {
    expect(parseSource('rms')).toEqual({ kind: 'feature', feature: 'rms' });
    expect(parseSource('bar')).toEqual({ kind: 'tempo', unit: 'bar' });
    expect(parseSource('band:62.5-125')).toEqual({ kind: 'band', low: 62.5, high: 125 });
    expect(parseSource('since:drop')).toEqual({
      kind: 'timeline',
      direction: 'since',
      annotation: 'drop',
      custom: false,
    });
    expect(parseSource('until:vj:strobe')).toEqual({
      kind: 'timeline',
      direction: 'until',
      annotation: 'vj:strobe',
      custom: true,
    });
    expect(parseSource('in:buildup')).toEqual({ kind: 'section', section: 'buildup' });
    expect(parseSource('in:vj:strobe')).toEqual({ kind: 'span', annotation: 'vj:strobe' });
    expect(() => parseSource('kick')).toThrow(/parseSource\(\) received "kick".*ModRouteSchema/);
    expect(readsAudio({ source: 'band:40-90' })).toBe(true);
    expect(readsAudio({ source: 'since:vj:strobe' })).toBe(false);
  });

  test('names what is wrong with a near miss and how to write it', () => {
    expect(problem('kick')).toMatch(/^Unknown source "kick"\. Audio: .*band:<low>-<high>/);
    expect(problem(undefined)).toMatch(/^source is required\. Audio:/);
    expect(problem(42)).toMatch(
      /^source must be text, such as bass or band:40-90; received 42\. Audio:/,
    );
    expect(problem('since:vj')).toMatch(
      /^Source "since:vj" names no annotation kind\. Use a built-in kind \(drop, .*note\) or a namespaced kind with two parts, as in since:vj:strobe\.$/,
    );
    expect(problem('since:a:b:c')).toMatch(
      /^Source "since:a:b:c" names the kind "a:b:c", which has 3 parts\. A namespaced kind has exactly two nonempty parts/,
    );
    expect(problem('until:vj:')).toMatch(/which has 2 parts\. A namespaced kind has exactly two/);
    expect(problem('in:rewind')).toMatch(
      /^Source "in:rewind" names neither a section nor a namespaced kind\. in: holds a section until another begins \(in:drop, in:breakdown, in:buildup\)/,
    );
    expect(problem('in:note')).toMatch(/names neither a section nor a namespaced kind/);
    expect(problem('band:90-40')).toMatch(
      /^Source "band:90-40" has its low frequency \(90 Hz\) at or above its high one \(40 Hz\)\. Write the lower frequency first/,
    );
    expect(problem('band:10-90')).toMatch(
      /^Source "band:10-90" reaches outside 30 to 16000 Hz, the range of the spectrum bins\. Keep 30 <= low < high <= 16000\.$/,
    );
    expect(problem('band:40-20000')).toMatch(/reaches outside 30 to 16000 Hz/);
    expect(problem('band:40')).toMatch(
      /^Source "band:40" is not two frequencies\. Write band:<low>-<high> with two frequencies in Hz as plain numbers \(digits with an optional decimal part, no unit\)/,
    );
    expect(problem('band:40-90hz')).toMatch(
      /^Source "band:40-90hz" writes a unit or letters in its frequencies\. Write band:<low>-<high>/,
    );
    for (const source of ['band:4e1-90', 'band:-40-90', 'band:.5-90', 'band:40.-90'])
      expect(problem(source)).toMatch(/Write band:<low>-<high>/);
  });
});

describe('namespaced annotation kinds', () => {
  const vj = new Timeline(
    normalizeMix(
      {
        plays: [
          {
            id: 'a',
            title: 'A',
            contributions: [
              { from: 0, until: 40 },
              { from: 45, until: 100 },
            ],
          },
          { id: 'b', title: 'B', at: 0 },
        ],
        annotations: [
          { at: 10, kind: 'vj:strobe', data: null },
          { at: 30, kind: 'vj:strobe', data: null },
          { at: 20, kind: 'vj:strobe', scope: { plays: ['a'] }, data: null },
          { at: 50, kind: 'vj:wash', until: 70, data: null },
          { at: 55, kind: 'vj:wash', until: 60, data: null },
          { at: 35, kind: 'vj:wash', scope: { plays: ['a'] }, until: 50, data: null },
          { at: 48, kind: 'vj:wash', scope: { plays: ['a'] }, until: 52, data: null },
        ],
      },
      100,
    ),
  );
  const value = (over: object, time: number, play?: string) => {
    const mix = vj.at(time);
    const current = mix.currentPlays.find((entry) => entry.play.id === play);
    return evaluateModulation([route({ window: 4, ...over })], {
      ...at(time),
      mix,
      ...(current ? { play: current } : {}),
    })['bg-zoom'];
  };

  test('since: and until: on a mix kind, before the first, between two and after the last', () => {
    const since = { source: 'since:vj:strobe' };
    const until = { source: 'until:vj:strobe' };
    expect(value(since, 5)).toBe(0);
    expect(value(until, 5)).toBe(0);
    expect(value(until, 8)).toBe(0.5);
    expect(value(since, 10)).toBe(1);
    expect(value(since, 11)).toBe(0.75);
    expect(value(since, 20)).toBe(0);
    expect(value(until, 28)).toBe(0.5);
    expect(value(since, 31)).toBe(0.75);
    expect(value(until, 31)).toBe(0);
  });

  test('until: is 0 on the moment an annotation lands, also with another within the window', () => {
    const close = new Timeline(
      normalizeMix(
        {
          annotations: [
            { at: 10, kind: 'vj:strobe', data: null },
            { at: 11, kind: 'vj:strobe', data: null },
            { at: 30, kind: 'drop' },
            { at: 31, kind: 'drop' },
          ],
        },
        60,
      ),
    );
    const value = (source: string, time: number) =>
      evaluateModulation([route({ source, window: 2 })], { ...at(time), mix: close.at(time) })[
        'bg-zoom'
      ];
    expect(value('until:vj:strobe', 9.5)).toBe(0.75);
    expect(value('until:vj:strobe', 10)).toBe(0);
    expect(value('until:vj:strobe', 10.5)).toBe(0.75);
    expect(value('until:vj:strobe', 11)).toBe(0);
    expect(value('until:drop', 30)).toBe(0);
    expect(value('until:drop', 30.5)).toBe(0.75);
  });

  test('play routes read the annotations scoped to their play and reset with its run', () => {
    const since = { source: 'since:vj:strobe', scope: 'play', window: 60 };
    expect(value(since, 15, 'a')).toBe(0);
    expect(value(since, 21, 'a')).toBeCloseTo(59 / 60);
    expect(value(since, 21, 'b')).toBe(0);
    expect(value(since, 46, 'a')).toBe(0);
    const until = { source: 'until:vj:strobe', scope: 'play' };
    expect(value(until, 17, 'a')).toBe(0.25);
  });

  test('in: follows active spans, the earliest of overlapping ones, and ends at until', () => {
    const held = { source: 'in:vj:wash' };
    expect(value(held, 49)).toBe(0);
    expect(value(held, 51)).toBe(0.25);
    expect(value(held, 56)).toBe(1);
    expect(value(held, 69)).toBe(1);
    expect(value(held, 70)).toBe(0);
  });

  test('play-scoped in: reads spans that started within the current run', () => {
    const held = { source: 'in:vj:wash', scope: 'play' };
    expect(value(held, 39, 'a')).toBe(1);
    expect(value(held, 46, 'a')).toBe(0);
    expect(value(held, 49, 'a')).toBe(0.25);
    expect(value(held, 49, 'b')).toBe(0);
  });

  test('modulationAt samples a namespaced kind with the mix of the moment it is given', () => {
    const patch = [route({ source: 'since:vj:strobe', target: 'fx-x', window: 4 })];
    expect(modulationAt(patch, 'fx-x', { ...at(12), mix: vj.at(12) })).toBe(0.5);
    expect(modulationAt(patch, 'fx-x', { ...at(31), mix: vj.at(31) })).toBe(0.75);
  });
});

describe('band sources', () => {
  const bins = (level: (bin: number) => number) => ({
    ...SILENCE,
    bins: Array.from({ length: BIN_COUNT }, (_, bin) => level(bin)),
  });

  test('reads the weighted level of the bins, smoothed like the features', () => {
    const lowOnly: AudioAnalyzer = { featuresAt: () => bins((bin) => (bin < 16 ? 1 : 0)) };
    const kick = route({ source: 'band:40-90' });
    expect(evaluateModulation([kick], at(1, lowOnly))['bg-zoom']).toBe(1);
    expect(evaluateModulation([route({ source: 'band:2000-8000' })], at(1, lowOnly))).toEqual({
      'bg-zoom': 0,
    });
    const rising: AudioAnalyzer = {
      featuresAt: (time) => bins(() => (time >= 1 ? 1 : 0)),
    };
    const smooth = evaluateModulation([route({ source: 'band:40-90', smooth: 0.5 })], {
      ...at(1, rising),
    })['bg-zoom']!;
    expect(smooth).toBeGreaterThan(0);
    expect(smooth).toBeLessThan(1);
  });
});

describe('control sources', () => {
  test('parse and validate control:1 to control:8, naming each near miss', () => {
    expect(route({ source: 'control:1' }).source).toBe('control:1');
    expect(route({ source: 'control:8' }).source).toBe('control:8');
    expect(parseSource('control:3')).toEqual({ kind: 'control', control: 3 });
    expect(readsAudio({ source: 'control:1' })).toBe(false);
    const problem = (source: string) => {
      const parsed = ModRouteSchema.safeParse({ source, target: 'flash' });
      if (parsed.success) throw new Error(`${source} was accepted`);
      return parsed.error.issues.map((issue) => issue.message).join('\n');
    };
    for (const source of ['control:0', 'control:9', 'control:', 'control:1.5', 'control:x'])
      expect(problem(source)).toBe(
        `Source "${source}" names no control. Write control:<n> with n a whole number from 1 to 8, without leading zeros, for example control:1; control 1 is the first entry of performance.controls.`,
      );
    expect(problem('controls:1')).toMatch(/^Unknown source "controls:1"\. .*Live: control:<n>/);
  });

  test('read the context controls in mix and play scope, unscaled, with missing ones at 0', () => {
    const routes = [
      route({ source: 'control:2', target: 'knob', range: [1, 3] }),
      route({ source: 'control:5', target: 'unset' }),
      route({ source: 'control:2', target: 'panel', scope: 'play' }),
    ];
    const context = { ...at(11, constant(1)), controls: [0, 0.25] };
    expect(evaluateModulation(routes, context)).toEqual({ knob: 1.5, unset: 0 });
    expect(evaluateModulation(routes, at(11))).toEqual({ knob: 1, unset: 0 });
    const plays = new Timeline(normalizeMix({ plays: [{ id: 'a', title: 'A', at: 0 }] }, 100));
    const mix = plays.at(11);
    expect(evaluateModulation(routes, { ...context, mix, play: mix.currentPlays[0] })).toEqual({
      panel: 0.25,
    });
    expect(modulationAt(routes, 'knob', context)).toBe(1.5);
  });

  test('controlTargets lists the controls effective live routes read, with their targets', () => {
    const routes = [
      route({ source: 'control:3', target: 'glow' }),
      route({ source: 'control:1', target: 'fx-grain' }),
      route({ source: 'control:1', target: 'zoom' }),
      route({ source: 'control:1', target: 'zoom', scope: 'play' }),
      route({ source: 'control:2', target: 'glow' }),
      route({ source: 'control:4', target: 'panel', scope: 'play' }),
      route({ source: 'control:5', target: 'drop', when: 'drop' }),
    ];
    expect(controlTargets(routes)).toEqual([
      { control: 1, targets: ['fx-grain', 'zoom'] },
      { control: 2, targets: ['glow'] },
      { control: 5, targets: ['drop'] },
    ]);
    expect(controlTargets([route({})])).toEqual([]);
  });
});
