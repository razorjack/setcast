import { describe, expect, test } from 'vite-plus/test';
import {
  CUE_WINDOW_SECONDS,
  cueProblem,
  MAX_CUE_KINDS,
  MAX_CUES,
  liveMixState,
  retainCues,
  withCue,
  withoutTiedSections,
  type CueKind,
  type LiveCue,
} from './cues.ts';
import { lastAnnotations, sinceAnnotation, type MixState } from '../mix/timeline.ts';
import { evaluateModulation, ModPatchSchema } from '../modulation.ts';
import { silentAnalyzer } from '../audio/audio.ts';

const cue = (at: number, kind: CueKind, data?: LiveCue['data']): LiveCue =>
  data === undefined ? { at, kind } : { at, kind, data };

/** Every cue added through `withCue`, as a session adds them. */
function session(cues: LiveCue[]): LiveCue[] {
  return cues.reduce<LiveCue[]>((held, next) => {
    const added = withCue(held, next);
    if ('refused' in added) throw new Error(added.message);
    return added.cues;
  }, []);
}

const section = (state: MixState) => state.mixSection && { ...state.mixSection };
/** The moment of a kind's latest group, which every reader of the mix state uses. */
const momentsOf = (group: { at: number }[]) => group[0]!.at;

describe('liveMixState', () => {
  const cues = [cue(1, 'drop'), cue(5, 'breakdown'), cue(7, 'rewind'), cue(9, 'section_end')];

  test('cues set the mix section under the timeline rules', () => {
    expect(section(liveMixState(0.5, cues))).toBeNull();
    expect(section(liveMixState(1, cues))).toEqual({ kind: 'drop', start: 1_000_000 });
    expect(section(liveMixState(6, cues))).toEqual({ kind: 'breakdown', start: 5_000_000 });
    expect(section(liveMixState(8, cues))).toEqual({ kind: 'breakdown', start: 5_000_000 });
    expect(section(liveMixState(10, cues))).toBeNull();
  });

  test('a query before a cue does not see it, and nothing is next', () => {
    const before = liveMixState(4, cues);
    expect(sinceAnnotation(before, 'drop')).toBe(3);
    expect(sinceAnnotation(before, 'rewind')).toBe(Infinity);
    expect(before.annotations.mix.next).toEqual({});
    expect(sinceAnnotation(liveMixState(0.5, cues), 'drop')).toBe(Infinity);
  });

  test('a live drop has intensity 1 and no participants; a namespaced cue keeps its data', () => {
    const state = liveMixState(3, [cue(1, 'drop'), cue(2, 'vj:strobe'), cue(2, 'vj:tint', [1])]);
    expect(lastAnnotations(state, 'drop')[0]).toMatchObject({ intensity: 1, scope: 'mix' });
    expect(lastAnnotations(state, 'drop')[0]).not.toHaveProperty('participants');
    expect(lastAnnotations(state, 'vj:strobe')[0]).toMatchObject({ data: null });
    expect(lastAnnotations(state, 'vj:tint')[0]).toMatchObject({ data: [1] });
    expect([state.currentPlays, state.listings, state.playCount]).toEqual([[], [], 0]);
  });

  test('tied cues of a kind form one group, as in the timeline', () => {
    const state = liveMixState(3, [cue(1, 'rewind'), cue(2, 'rewind'), cue(2, 'rewind')]);
    expect(lastAnnotations(state, 'rewind').map((annotation) => annotation.at)).toEqual([
      2_000_000, 2_000_000,
    ]);
  });

  test('a section cue followed by another at the same moment changes neither section nor since', () => {
    const tied = [cue(2, 'drop'), cue(10, 'drop'), cue(10, 'rewind'), cue(10, 'breakdown')];
    const state = liveMixState(11, tied);
    expect(section(state)).toEqual({ kind: 'breakdown', start: 10_000_000 });
    expect(sinceAnnotation(state, 'drop')).toBe(9);
    expect(sinceAnnotation(state, 'rewind')).toBe(1);
    const routes = ModPatchSchema.parse([
      { source: 'since:drop', target: 'flash', window: 10 },
      { source: 'in:breakdown', target: 'calm', window: 2 },
      { source: 'in:drop', target: 'lift' },
    ]);
    const context = { time: 11, fps: 30, analyzer: silentAnalyzer, bpm: null, beatOffset: 0 };
    expect(evaluateModulation(routes, { ...context, mix: state })).toEqual({
      flash: expect.closeTo(0.1),
      calm: 0.5,
      lift: 0,
    });
    expect(withoutTiedSections(tied).map((entry) => entry.kind)).toEqual([
      'drop',
      'rewind',
      'breakdown',
    ]);
  });

  test('cues out of capture order are a programming error', () => {
    expect(() => withCue([cue(5, 'drop')], cue(4, 'rewind'))).toThrow(
      'withCue() received a cue at 4 s after one at 5 s; add cues in capture order.',
    );
  });
});

describe('cue retention and limits', () => {
  test('a long-held section stays in force until the next cue of its kind', () => {
    const held = session([cue(0, 'breakdown'), cue(30, 'rewind'), cue(100, 'breakdown')]);
    const before = liveMixState(99.9, held);
    expect(section(before)).toEqual({ kind: 'breakdown', start: 0 });
    expect(sinceAnnotation(before, 'breakdown')).toBeCloseTo(99.9);
    expect(section(liveMixState(100, held))).toEqual({ kind: 'breakdown', start: 100_000_000 });
  });

  test('retention keeps the window and the latest cue of each kind from before it', () => {
    const full = [
      cue(0, 'drop'),
      cue(10, 'rewind'),
      cue(20, 'rewind'),
      cue(20, 'rewind'),
      cue(30, 'drop'),
      cue(31, 'vj:strobe'),
      cue(40, 'section_end'),
      cue(70, 'buildup'),
      cue(100, 'rewind'),
    ];
    const held = retainCues(full, 100);
    expect(held.map((entry) => `${entry.kind}@${entry.at}`)).toEqual([
      'rewind@20',
      'drop@30',
      'vj:strobe@31',
      'section_end@40',
      'buildup@70',
      'rewind@100',
    ]);
    const derived = (state: MixState) => ({
      section: section(state),
      last: Object.entries(state.annotations.mix.last).map(([kind, group]) => [
        kind,
        momentsOf(group),
      ]),
    });
    for (let time = 100 - CUE_WINDOW_SECONDS; time <= 100; time += 0.5)
      expect(derived(liveMixState(time, held))).toEqual(derived(liveMixState(time, full)));
  });

  test(`a session holds ${MAX_CUE_KINDS} kinds and refuses one more`, () => {
    const kinds = Array.from({ length: MAX_CUE_KINDS }, (_, index) => cue(0, `vj:k${index}`));
    const held = session(kinds);
    expect(withCue(held, cue(1, 'vj:k0'))).toHaveProperty('cues');
    expect(withCue(held, cue(1, 'vj:extra'))).toEqual({
      refused: 'kind-limit',
      message:
        'Cue vj:extra was refused: a session holds at most 256 cue kinds. Reuse the kinds you have, or restart capture to clear them.',
    });
  });

  test(`a session holds ${MAX_CUES} cues of the window and refuses one more`, () => {
    const many = Array.from({ length: MAX_CUES }, (_, index) => cue(index / 100, 'rewind'));
    const held = session(many);
    expect(withCue(held, cue(MAX_CUES / 100, 'rewind'))).toEqual({
      refused: 'cue-limit',
      message:
        'Cue rewind was refused: a session holds at most 4096 cues from the last 68 seconds. Fire fewer cues; a cue leaves the count 68 seconds after it unless it is the latest of its kind.',
    });
    expect(withCue(held, cue(CUE_WINDOW_SECONDS + 1, 'rewind'))).toHaveProperty('cues');
  });

  test('a burst of cues at one moment frees the limit once the window passes', () => {
    const burst = session(Array.from({ length: MAX_CUES }, () => cue(1, 'vj:a')));
    expect(withCue(burst, cue(2, 'vj:b'))).toHaveProperty('refused', 'cue-limit');
    const later = withCue(burst, cue(1 + CUE_WINDOW_SECONDS + 1, 'vj:b'));
    expect('cues' in later && later.cues).toEqual([cue(1, 'vj:a'), cue(70, 'vj:b')]);
  });

  test('an old tied group keeps its first cue, with its data and annotation id', () => {
    const tied = session([cue(1, 'vj:wash', 'red'), cue(1, 'vj:wash', 'blue')]);
    const before = lastAnnotations(liveMixState(2, tied), 'vj:wash')[0];
    const pruned = withCue(tied, cue(CUE_WINDOW_SECONDS + 2, 'rewind'));
    expect('cues' in pruned && pruned.cues).toEqual([cue(1, 'vj:wash', 'red'), cue(70, 'rewind')]);
    const after = 'cues' in pruned && lastAnnotations(liveMixState(70, pruned.cues), 'vj:wash');
    expect(after).toEqual([before]);
  });
});

test('cueProblem checks a kind and its data before a cue is fired', () => {
  expect(cueProblem('vj:strobe', { hue: 0.4 })).toBeNull();
  expect(cueProblem('drop', undefined)).toBeNull();
  expect(cueProblem('drop', 1)).toBe(
    'A drop cue carries no data; received 1. Only namespaced kinds such as vj:strobe carry data; fire it without data.',
  );
  expect(cueProblem('strobe', undefined)).toMatch(/^Cue kind "strobe" is not built in\./);
  expect(cueProblem('vj:big', 'x'.repeat(2000))).toMatch(/^Cue data is 2002 bytes of JSON/);
  expect(cueProblem('vj:nan', Number.NaN)).toMatch(/received NaN/);
});
