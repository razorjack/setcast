import { expect, test } from 'vite-plus/test';
import {
  AutomationSchema,
  DEFAULT_PERFORMANCE,
  PerformanceSchema,
  controlLevel,
  nextBar,
  rampAt,
  withControl,
  performanceAnalyzer,
  performanceAt,
} from './performance.ts';
import { SILENCE } from '../audio/audio.ts';
import { SessionEventSchema, readSession, replayEvents, type SessionHeader } from './journal.ts';

const from = DEFAULT_PERFORMANCE;
const to = { intensity: 2, brightness: 0 };
test('performance ramps are random-access, replaceable and validated', () => {
  const first = { at: 2, from, to, duration: 2 };
  const events = [
    first,
    { at: 3, from: { intensity: 1.5, brightness: 0.5 }, to: from, duration: 1 },
  ];
  expect(performanceAt(from, events, 4)).toEqual(from);
  expect(performanceAt(from, events, 2.5)).toEqual({ intensity: 1.25, brightness: 0.75 });
  expect(performanceAt(from, events, 3.5)).toEqual({ intensity: 1.25, brightness: 0.75 });
  expect(performanceAt(from, events, 0)).toBe(from);
  expect(performanceAt(from, [], 100)).toBe(from);
  expect(performanceAt(from, [...events, { at: 3, from, to, duration: 0 }], 3)).toEqual(to);
  expect(() => AutomationSchema.parse([...events].reverse())).toThrow('ordered by at');
  expect(() => AutomationSchema.parse([{ ...first, to: { ...to, brightness: 2 } }])).toThrow(
    'brightness',
  );
  expect(nextBar(2.1, 120, 0)).toBe(4);
  expect(nextBar(2, 120, 0)).toBe(2);
  expect(nextBar(2.1, null, 0)).toBe(2.1);
});

test('visual intensity preserves raw input and scales history and signed waveforms', () => {
  const audio = {
    ...SILENCE,
    bass: 0.8,
    bins: [0.2, 0.8],
    wave: { left: [-0.8, 0.8], right: [-0.2, 0.2] },
  };
  const analyzer = { featuresAt: () => audio };
  expect(performanceAnalyzer(analyzer, 1)).toBe(analyzer);
  const scaled = performanceAnalyzer(analyzer, 2).featuresAt(1);
  expect(scaled.bass).toBe(1);
  expect(scaled.bins).toEqual([0.4, 1]);
  expect(scaled.wave.left).toEqual([-1, 1]);
  expect(audio.bass).toBe(0.8);
  expect(audio.wave.left).toEqual([-0.8, 0.8]);
});

test('trimmed replay resumes the remaining part of a ramp', () => {
  const header: SessionHeader = {
    type: 'session',
    version: 1,
    sampleRate: 48000,
    captureId: 'test',
    originSample: 0,
    startedAt: '2026-10-22T10:00:00Z',
  };
  const replay = replayEvents(
    header,
    [{ type: 'performance', sample: 0, from, to, duration: 2 }],
    -1,
    5,
  );
  expect(replay.automation).toEqual([
    { at: 0, from: { intensity: 1.5, brightness: 0.5 }, to, duration: 1 },
  ]);
  expect(performanceAt(from, replay.automation, 0.5)).toEqual({
    intensity: 1.75,
    brightness: 0.25,
  });
});

test('controls are optional levels, control 1 first, validated with written errors', () => {
  expect(PerformanceSchema.parse({})).toEqual({ intensity: 1, brightness: 1 });
  expect(PerformanceSchema.parse({ controls: [0.5, 0, 1] }).controls).toEqual([0.5, 0, 1]);
  const problem = (input: unknown) => {
    const parsed = PerformanceSchema.safeParse(input);
    if (parsed.success) throw new Error(`${JSON.stringify(input)} was accepted`);
    return parsed.error.issues.map((issue) => issue.message).join('\n');
  };
  expect(problem({ controls: Array.from({ length: 9 }, () => 0) })).toBe(
    'performance.controls has 9 entries, more than 8. Controls run from 1 to 8; remove the entries after the eighth.',
  );
  for (const level of [1.5, -0.1, '0.5'])
    expect(problem({ controls: [0, level] })).toBe(
      `Each performance.controls entry must be a number from 0 to 1, the level of one control; received ${JSON.stringify(level)}. Write controls as a list such as [0.5, 0, 1], control 1 first.`,
    );
  expect(problem({ controls: '50%' })).toBe(
    'performance.controls must be a list of up to 8 numbers from 0 to 1, control 1 first, such as [0.5, 0, 1]; received "50%". A control without an entry is 0.',
  );
  expect(problem({ knob: 1 })).toMatch(/^performance accepts intensity .* and controls/);
});

test('ramps interpolate each control, a missing control counting as 0', () => {
  const event = {
    at: 0,
    from: { ...from, controls: [1] },
    to: { ...from, controls: [0, 0.5, 1] },
    duration: 2,
  };
  expect(rampAt(event, 1)).toEqual({ ...from, controls: [0.5, 0.25, 0.5] });
  expect(rampAt(event, 2).controls).toEqual([0, 0.5, 1]);
  expect(rampAt({ ...event, to: from }, 1).controls).toEqual([0.5]);
  expect(rampAt({ at: 0, from, to, duration: 2 }, 1)).toEqual({
    intensity: 1.5,
    brightness: 0.5,
  });
  expect(controlLevel(event.to, 3)).toBe(1);
  expect(controlLevel(event.to, 8)).toBe(0);
  expect(withControl(undefined, 3, 0.4)).toEqual([0, 0, 0.4]);
  expect(withControl([0.1, 0.2, 0.3], 2, 1)).toEqual([0.1, 1, 0.3]);
});

test('journal performance events carry controls into replay and read as before without them', () => {
  const header: SessionHeader = {
    type: 'session',
    version: 1,
    sampleRate: 48000,
    captureId: 'test',
    originSample: 0,
    startedAt: '2026-10-22T10:00:00Z',
  };
  const plain = SessionEventSchema.parse({ type: 'performance', sample: 0, from, to, duration: 0 });
  expect(plain).toEqual({ type: 'performance', sample: 0, from, to, duration: 0 });
  const knob = SessionEventSchema.parse({
    type: 'performance',
    sample: 96000,
    from,
    to: { ...from, controls: [0, 0.8] },
    duration: 2,
  });
  expect(() => SessionEventSchema.parse({ ...knob, to: { ...from, controls: [2] } })).toThrow(
    'Each performance.controls entry',
  );
  const replay = replayEvents(header, [plain, knob], -3, 10);
  expect(replay.automation).toEqual([
    {
      at: 0,
      from: { ...from, controls: [0, 0.4] },
      to: { ...from, controls: [0, 0.8] },
      duration: 1,
    },
  ]);
  expect(AutomationSchema.parse(replay.automation)).toEqual(replay.automation);
  expect(performanceAt(from, replay.automation, 5).controls).toEqual([0, 0.8]);
});

test('an invalid journal line names its key and the problem', () => {
  const header = JSON.stringify({
    type: 'session',
    version: 1,
    sampleRate: 48000,
    captureId: 'test',
    originSample: 0,
    startedAt: '2026-10-22T10:00:00Z',
  });
  const line = JSON.stringify({
    type: 'performance',
    sample: 0,
    from: DEFAULT_PERFORMANCE,
    to: { ...DEFAULT_PERFORMANCE, controls: [1.2] },
    duration: 0,
  });
  expect(() => readSession(`${header}\n${line}`)).toThrow(
    'Invalid journal line 2: to.controls[0]: Each performance.controls entry must be a number from 0 to 1, the level of one control; received 1.2.',
  );
  expect(() => readSession(`${header}\n{`)).toThrow(
    'Invalid journal line 2: the line is not JSON.',
  );
});
