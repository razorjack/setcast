# How Setcast draws a frame

At 0:33.7 in the [demo](../examples/demo/setcast.yaml), Oxide Array's *Rust Protocol*
is audible for the second time. Its tracklist entry is still 43 seconds away. The first
track is also playing, and a drop at 0:33.1 belongs to both.

![Two simultaneous credits in Sterile Tech](assets/themes/demo-sterile-tech.jpg)

The same picture has to make sense if you scrub backward, render only the drop or start a
second export worker there. Setcast answers three questions independently. The timeline
says who is playing. The analyzer measures the sound. A scene decides how to present both.

## From files to a project

[The CLI](../packages/cli/src/project.ts) supplies the built-in themes and audio duration
probe to [`loadProject`](../packages/core/src/node/project.ts). The loader reads the selected
YAML, loads any explicit plugin packages, checks configuration and assets, and uses the
duration to resolve the end of the mix. It returns a `LoadedProject`. Node keeps the file
and configuration context. The serializable `ResolvedProject` carries the scene and mix into
the renderer.

A [theme](themes.md) supplies CSS and defaults. Setcast composes the base rules, theme
inheritance and project overrides, embedding local fonts and assets. Explicit visualizer and
effect lists replace theme lists. Modulation combines routes in order, so the project can
override a reaction without copying the entire theme. A plugin's drawing code travels in
the browser bundle, separately from its validated configuration.

Most frames only need a short audio window. An overview needs the shape of the whole set,
and a rotation driven by accumulated bass needs the energy before the current frame.
For projects that read these values, a separate preparation pass streams the master into
compact envelope and travel summaries. [Library callers](library.md) also need to arrange
that step.

## From a time to a picture

1. **Find the music at this instant.** [`Timeline.at`](../packages/core/src/mix/timeline.ts)
   queries one indexed mix revision. Times in the document are integer microseconds.
   Contributions include their start and exclude their end. Adjacent contributions keep a
   run alive. A gap resets local reactions, entrance motion and focus pins. In the demo the
   second tease starts at 0:31, so its panel has been present for 2.7 seconds. Chapters still
   follow the listing at 1:17. See the [mix model](dj-mix-model.md).
2. **Measure the master.** The adapter supplies PCM to the [shared analyzer](../packages/core/src/audio/pcm.ts).
   Stereo power keeps opposite-phase signals audible in the measurements. The analyzer
   exposes bass, mids, highs, RMS, onset, 64 spectrum bins and a stereo waveform. History
   queries use a fixed grid, so smoothing and trails work even on the first frame of a slice.
   There is no separate signal for each credited play.
3. **Resolve the scene.** [`resolveFrame`](../packages/core/src/react/resolve-frame.ts)
   selects the latest scheduled appearance at or before `frame / fps` and keeps the mix clock.
   Intensity scales visual audio features. [Modulation](modulation.md) combines those features
   with musical time, annotations and control levels. Brightness dims the finished composition.
4. **Draw it.** `FrameProvider` passes a `RenderFrame` to [`Stage`](../packages/core/src/react/Stage.tsx).
   React components use hooks for the current time, mix, analyzer and composition. CSS uses
   [classes, attributes and variables](theme-plugin-contract.md) for layout and motion.
   A panel can respond locally to the shared drop while the background follows mix focus.
5. **Wait for the picture.** [Renderer bindings](../packages/core/src/react/renderer.tsx)
   connect Setcast's media components and asset holds to the host. A prepared image must
   reach the DOM, fonts must settle and measurements must reflect that layout before capture.
   This matters even if every asset came from a cache.

To inspect the example from the checkout, generate the demo audio and run
`vp exec setcast inspect examples/demo --at 0:33.7`. Compare `currentPlays`, `focusPlays`
and `nextListings` with the picture. Then seek there in `vp exec setcast preview examples/demo`.

## Who advances time?

| Mode | Clock and delivery |
| --- | --- |
| [Play](browser-playback.md) | The audio element supplies time. The player can skip visual frames or pause for missing assets. |
| [Preview](independent-preview.md) | The inspector requests absolute frames from the export driver. Playback follows audio. Pausing or stepping settles an exact frame. |
| [Browser export](browser-renderer.md) | Workers request absolute frames in pinned Chromium. The encoder receives every frame in order. |
| [Remotion](browser-first-migration.md) | The optional adapter translates composition frames and readiness holds. Studio provides its preview. |
| [Live](live-input.md) | Capture samples supply time. Audio continues while a replacement scene prepares off screen. |

For a recorded export, core [rounds the range and partitions it](../packages/core/src/export/render-range.ts).
A chunk starts on the original timeline. Resetting time to zero would restart video loops,
shift beat reactions and lose audio history. The browser exporter captures JPEG for H.264
or PNG for [ProRes 4444](compositing-output.md). It encodes the master once across the
range, assembles the streams beside the destination and replaces the output on success.
[Recovery and reuse](browser-renderer.md#resume-an-interrupted-export) depend on the exact
inputs, runtime and settings.

## Live input and replay

[`loadLiveProject`](../packages/core/src/node/live.ts) reads optional `live.yaml`.
A live project has no master, finite mix or known duration. An AudioWorklet delivers
stereo packets to a bounded history in the output window. `resolveLiveFrame` uses the
same frame assembly with the current performance, announcements and cues. A drop can
start a section immediately. There is no next drop to count down to.

The operator window displays controls for the same capture. Recalling a scene changes
appearance while the session retains device routing, MIDI assignments, projection and
performance levels. [External events](live-events.md) enter through the output window.
A cue affects the stage. A credit goes to the journal.

The optional [session journal](live-input.md#session-journal-and-replay) records sample
positions and references to scene snapshots. `replay` maps those positions to a separately
recorded master using an explicit offset. The result is a normal recorded project with
plays, annotations, scenes and automation. It can be edited before export. The journal
contains neither audio nor the pixels sent to a projector.

## Package boundaries

| Entry point | Responsibility |
| --- | --- |
| [`@setcast/core`](../packages/core/src) | Pure schemas, timeline, audio math, modulation, motion, registries, export planning and diagnostics types |
| [`@setcast/core/react`](../packages/core/src/react) | Frame context, hooks, media wrappers, stage, effects and visualizers |
| `@setcast/core/media` | URL media probes usable in browsers and Node |
| [`@setcast/core/node`](../packages/core/src/node) | Project loading, local probes, CSS, plugin resolution, analysis, validation and scene persistence |
| [`@setcast/themes`](../packages/themes/src/index.ts) | Theme definitions, stylesheets, fonts and textures |
| [`@setcast/renderer-browser`](../packages/renderer-browser/src) | Local player, live capture, preview and default export |
| [`@setcast/renderer-remotion`](../packages/renderer-remotion) | Optional adapter and Studio integration. Only this package imports Remotion. |
| [`@setcast/cli`](../packages/cli/src) | Command parsing, orchestration, renderer selection and terminal output |

For changes across these boundaries, see [implementation notes](implementation.md),
[development checks](development.md) and [embedding Setcast](platform.md).
