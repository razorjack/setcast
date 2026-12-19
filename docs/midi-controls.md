# Portable MIDI controls

Use MIDI to set [performance levels](live-performance.md), recall scenes or fire cues.
Start with [Learn](#learning-transfer-and-persistence) to map a controller in the browser,
or check a repeatable mapping into `live.yaml`. Export a JSON profile to move it to
another machine. The output window keeps the MIDI connection when you switch scenes or
move controls to the operator window.

## Project setup

```yaml
midi:
  name: Booth controller
  mapping:
    cc:1:1: intensity
    cc:1:7: brightness
    note:1:44: blackout
    note:1:45: branding
    note:1:46: messages
    note:1:36: scene-1
    cc:1:21: control-1
    note:1:48: control-2
    note:1:40: cue:vj:strobe
    note:1:41: cue:drop
```

Keys have the form `note:channel:number` or `cc:channel:number`. Channels are 1–16, and note/CC
numbers are 0–127. Use canonical decimal numbers without leading zeros. A mapping contains at
most 256 entries. Profile names contain 1–80 characters and default to `MIDI controls`.
An explicit `mapping: {}` disables all mapped actions. A supplied mapping replaces the defaults;
it does not merge with them. `setcast validate --live` checks the configuration before a session.

Available actions are `intensity`, `brightness`, `blackout`, `branding`, `messages`, `scene-1`
through `scene-8`, `control-1` through `control-8`, and `cue:<kind>`. Intensity maps the input range to 0–200%;
brightness maps it to 0–100%. `control-<n>` sets [live control](live-performance.md#live-controls)
`n`, which routes read as `source: control:<n>`: a control change sets its level from 0 to 1, and a
note-on toggles it, from 0 to 1 and from any other level to 0. The toggle compares against the
control's current setting, the level its slider shows. The control actions have no default
mapping. `cue:<kind>` fires a [cue](live-performance.md#cues) of that kind: `<kind>` is `drop`,
`breakdown`, `buildup`, `rewind`, `section_end`, or a namespaced kind with two nonempty parts, such
as `vj:strobe`, whose namespace is not a built-in annotation kind; a kind has at most 100
characters. A cue action has no default
mapping and never carries data. A misspelled action fails with a message that says what to write:
`cue:` names no kind, `cue:strobe` needs a namespace (`cue:vj:strobe`), and `cue:drop:x` uses the
built-in kind `drop` as a namespace. The other actions, cue actions included, are buttons. Scene numbers refer to the current bank order, so keep that order
stable during a performance. Defaults are listed in [live-performance.md](live-performance.md#midi).

The project configuration never requests MIDI permission or selects a device automatically.
Open **MIDI controls**, choose **Connect MIDI**, grant permission and select an input.
MIDI is input-only, without SysEx or clock following.

## Learning, transfer and persistence

Choose an action and press **Learn MIDI**, then move or press the desired control. The list
offers every fixed action, the five built-in cue actions and `cue:<namespace>:<name>`, which shows
a **Cue kind** field: type the namespaced kind, such as `vj:strobe`, before learning. Learning
removes that action's previous assignments and replaces the selected control's old action.
Authored/imported profiles may deliberately map several controls to one action, such as a knob
and a pad on one live control. Continuous updates of the level actions (intensity, brightness and
the control actions) are coalesced every 100 ms. A note on a control action is dispatched at once,
and the level it sets ramps over 150 ms while input runs, like every performance change. When
a control change of the same action is still waiting to be applied, the note toggles the level
that change sets, so a knob followed by a pad gives the same result however the 100 ms timer
falls. CC buttons trigger on an upward crossing
of half range; note buttons trigger on each nonzero note-on. Note-off and velocity-zero note-on
are ignored. Replacing mappings clears pending values and button state, so an old fader value
cannot arrive after an import or reset.

**Mapping list** shows the current channel, note/CC and action. **Export MIDI profile** downloads
the complete current mapping, even before connecting a device. **Import MIDI profile** validates
the complete file before applying it; invalid, unsupported-version or oversized files retain
the current mapping. Imports are limited to 256 KiB, which holds the largest profile Setcast
exports. **Reset MIDI mappings** restores built-in defaults, including branding/message notes 45
and 46.

Startup and persistence follow these rules:

| Setup | Startup | Changes during the session |
| --- | --- | --- |
| `midi:` present in `live.yaml` | Project mapping wins | Session-only; export to keep them |
| No project mapping | Valid browser profile, then valid legacy mapping, then defaults | Saved in browser storage when available |

A project's mapping never overwrites the browser profile used by unrelated projects. Browser
storage is scoped to the server origin, including its port; changing the port can select a
different stored profile. Storage denial does not prevent session controls. Valid older mappings
migrate to the versioned format without adding new assignments. Scene saves and journal scene
snapshots omit MIDI setup. Journals record the resulting performance, branding and scene changes,
not raw controller messages, so replay does not require the original controller or profile.

## Portable format and core API

```json
{
  "version": 1,
  "name": "Booth controller",
  "mapping": {
    "cc:1:7": "brightness",
    "note:1:44": "blackout"
  }
}
```

The `version` field belongs to the portable document, not the `live.yaml midi` block.
Generate an editor schema with `setcast schema midi > midi.schema.json`. Runtime validation
also enforces constraints such as the mapping count that are not represented by JSON Schema.
An example profile is in `examples/live-projection/midi-profile.json`.

`@setcast/core` exports `MidiConfigSchema`, `MidiProfileSchema`, `MidiMappingSchema`,
`MidiActionSchema`, their types, `MIDI_ACTIONS`, `DEFAULT_MIDI`, `midiMessage`, `midiKey`,
`learnMidiMapping`, `MidiControlBuffer`, `parseMidiAction`, `isLevelAction` and
`controlActionLevel`. These contracts do not import React, Web MIDI or a renderer.

`MidiAction` is one of `MIDI_ACTIONS` or a `cue:<kind>` string, and `MidiActionSchema` validates
one: an enum of the fixed actions or a pattern for the cue actions, which the JSON Schema shows as
an `anyOf`. `parseMidiAction(action)` is the one classifier of a validated action. It returns
`{ kind: 'level', level }` for intensity and brightness, `{ kind: 'control', control }` counted
from 1, `{ kind: 'scene', pad }` counted from 0, `{ kind: 'toggle', toggle }` for blackout,
branding and messages, or `{ kind: 'cue', cue }`; an action that fails validation throws a
`TypeError` that names it.

`midiMessage(bytes)` validates and decodes a complete channel message, returning a normalized
value in 0–1 or null for ignored/malformed input. Feed decoded messages and a validated immutable
mapping to `MidiControlBuffer.push(message, mapping)`. It returns immediate button actions and
control-action notes, and retains only the latest value of each level action (`isLevelAction`).
The host calls `flush(mapping)` at its chosen cadence and dispatches the returned controls. Each
returned `MidiControl` is `{ action, value, kind }`, where `kind` is `note` or `cc`, the message
that produced it. A note on a control action whose control change is still queued returns
`kind: 'cc'` with the toggled level of that change, because the host never saw the queued value.
`controlActionLevel(kind, value, current)` returns the level to set: `value` for a control
change, the toggled `current` level for a note. Mapping object
replacement clears queued controls and edge state; mutate neither a mapping in place nor the
shared defaults. Call `reset()` when changing input or entering learning. The host owns device
permission, scheduling and action execution.

Apart from the cue kinds, the action set is deliberately finite. This contract does not provide arbitrary commands,
OSC transport, device-specific drivers, MIDI output or a plugin action registry. A future adapter
can reuse the decoder and buffer while keeping its own transport and scheduling policy.

## Verification and limits

`node packages/renderer-browser/bench/midi.ts` exercises configured startup, portable transfer,
keyboard file selection, invalid imports, learning, reset, scene isolation, popup ownership,
journaled actions, live controls from a knob and a pad on one action, the control sliders and
legacy/browser persistence with synthetic Web MIDI and audio input.
`node packages/renderer-browser/bench/cues.ts` fires a cue from a synthetic pad, learns a
namespaced cue action through the **Cue kind** field and exports it. Core tests cover message/key
validation, bounded profiles, coalescing, stale-value removal, a note and a control change at
full value reaching one control action with different results, the cue action messages and cue
actions firing on a note and on a control change's rising edge.
Physical controller behavior, permissions across browsers and multi-hour MIDI input remain
hardware qualification work.
