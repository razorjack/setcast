import { z } from 'zod';
import { describeValue, zodIssues } from '../errors.ts';
import { AnnouncementSchema, endAnnouncement, type Announcement } from '../branding.ts';
import { PerformanceRampSchema, rampAt, type PerformanceEvent } from './performance.ts';
import {
  CUE_KINDS,
  CueDataSchema,
  cueKindSchema,
  withoutTiedSections,
  type CueData,
} from './cues.ts';

const sampleError =
  'Journal sample must be a nonnegative safe integer. Keep the original capture sample positions.';
const sample = z
  .number({ error: sampleError })
  .int({ error: sampleError })
  .nonnegative({ error: sampleError });
const textError =
  'Journal text must contain 1 to 500 characters. Restore the complete original entry.';
const text = z
  .string({ error: textError })
  .min(1, { error: textError })
  .max(500, { error: textError });
const entryError = { error: 'Journal entry has unknown fields. Use the version 1 session format.' };
const rateError =
  'Journal sampleRate must be an integer from 8000 to 384000 Hz. Use the capture sample rate.';
export const SessionHeaderSchema = z.strictObject(
  {
    type: z.literal('session', { error: 'The first journal line must have type: session.' }),
    version: z.literal(1, {
      error: 'Unsupported journal version. This Setcast version reads version: 1.',
    }),
    sampleRate: z
      .number({ error: rateError })
      .int({ error: rateError })
      .min(8000, { error: rateError })
      .max(384000, { error: rateError }),
    captureId: text,
    startedAt: z.iso.datetime({
      error: 'Journal startedAt must be an ISO UTC timestamp, e.g. 2026-10-22T10:00:00Z.',
    }),
    originSample: sample,
  },
  entryError,
);
const eventType = <T extends string>(value: T) =>
  z.literal(value, { error: `Journal event type must be ${value}.` });
export const SessionEventSchema = z.discriminatedUnion(
  'type',
  [
    z.strictObject(
      {
        type: eventType('credit'),
        sample,
        title: text,
        artist: z.string({ error: textError }).max(500, { error: textError }).optional(),
      },
      entryError,
    ),
    z
      .strictObject(
        {
          type: eventType('cue'),
          sample,
          kind: cueKindSchema('Journal cue kind'),
          data: CueDataSchema.optional(),
        },
        entryError,
      )
      .refine(
        (cue) => cue.data === undefined || !(CUE_KINDS as readonly string[]).includes(cue.kind),
        {
          path: ['data'],
          error: (issue) => {
            const cue = issue.input as { kind: string; data: unknown };
            return `A ${cue.kind} cue carries no data; received ${describeValue(cue.data)}. Only namespaced kinds such as vj:strobe carry data; remove data from this line.`;
          },
        },
      ),
    z.strictObject({ type: eventType('scene'), sample, preset: text }, entryError),
    z.strictObject(
      {
        type: eventType('announcement'),
        sample,
        text: AnnouncementSchema.shape.text,
        seconds: AnnouncementSchema.shape.seconds.removeDefault(),
      },
      entryError,
    ),
    z.strictObject({ type: eventType('announcement_end'), sample }, entryError),
    z.strictObject({ type: eventType('end'), sample }, entryError),
    PerformanceRampSchema.extend({ type: eventType('performance'), sample }),
  ],
  {
    error:
      'Journal event type must be credit, cue, scene, performance, announcement, announcement_end or end.',
  },
);
export type SessionHeader = z.infer<typeof SessionHeaderSchema>;
export type SessionEvent = z.infer<typeof SessionEventSchema>;

export function readSession(text: string): { header: SessionHeader; events: SessionEvent[] } {
  const lines = text.trim().split('\n');
  let header: SessionHeader;
  try {
    header = SessionHeaderSchema.parse(JSON.parse(lines[0]!));
  } catch (cause) {
    throw new Error(
      'Invalid journal header on line 1. Restore the complete version 1 session header.',
      { cause },
    );
  }
  const events = lines.slice(1).map((line, index) => {
    try {
      return SessionEventSchema.parse(JSON.parse(line));
    } catch (cause) {
      throw new Error(
        `Invalid journal line ${index + 2}: ${lineProblem(cause)} Restore a complete journal line before replaying.`,
        { cause },
      );
    }
  });
  let previous = 0;
  let ended = false;
  for (const event of events) {
    if (ended || event.sample < previous)
      throw new Error(
        'Journal events are out of order or follow an end event. Use one ordered capture session per journal.',
      );
    previous = event.sample;
    ended = event.type === 'end';
  }
  return { header, events };
}

/** What is wrong with a journal line: its schema issues with their keys, or that it is not JSON. */
function lineProblem(cause: unknown): string {
  if (cause instanceof SyntaxError) return 'the line is not JSON.';
  if (!(cause instanceof z.ZodError)) throw cause;
  return zodIssues(cause)
    .map((issue) => (issue.path ? `${issue.path}: ${issue.message}` : issue.message))
    .join(' ');
}

/** Offset is master time at session sample zero, independent of the live visual delay. */
export function replayEvents(
  header: SessionHeader,
  events: SessionEvent[],
  offset: number,
  duration: number,
) {
  if (!Number.isFinite(offset) || !Number.isFinite(duration) || duration <= 0)
    throw new Error('Replay needs a finite offset and positive recorded duration.');
  const plays: { at: number; title: string; artist?: string }[] = [];
  const annotations: { at: number; kind: string; data?: CueData }[] = [];
  const scenes: { at: number; preset: string }[] = [];
  const automation: PerformanceEvent[] = [];
  let announcements: Announcement[] = [];
  for (const event of events) {
    const at = event.sample / header.sampleRate + offset;
    if (at >= duration) continue;
    if (event.type === 'credit') {
      replaceAt(plays, at);
      plays.push({ at: Math.max(0, at), title: event.title, artist: event.artist || undefined });
    }
    if (event.type === 'scene') {
      replaceAt(scenes, at);
      scenes.push({ at: Math.max(0, at), preset: event.preset });
    }
    if (event.type === 'performance') {
      replaceAt(automation, at);
      automation.push(
        replayPerformance({ at, from: event.from, to: event.to, duration: event.duration }),
      );
    }
    if (event.type === 'cue' && at >= 0) annotations.push(replayCue(at, event.kind, event.data));
    if (event.type === 'announcement')
      announcements.push({ at, text: event.text, seconds: event.seconds });
    if (event.type === 'announcement_end') announcements = endAnnouncement(announcements, at);
  }
  return {
    plays,
    annotations: withoutTiedSections(annotations),
    scenes,
    automation,
    announcements: clipStart(announcements),
  };
}

/** A namespaced annotation requires `data`, so a cue without any replays with `data: null`. */
function replayCue(at: number, kind: string, data: CueData | undefined) {
  if ((CUE_KINDS as readonly string[]).includes(kind)) return { at, kind };
  return { at, kind, data: data ?? null };
}

/** An announcement made before the master starts keeps only the part inside it. */
function clipStart(announcements: Announcement[]): Announcement[] {
  return announcements
    .map((entry) =>
      entry.at >= 0 ? entry : { ...entry, at: 0, seconds: entry.seconds + entry.at },
    )
    .filter((entry, index, all) => entry.seconds >= 0.5 && all[index + 1]?.at !== entry.at);
}

function replaceAt(entries: { at: number }[], at: number) {
  if (at < 0) entries.length = 0;
  if (entries.at(-1)?.at === Math.max(0, at)) entries.pop();
}

function replayPerformance(event: PerformanceEvent): PerformanceEvent {
  if (event.at >= 0) return event;
  return {
    ...event,
    at: 0,
    from: rampAt(event, 0),
    duration: Math.max(0, event.duration + event.at),
  };
}
