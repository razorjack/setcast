import { z } from 'zod';
import { describeValue } from '../errors.ts';
import { CUE_KINDS, CUE_KIND_PATTERN, readCueKind, type CueKind } from './cues.ts';

export const MIDI_ACTIONS = [
  'intensity',
  'brightness',
  'blackout',
  'branding',
  'messages',
  'scene-1',
  'scene-2',
  'scene-3',
  'scene-4',
  'scene-5',
  'scene-6',
  'scene-7',
  'scene-8',
  'control-1',
  'control-2',
  'control-3',
  'control-4',
  'control-5',
  'control-6',
  'control-7',
  'control-8',
] as const;
/** A MIDI action: one of `MIDI_ACTIONS`, or `cue:<kind>` for a built-in or namespaced cue kind. */
export type MidiAction = (typeof MIDI_ACTIONS)[number] | `cue:${CueKind}`;

/** What an action does, as `parseMidiAction` classifies it. */
export type ParsedMidiAction =
  /** Sets intensity or brightness from a control change. */
  | { kind: 'level'; level: 'intensity' | 'brightness' }
  /** Sets a live control, counted from 1: a control change sets it, a note toggles it. */
  | { kind: 'control'; control: number }
  /** Recalls a scene pad, counted from 0. */
  | { kind: 'scene'; pad: number }
  /** Switches blackout, the branding identity or the messages on or off. */
  | { kind: 'toggle'; toggle: 'blackout' | 'branding' | 'messages' }
  /** Fires a cue of this kind. */
  | { kind: 'cue'; cue: CueKind };

const ACTION_GRAMMAR = `Choose intensity, brightness, blackout, branding, messages, scene-1 through scene-8, control-1 through control-8, or cue:<kind> with <kind> one of ${CUE_KINDS.join(', ')} or a namespaced kind such as vj:strobe.`;
const CUE_ACTION_PATTERN = new RegExp(`^cue:${CUE_KIND_PATTERN}$`);

/**
 * What `action` does. The one classifier of actions: the MIDI buffer, the dispatcher and the
 * learn list all use it. `action` must have passed `MidiMappingSchema`.
 */
export function parseMidiAction(action: string): ParsedMidiAction {
  const parsed = readAction(action);
  if ('problem' in parsed)
    throw new TypeError(
      `parseMidiAction() received "${action}", which is not a MIDI action: ${parsed.problem} Validate mappings with MidiMappingSchema first.`,
    );
  return parsed;
}

function readAction(action: string): ParsedMidiAction | { problem: string } {
  if (action === 'intensity' || action === 'brightness') return { kind: 'level', level: action };
  if (action === 'blackout' || action === 'branding' || action === 'messages')
    return { kind: 'toggle', toggle: action };
  if ((MIDI_ACTIONS as readonly string[]).includes(action)) {
    const [name, number] = action.split('-') as [string, string];
    if (name === 'scene') return { kind: 'scene', pad: Number(number) - 1 };
    return { kind: 'control', control: Number(number) };
  }
  if (action.startsWith('cue:')) {
    const kind = readCueKind(action.slice('cue:'.length));
    if ('problem' in kind) return { problem: `MIDI action "${action}": ${kind.problem}` };
    return { kind: 'cue', cue: kind.kind };
  }
  return { problem: `MIDI action ${describeValue(action)} does not exist. ${ACTION_GRAMMAR}` };
}

function actionError(input: unknown): string {
  if (typeof input !== 'string')
    return `MIDI action must be text; received ${describeValue(input)}. ${ACTION_GRAMMAR}`;
  const parsed = readAction(input);
  return 'problem' in parsed ? parsed.problem : `Unknown MIDI action "${input}". ${ACTION_GRAMMAR}`;
}

/**
 * A mapping's action: one of `MIDI_ACTIONS` or a cue action. The union keeps the JSON Schema an
 * `anyOf` of the names and the pattern. Text fails only the pattern branch, which therefore
 * carries the message; anything else fails both branches and reaches the union's message.
 */
export const MidiActionSchema = z
  .union(
    [
      z.enum(MIDI_ACTIONS),
      z.string().regex(CUE_ACTION_PATTERN, { error: (issue) => actionError(issue.input) }),
    ],
    { error: (issue) => actionError(issue.input) },
  )
  .refine((action) => !('problem' in readAction(action)), {
    error: (issue) => actionError(issue.input),
  })
  .transform((action) => action as MidiAction);

/** Actions that set a level from a control change; the MIDI buffer coalesces their values. */
export function isLevelAction(action: MidiAction): boolean {
  const parsed = parseMidiAction(action);
  return parsed.kind === 'level' || parsed.kind === 'control';
}

/**
 * The level a control action sets. A control change sets its value; a note-on toggles the
 * control, so 0 becomes 1 and any other level becomes 0. `current` is the control's setting.
 */
export function controlActionLevel(
  kind: MidiMessage['kind'],
  value: number,
  current: number,
): number {
  if (kind === 'cc') return value;
  return current === 0 ? 1 : 0;
}

export interface MidiMessage {
  kind: 'note' | 'cc';
  channel: number;
  number: number;
  value: number;
}

const MidiKeySchema = z
  .string()
  .regex(/^(?:note|cc):(?:[1-9]|1[0-6]):(?:0|[1-9]\d?|1[01]\d|12[0-7])$/, {
    error:
      'Use note:channel:number or cc:channel:number, with channel 1–16 and number 0–127 (no leading zeros).',
  });
const mappingRecord = z
  .record(MidiKeySchema, MidiActionSchema)
  .refine((mapping) => Object.keys(mapping).length <= 256, {
    error: 'Use at most 256 MIDI mappings in one profile.',
  });
// Zod records omit __proto__; reject it before that omission can hide an invalid authoring key.
export const MidiMappingSchema = z.intersection(
  mappingRecord,
  z
    .unknown()
    .refine((input) => !input || typeof input !== 'object' || !Object.hasOwn(input, '__proto__'), {
      error: 'Unsupported MIDI mapping key __proto__.',
    }),
);
export type MidiMapping = z.infer<typeof MidiMappingSchema>;
export const MidiConfigSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, { error: 'Give the MIDI profile a nonempty name.' })
    .max(80, { error: 'Keep the MIDI profile name to 80 characters.' })
    .default('MIDI controls'),
  mapping: MidiMappingSchema,
});
export type MidiConfig = z.infer<typeof MidiConfigSchema>;
export const MidiProfileSchema = MidiConfigSchema.extend({
  version: z.literal(1, {
    error: 'Unsupported MIDI profile. Import a version 1 profile exported by Setcast.',
  }),
});
export type MidiProfile = z.infer<typeof MidiProfileSchema>;

export const DEFAULT_MIDI: Readonly<MidiMapping> = Object.freeze({
  'cc:1:1': 'intensity',
  'cc:1:7': 'brightness',
  'note:1:44': 'blackout',
  'note:1:45': 'branding',
  'note:1:46': 'messages',
  'note:1:36': 'scene-1',
  'note:1:37': 'scene-2',
  'note:1:38': 'scene-3',
  'note:1:39': 'scene-4',
  'note:1:40': 'scene-5',
  'note:1:41': 'scene-6',
  'note:1:42': 'scene-7',
  'note:1:43': 'scene-8',
});

/** Only note-on and control-change messages drive mappings; note-off and clock are ignored. */
export function midiMessage(bytes: ArrayLike<number>): MidiMessage | null {
  if (bytes.length < 3) return null;
  const [status, number, velocity] = [bytes[0]!, bytes[1]!, bytes[2]!];
  if (
    ![status, number, velocity].every(Number.isInteger) ||
    status < 128 ||
    status > 255 ||
    number < 0 ||
    number > 127 ||
    velocity < 0 ||
    velocity > 127
  )
    return null;
  const kind = status & 0xf0;
  if (kind !== 0x90 && kind !== 0xb0) return null;
  if (kind === 0x90 && velocity === 0) return null;
  return {
    kind: kind === 0x90 ? 'note' : 'cc',
    channel: (status & 0x0f) + 1,
    number,
    value: velocity / 127,
  };
}
export const midiKey = (message: MidiMessage) =>
  `${message.kind}:${message.channel}:${message.number}`;

/** Learning preserves the existing one-control-per-action behavior; authored mappings may share actions. */
export function learnMidiMapping(
  mapping: MidiMapping,
  key: string,
  action: MidiAction,
): MidiMapping {
  MidiKeySchema.parse(key);
  MidiActionSchema.parse(action);
  return MidiMappingSchema.parse(
    Object.fromEntries([
      ...Object.entries(mapping).filter(([entry, target]) => entry !== key && target !== action),
      [key, action],
    ]),
  );
}
