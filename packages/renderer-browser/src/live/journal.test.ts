import { expect, test } from 'vite-plus/test';
import type { PerformanceEvent, SessionEvent } from '@setcast/core';
import { JournalRecorder } from './journal.tsx';

const levels = { intensity: 1, brightness: 1 };
function opened(atOrigin: PerformanceEvent, opening: PerformanceEvent[] = []) {
  const props = {} as ConstructorParameters<typeof JournalRecorder>[0];
  const recorder = new JournalRecorder(props, () => {});
  const events: SessionEvent[] = [];
  recorder.event = (event) => events.push(event);
  recorder.starting = true;
  for (const ramp of opening) recorder.performance(ramp);
  recorder.starting = false;
  recorder.audio = { sampleRate: 48000 } as JournalRecorder['audio'];
  recorder.origin = 48000;
  recorder.initialPerformance(atOrigin);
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

test('ramps made while the journal opens are recorded where they began', () => {
  const steady = { at: 0, from: levels, to: levels, duration: 0 };
  const first = { at: 1.1, from: levels, to: { ...levels, controls: [1] }, duration: 0.15 };
  const second = {
    at: 1.2,
    from: { ...levels, controls: [2 / 3] },
    to: { ...levels, controls: [0.2] },
    duration: 0.15,
  };
  expect(opened(steady, [first, second])).toEqual([
    { type: 'performance', sample: 0, from: levels, to: levels, duration: 0 },
    { type: 'performance', sample: 4800, from: levels, to: first.to, duration: 0.15 },
    { type: 'performance', sample: 9600, from: second.from, to: second.to, duration: 0.15 },
  ]);
});
