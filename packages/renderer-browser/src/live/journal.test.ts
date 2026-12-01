import { expect, test } from 'vite-plus/test';
import type { PerformanceEvent, SessionEvent } from '@setcast/core';
import { JournalRecorder, type JournalOutcome } from './journal.tsx';

const levels = { intensity: 1, brightness: 1 };
const SAMPLE_RATE = 48000;
const ORIGIN = 48000;

/** A recorder that opens at sample 48000 and collects the events it would append. */
function recorder() {
  const props = {} as ConstructorParameters<typeof JournalRecorder>[0];
  const journal = new JournalRecorder(props, () => {});
  const events: SessionEvent[] = [];
  journal.event = (event) => {
    events.push(event);
    return Promise.resolve<JournalOutcome>({ journaled: true, sample: event.sample });
  };
  journal.starting = true;
  return { journal, events };
}

/** What `start` does once the journal file exists. */
function open(journal: JournalRecorder, atOrigin: PerformanceEvent) {
  journal.audio = { sampleRate: SAMPLE_RATE } as JournalRecorder['audio'];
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
  const strobe = journal.cue(ORIGIN + 7200, 'vj:strobe', { hue: 0.5 });
  journal.performance(second);
  const drop = journal.cue(ORIGIN + 9600, 'drop');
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
  const held = Array.from({ length: 13 }, (_, index) => journal.cue(ORIGIN + index, 'rewind'));
  expect(await held[12]).toMatchObject({ journaled: false, reason: 'opening-full' });
  open(journal, steady);
  expect(events.filter((event) => event.type === 'cue')).toHaveLength(12);
});

test('no journal means no journal outcome', () => {
  const { journal } = recorder();
  journal.starting = false;
  expect(journal.cue(ORIGIN, 'drop')).toBeNull();
});
