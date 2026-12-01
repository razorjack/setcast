import { z } from 'zod';
import { describeValue } from '../errors.ts';
import { CUE_KINDS, CueDataSchema, cueKindSchema, type CueData, type CueKind } from './cues.ts';

/** The longest `id` an event may carry; a UUID or a source's own counter fits with room to spare. */
export const MAX_EVENT_ID_LENGTH = 128;
/** The longest credit title and artist, the journal's own `credit` limit. */
export const MAX_CREDIT_TEXT_LENGTH = 500;
/**
 * The largest request body. The largest valid event, a credit or cue whose text is written
 * entirely in JSON escapes, takes about 7 KiB; the rest leaves room for whitespace.
 */
export const MAX_EVENT_BYTES = 16 * 1024;

const EVENT_FIELDS =
  'A cue event takes type, kind, data and id; a credit event takes type, title, artist and id.';
/** A received value as a message quotes it, cut short when long. */
function received(input: unknown): string {
  if (typeof input === 'string')
    return input.length <= 40
      ? JSON.stringify(input)
      : `"${input.slice(0, 24)}…" (${input.length} characters)`;
  const described = describeValue(input);
  if (described.length <= 40) return described;
  return `${described.slice(0, 24)}… (${described.length} characters of JSON)`;
}

const idError = (issue: { input: unknown }) =>
  `Event id must be 1 to ${MAX_EVENT_ID_LENGTH} visible ASCII characters without spaces; received ${received(issue.input)}. Send a stable id such as a UUID, or leave id out.`;
const EventIdSchema = z
  .string({ error: idError })
  .regex(new RegExp(`^[\\x21-\\x7e]{1,${MAX_EVENT_ID_LENGTH}}$`), { error: idError });

const titleError = (issue: { input: unknown }) =>
  `Credit title must be text of 1 to ${MAX_CREDIT_TEXT_LENGTH} characters after trimming; received ${received(issue.input)}. Send the track title.`;
const artistError = (issue: { input: unknown }) =>
  `Credit artist must be text of at most ${MAX_CREDIT_TEXT_LENGTH} characters; received ${received(issue.input)}. Send the artist's name, or leave artist out.`;
function unknownFields(keys: readonly string[]) {
  const named = keys.map((key) => `"${key}"`).join(', ');
  return `Event has unknown ${keys.length === 1 ? 'field' : 'fields'} ${named}. ${EVENT_FIELDS}`;
}

const unknownFieldError = (issue: z.core.$ZodRawIssue) =>
  unknownFields(issue.code === 'unrecognized_keys' ? issue.keys : []);

const CueEventSchema = z
  .strictObject(
    {
      type: z.literal('cue'),
      kind: cueKindSchema('Event kind'),
      data: CueDataSchema.optional(),
      id: EventIdSchema.optional(),
    },
    { error: unknownFieldError },
  )
  .refine((cue) => cue.data === undefined || !(CUE_KINDS as readonly string[]).includes(cue.kind), {
    path: ['data'],
    error: (issue) => {
      const cue = issue.input as { kind: string; data: unknown };
      return `A ${cue.kind} cue carries no data; received ${received(cue.data)}. Only namespaced kinds such as vj:strobe carry data; send it without data.`;
    },
  });

const CreditEventSchema = z.strictObject(
  {
    type: z.literal('credit'),
    title: z
      .string({ error: titleError })
      .trim()
      .min(1, { error: titleError })
      .max(MAX_CREDIT_TEXT_LENGTH, { error: titleError }),
    artist: z
      .string({ error: artistError })
      .trim()
      .max(MAX_CREDIT_TEXT_LENGTH, { error: artistError })
      .optional(),
    id: EventIdSchema.optional(),
  },
  { error: unknownFieldError },
);

/** One event that a local process posts to a live session (`POST /events`). */
export const ExternalEventSchema = z.discriminatedUnion(
  'type',
  [CueEventSchema, CreditEventSchema],
  {
    error: (issue) =>
      `Event type must be cue or credit; received ${received((issue.input as { type?: unknown } | undefined)?.type)}. ${EVENT_FIELDS}`,
  },
);

export type ExternalEvent =
  | { type: 'cue'; kind: CueKind; data?: CueData; id?: string }
  | { type: 'credit'; title: string; artist?: string; id?: string };

/**
 * The event a request body describes, or what is wrong with it, beginning with the field: the
 * message an adapter receives with a 400.
 */
export function readExternalEvent(body: unknown): { event: ExternalEvent } | { problem: string } {
  if (body === null || typeof body !== 'object' || Array.isArray(body))
    return {
      problem: `The event must be a JSON object, such as {"type":"cue","kind":"drop"}; received ${received(body)}.`,
    };
  // JSON.parse keeps a "__proto__" key as an own property, which the strict schema does not see.
  if (Object.hasOwn(body, '__proto__')) return { problem: unknownFields(['__proto__']) };
  const parsed = ExternalEventSchema.safeParse(body);
  if (parsed.success) return { event: parsed.data as ExternalEvent };
  const issue = parsed.error.issues[0]!;
  const field = issue.path.map(String).join('.');
  return { problem: field ? `${field}: ${issue.message}` : issue.message };
}
