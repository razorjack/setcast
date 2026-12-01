import { expect, test } from 'vite-plus/test';
import {
  DEFAULT_MIDI,
  MidiConfigSchema,
  MidiMappingSchema,
  MidiProfileSchema,
  controlActionLevel,
  learnMidiMapping,
  midiMessage,
  midiKey,
  parseMidiAction,
} from './midi.ts';
import { configurationSchema } from '../diagnostics/configuration-schema.ts';
import { MidiControlBuffer } from './midi-buffer.ts';

test('MIDI channel decoding rejects malformed bytes, note-off and clock', () => {
  for (const data of [
    [],
    [0xf8],
    [0x80, 36, 127],
    [0x90, 36, 0],
    [0xa0, 36, 127],
    [0x190, 36, 127],
    [0x90, -1, 127],
    [0x90, 128, 127],
    [0x90, 1.5, 127],
    [0x90, 1, NaN],
    [0x90, 1, 128],
  ])
    expect(midiMessage(data)).toBeNull();
  expect(midiMessage([0x9f, 127, 64])).toEqual({
    kind: 'note',
    channel: 16,
    number: 127,
    value: 64 / 127,
  });
  const message = midiMessage({ length: 3, 0: 0xb2, 1: 7, 2: 127 })!;
  expect(midiKey(message)).toBe('cc:3:7');
  expect(message.value).toBe(1);
});

test('profiles validate canonical keys, finite actions, version and intentional empty mappings', () => {
  expect(MidiMappingSchema.parse(DEFAULT_MIDI)).toEqual(DEFAULT_MIDI);
  expect(MidiConfigSchema.parse({ mapping: {} })).toEqual({ name: 'MIDI controls', mapping: {} });
  expect(
    MidiProfileSchema.parse({ version: 1, name: ' Booth ', mapping: { 'cc:16:127': 'blackout' } })
      .name,
  ).toBe('Booth');
  for (const key of [
    'cc:0:1',
    'note:17:1',
    'cc:1:128',
    'cc:1:01',
    'cc:01:1',
    'clock:1:0',
    '__proto__',
  ])
    expect(MidiMappingSchema.safeParse({ [key]: 'brightness' }).success).toBe(false);
  expect(MidiMappingSchema.safeParse({ 'cc:1:7': 'scene-9' }).success).toBe(false);
  for (const input of [
    { version: 2, mapping: {} },
    { version: 1, mapping: {}, name: ' ' },
    { version: 1, mapping: {}, surprise: 1 },
  ])
    expect(MidiProfileSchema.safeParse(input).success).toBe(false);
});

test('learning replaces conflicting keys/actions without mutating input or exceeding the bound', () => {
  const mapping = { ...DEFAULT_MIDI };
  const learned = learnMidiMapping(mapping, 'cc:2:8', 'brightness');
  expect(learned['cc:1:7']).toBeUndefined();
  expect(learned['cc:2:8']).toBe('brightness');
  expect(mapping).toEqual(DEFAULT_MIDI);
  const full = Object.fromEntries(
    Array.from({ length: 256 }, (_, index) => [
      `cc:${1 + Math.floor(index / 128)}:${index % 128}`,
      'brightness' as const,
    ]),
  );
  expect(MidiMappingSchema.safeParse(full).success).toBe(true);
  expect(() => learnMidiMapping(full, 'note:1:1', 'blackout')).toThrow('at most 256');
});

test('continuous controls coalesce while CC switches dispatch once per rising edge', () => {
  const controls = new MidiControlBuffer();
  const mapping = { 'cc:1:7': 'brightness' as const, 'cc:1:44': 'blackout' as const };
  for (const value of [1, 40, 80])
    expect(controls.push(midiMessage([0xb0, 7, value])!, mapping)).toBeNull();
  expect(controls.flush(mapping)).toEqual([{ action: 'brightness', value: 80 / 127, kind: 'cc' }]);
  expect(controls.flush(mapping)).toEqual([]);
  expect(controls.push(midiMessage([0xb0, 44, 127])!, mapping)?.action).toBe('blackout');
  expect(controls.push(midiMessage([0xb0, 44, 127])!, mapping)).toBeNull();
  expect(controls.push(midiMessage([0xb0, 44, 0])!, mapping)).toBeNull();
  expect(controls.push(midiMessage([0xb0, 44, 127])!, mapping)?.action).toBe('blackout');
});

test('mapping replacement and reset discard buffered values and old button edges', () => {
  const controls = new MidiControlBuffer();
  const original = { 'cc:1:7': 'brightness' as const, 'cc:1:44': 'blackout' as const };
  controls.push(midiMessage([0xb0, 7, 127])!, original);
  controls.push(midiMessage([0xb0, 44, 127])!, original);
  const replacement = { ...original, 'cc:1:44': 'branding' as const };
  expect(controls.flush(replacement)).toEqual([]);
  expect(controls.push(midiMessage([0xb0, 44, 127])!, replacement)?.action).toBe('branding');
  controls.push(midiMessage([0xb0, 7, 127])!, replacement);
  controls.reset();
  expect(controls.flush(replacement)).toEqual([]);
});

test('the action classifier names levels, toggles, pads from 0, controls from 1 and cue kinds', () => {
  expect(parseMidiAction('intensity')).toEqual({ kind: 'level', level: 'intensity' });
  expect(parseMidiAction('messages')).toEqual({ kind: 'toggle', toggle: 'messages' });
  expect(parseMidiAction('scene-1')).toEqual({ kind: 'scene', pad: 0 });
  expect(parseMidiAction('scene-8')).toEqual({ kind: 'scene', pad: 7 });
  expect(parseMidiAction('control-8')).toEqual({ kind: 'control', control: 8 });
  expect(parseMidiAction('cue:drop')).toEqual({ kind: 'cue', cue: 'drop' });
  expect(parseMidiAction('cue:vj:strobe')).toEqual({ kind: 'cue', cue: 'vj:strobe' });
  expect(() => parseMidiAction('cue:strobe')).toThrow('Validate mappings with MidiMappingSchema');
});

test('cue actions map like other actions, and each near miss says what to write', () => {
  const mapping = { 'note:1:40': 'cue:vj:strobe', 'cc:1:64': 'cue:section_end' };
  expect(MidiMappingSchema.parse(mapping)).toEqual(mapping);
  const message = (action: unknown) =>
    MidiMappingSchema.safeParse({ 'note:1:40': action }).error?.issues[0]?.message;
  expect(message('cue:')).toBe(
    'MIDI action "cue:": The cue has no kind. Use drop, breakdown, buildup, rewind, section_end, or a namespaced kind with two nonempty parts, <namespace>:<name>, such as vj:strobe.',
  );
  expect(message('cue:strobe')).toMatch(
    /^MIDI action "cue:strobe": Cue kind "strobe" is not built in\..* as in vj:strobe\.$/,
  );
  expect(message('cue:drop:x')).toBe(
    'MIDI action "cue:drop:x": Cue kind "drop:x" uses the built-in kind drop as its namespace. Write drop alone for that cue, or choose a namespace of your own, as in vj:x.',
  );
  expect(message('cue:vj:strobe:x')).toMatch(/"vj:strobe:x" is not <namespace>:<name>/);
  expect(message('cue:note')).toMatch(
    /annotation kind that a cue cannot carry, because it needs text/,
  );
  expect(message('strobe')).toMatch(/^MIDI action "strobe" does not exist\. Choose .*cue:<kind>/);
  expect(message(7)).toMatch(/^MIDI action must be text; received 7\./);
  expect(message(`cue:vj:${'x'.repeat(120)}`)).toMatch(/has 123 characters/);
});

test('cue actions are triggers: a note fires, a control change fires on its rising edge', () => {
  const controls = new MidiControlBuffer();
  const mapping = { 'note:1:40': 'cue:vj:strobe', 'cc:1:64': 'cue:drop' } as const;
  expect(controls.push(midiMessage([0x90, 40, 100])!, mapping)?.action).toBe('cue:vj:strobe');
  expect(controls.push(midiMessage([0xb0, 64, 127])!, mapping)?.action).toBe('cue:drop');
  expect(controls.push(midiMessage([0xb0, 64, 120])!, mapping)).toBeNull();
  expect(controls.push(midiMessage([0xb0, 64, 0])!, mapping)).toBeNull();
  expect(controls.push(midiMessage([0xb0, 64, 127])!, mapping)?.action).toBe('cue:drop');
  expect(controls.flush(mapping)).toEqual([]);
});

test('the MIDI JSON Schema accepts cue actions by pattern and keeps the closed list', () => {
  const schema = JSON.stringify(configurationSchema('midi'));
  expect(schema).toContain('"pattern":"^cue:');
  expect(schema).toContain('"control-8"');
});

test('control actions follow a control change and toggle on a note at the same full value', () => {
  const controls = new MidiControlBuffer();
  const mapping = { 'cc:1:20': 'control-1' as const, 'note:1:60': 'control-1' as const };
  expect(controls.push(midiMessage([0xb0, 20, 127])!, mapping)).toBeNull();
  const [knob] = controls.flush(mapping);
  expect(knob).toEqual({ action: 'control-1', value: 1, kind: 'cc' });
  const pad = controls.push(midiMessage([0x90, 60, 127])!, mapping);
  expect(pad).toEqual({ action: 'control-1', value: 1, kind: 'note' });
  expect(controlActionLevel(knob!.kind, knob!.value, 1)).toBe(1);
  expect(controlActionLevel(pad!.kind, pad!.value, 1)).toBe(0);
  expect(controlActionLevel(pad!.kind, pad!.value, 0)).toBe(1);
  expect(controlActionLevel(pad!.kind, pad!.value, 0.3)).toBe(0);
  expect(midiMessage([0x80, 60, 0])).toBeNull();
  controls.push(midiMessage([0xb0, 20, 127])!, mapping);
  expect(controls.push(midiMessage([0x90, 60, 127])!, mapping)).toEqual({
    action: 'control-1',
    value: 0,
    kind: 'cc',
  });
  expect(controls.flush(mapping)).toEqual([]);
  controls.push(midiMessage([0xb0, 20, 0])!, mapping);
  expect(controls.push(midiMessage([0x90, 60, 127])!, mapping)?.value).toBe(1);
});

test('control and cue actions map without a default', () => {
  expect(
    Object.values(DEFAULT_MIDI).some((action) =>
      ['control', 'cue'].includes(parseMidiAction(action).kind),
    ),
  ).toBe(false);
  expect(MidiMappingSchema.parse({ 'cc:1:20': 'control-8' })).toEqual({ 'cc:1:20': 'control-8' });
  const invalid = MidiMappingSchema.safeParse({ 'cc:1:20': 'control-9' });
  expect(invalid.error?.issues[0]?.message).toBe(
    'MIDI action "control-9" does not exist. Choose intensity, brightness, blackout, branding, messages, scene-1 through scene-8, control-1 through control-8, or cue:<kind> with <kind> one of drop, breakdown, buildup, rewind, section_end or a namespaced kind such as vj:strobe.',
  );
});
