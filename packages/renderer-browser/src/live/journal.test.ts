import { expect, test } from 'vite-plus/test';
import type { PerformanceEvent, SessionEvent } from '@setcast/core';
import { JournalRecorder, type JournalOutcome } from './journal.tsx';

const levels = { intensity: 1, brightness: 1 };
const SAMPLE_RATE = 48000;
const ORIGIN = 48000;
const clock = { sampleRate: SAMPLE_RATE, capturedTime: 1.25 };
const capture = clock as JournalRecorder['audio'];

/**
 * A recorder that is opening on `capture` at sample 48000. It collects the events it would append,
 * the scene writes it would queue and its notices.
 */
function recorder() {
  const notices: string[] = [];
  const input = { capture: { audio: capture } };
  const props = {
    input,
    report: (notice: string) => notices.push(notice),
  } as unknown as ConstructorParameters<typeof JournalRecorder>[0];
  const journal = new JournalRecorder(props, () => {});
  const events: SessionEvent[] = [];
  journal.event = (event) => {
    events.push(event);
    return Promise.resolve<JournalOutcome>({ journaled: true, sample: event.sample });
  };
  const scenes: number[] = [];
  journal.enqueue = (sample) => {
    scenes.push(sample);
    return Promise.resolve<JournalOutcome>({ journaled: true, sample });
  };
  journal.audio = capture;
  journal.starting = true;
  return { journal, events, scenes, notices, input };
}

const selection = {} as JournalRecorder['props']['selection'];
const art = { kind: 'none' } as JournalRecorder['props']['art'];

/** What `start` does once the journal file exists. */
function open(journal: JournalRecorder, atOrigin: PerformanceEvent) {
  journal.origin = ORIGIN;
  journal.active = true;
  journal.starting = false;
  journal.initialPerformance(atOrigin);
  journal.recordOpening();
}

function opened(atOrigin: PerformanceEvent, opening: PerformanceEvent[] = []) {
  const { journal, events } = recorder();
  for (const ramp of opening) journal.performance(ramp);
  open(journal, atOrigin);
  return events;
}

test('the journal starts from the ramp in progress at its origin', () => {
  const ramp = { at: 0.5, from: levels, to: { ...levels, controls: [1] }, duration: 1 };
  expect(opened(ramp)).toEqual([
    {
      type: 'performance',
      sample: 0,
      from: { ...levels, controls: [0.5] },
      to: ramp.to,
      duration: 0.5,
    },
  ]);
});

const steady = { at: 0, from: levels, to: levels, duration: 0 };
const first = { at: 1.1, from: levels, to: { ...levels, controls: [1] }, duration: 0.15 };
const second = {
  at: 1.2,
  from: { ...levels, controls: [2 / 3] },
  to: { ...levels, controls: [0.2] },
  duration: 0.15,
};

test('ramps made while the journal opens are recorded where they began', () => {
  expect(opened(steady, [first, second])).toEqual([
    { type: 'performance', sample: 0, from: levels, to: levels, duration: 0 },
    { type: 'performance', sample: 4800, from: levels, to: first.to, duration: 0.15 },
    { type: 'performance', sample: 9600, from: second.from, to: second.to, duration: 0.15 },
  ]);
});

test('cues fired while the journal opens are journaled in sample order with the ramps', async () => {
  const { journal, events } = recorder();
  journal.performance(first);
  const strobe = journal.cue(ORIGIN + 7200, 'vj:strobe', { hue: 0.5 }, capture);
  journal.performance(second);
  const drop = journal.cue(ORIGIN + 9600, 'drop', undefined, capture);
  open(journal, steady);
  expect(events.map((event) => [event.type, event.sample])).toEqual([
    ['performance', 0],
    ['performance', 4800],
    ['cue', 7200],
    ['performance', 9600],
    ['cue', 9600],
  ]);
  expect(events[2]).toEqual({ type: 'cue', sample: 7200, kind: 'vj:strobe', data: { hue: 0.5 } });
  expect(await strobe).toEqual({ journaled: true, sample: 7200 });
  expect(await drop).toEqual({ journaled: true, sample: 9600 });
});

test('a journal holds 12 cues while it opens and reports each one beyond', async () => {
  const { journal, events } = recorder();
  const held = Array.from({ length: 13 }, (_, index) =>
    journal.cue(ORIGIN + index, 'rewind', undefined, capture),
  );
  expect(await held[12]).toMatchObject({ journaled: false, reason: 'opening-full' });
  open(journal, steady);
  expect(events.filter((event) => event.type === 'cue')).toHaveLength(12);
});

test('no journal means no journal outcome', () => {
  const { journal } = recorder();
  journal.starting = false;
  expect(journal.cue(ORIGIN, 'drop', undefined, capture)).toBeNull();
});

test('a cue from a capture started while the journal opens is not journaled', async () => {
  const { journal, events } = recorder();
  const restarted = { sampleRate: SAMPLE_RATE } as JournalRecorder['audio'];
  const before = journal.cue(ORIGIN + 100, 'rewind', undefined, capture);
  const after = journal.cue(200, 'drop', undefined, restarted);
  open(journal, steady);
  expect(events.filter((event) => event.type === 'cue')).toEqual([
    { type: 'cue', sample: 100, kind: 'rewind' },
  ]);
  expect(await before).toEqual({ journaled: true, sample: 100 });
  expect(await after).toMatchObject({ journaled: false, reason: 'capture-changed' });
});

test('scenes that reach output while the journal opens are recorded at their samples', () => {
  const { journal, events, scenes } = recorder();
  journal.scene(selection, art);
  journal.performance(second);
  open(journal, steady);
  expect(scenes).toEqual([12000]);
  expect(events.map((event) => event.sample)).toEqual([0, 9600]);
});

test('a journal holds two scene changes while it opens and reports one beyond', () => {
  const { journal, scenes, notices } = recorder();
  for (const capturedTime of [1.1, 1.2, 1.3]) {
    clock.capturedTime = capturedTime;
    journal.scene(selection, art);
  }
  clock.capturedTime = 1.25;
  open(journal, steady);
  expect(scenes).toEqual([9600, 14400]);
  expect(notices).toEqual([
    'The journal was still opening when 3 scenes reached output, so it did not record the earliest of them. Its replay shows the scene before that one until the next recorded change; change scenes after the journal shows Recording events.',
  ]);
});

test('ramps and scenes from a capture started while the journal opens are not journaled', () => {
  const { journal, events, scenes, input } = recorder();
  journal.performance(first);
  input.capture.audio = { sampleRate: SAMPLE_RATE, capturedTime: 1 } as JournalRecorder['audio'];
  journal.performance(second);
  journal.scene(selection, art);
  open(journal, steady);
  expect(events.map((event) => event.sample)).toEqual([0, 4800]);
  expect(scenes).toEqual([]);
});

test('a failed write stops the journal and names the file, the entry and its sample', async () => {
  const notices: string[] = [];
  const props = {
    input: { capture: { audio: capture } },
    report: (notice: string) => notices.push(notice),
  };
  const journal = new JournalRecorder(props as unknown as JournalRecorder['props'], () => {});
  journal.file = 'journal-1.jsonl';
  journal.active = true;
  const outcome = journal.enqueue(4800, 'cue drop', () => Promise.reject(new Error('Disk full')));
  const message =
    'Journal journal-1.jsonl stopped: the cue drop at sample 4800 was not written (Disk full). The lines before it remain in the file. Check that the project directory is writable and has free space, then start a new journal.';
  expect(await outcome).toEqual({ journaled: false, reason: 'failed', message });
  expect(notices).toEqual([message]);
  expect(journal.active).toBe(false);
});
