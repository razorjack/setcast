# Setcast glossary

## Recorded music

A **recording** identifies the music. A **play** is one use of that recording in the mix.
Two decks playing copies of the same recording can have independent plays.

| Term | Meaning |
| --- | --- |
| Contribution | One interval in which a play is heard. A deck label, parts, tags and tail status can change between contributions. |
| Run | Consecutive contributions of a play with no gap. A return after silence starts a new run. |
| Listing | A play's editorial position (`at`) in the tracklist. A tease can be heard before its listing or have no listing at all. |
| Focus pin | A `focus:` entry that holds one or more current runs in focus. A pin expires when its run ends. |
| Annotation | A timed mark on the mix, such as a drop, breakdown, buildup, rewind, section end, technique, note or namespaced kind. |

See the [mix model](dj-mix-model.md) for timing, scope and chapter rules.

## Live output and replay

A **live session** is one open-ended `setcast live` run. A **session journal** is its
sample-timed JSONL record. A **render session** shares a browser and bundle across exports.

- A **scene** describes appearance (`SceneAppearance`), including title, art, theme, CSS,
  visualizers, effects, modulation, tempo and branding. A saved scene lives in a `saved-scene-*`
  directory. [Recall](live-performance.md) preserves the running session's routing and levels.
- **Performance** means intensity, brightness, control levels and timed ramps. A **control** is
  one of eight levels in `performance.controls`, set by the operator or MIDI `control-<n>`
  and read by a `control:<n>` route.
- An **event** is a JSON object posted to [`POST /events`](live-events.md). A credit event
  writes a journal credit. A cue event fires a cue. Each journal entry is a line.
- A **cue** marks the music on the capture clock. The operator, MIDI or an event can fire
  a drop, breakdown, buildup, rewind, `section_end` or namespaced cue. Replay converts it to
  an annotation. A cue point stored on a DJ deck is a separate concept.

## Appearance and extensions

The **host** is the Setcast installation running a command. Each `plugins:` entry names a
**plugin package**, either an installed npm package or a local directory. Each visualizer,
effect, theme or importer it provides is a **plugin**.

- An **overlay** is a visualizer that draws information, such as a lower third. It uses
  the same `visualizer:` key and API as audio visualizers.
- An **effect** is a treatment selected through `effects:` with an `amount`. It can draw
  layers, apply an SVG filter or do both.
- A **derived theme** uses `extends` to inherit from a parent. Setcast **retargets** the
  parent's CSS by replacing `.theme-<parent>` with `.theme-<child>`.

See [plugin packages](plugins.md) for package layout and supported extension points.
