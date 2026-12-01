import { expect, test } from 'vite-plus/test';
import type { PerformanceEvent, SessionEvent } from '@setcast/core';
import { JournalRecorder } from './journal.tsx';

const levels = { intensity: 1, brightness: 1 };
function opened(ramp: PerformanceEvent) {
  const props = { performance: () => ramp } as unknown as ConstructorParameters<
    typeof JournalRecorder
  >[0];
  const recorder = new JournalRecorder(props, () => {});
  const events: SessionEvent[] = [];
  recorder.audio = { sampleRate: 48000 } as JournalRecorder['audio'];
  recorder.origin = 48000;
  recorder.event = (event) => events.push(event);
  recorder.initialPerformance();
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

test('a ramp that began while the journal opened is held, then recorded where it began', () => {
  const ramp = { at: 1.5, from: levels, to: { ...levels, controls: [1] }, duration: 0.15 };
  expect(opened(ramp)).toEqual([
    { type: 'performance', sample: 0, from: levels, to: levels, duration: 0 },
    { type: 'performance', sample: 24000, from: levels, to: ramp.to, duration: 0.15 },
  ]);
});
