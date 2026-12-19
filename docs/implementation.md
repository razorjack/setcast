# Implementation notes

These constraints explain behavior that can be hard to reproduce in a unit test.
Start with [the frame lifecycle](architecture.md) and use the [verification guide](development.md)
to choose checks.

## Project loading and audio

- The CLI selects the recorded file before loading. Keep `requireConfigName` in pure core so
  argument parsing stays cheap. Relabel errors against the selected file without losing a
  scene's own path or the distinction between the file and the normalized mix. An absent
  default file permits built-in importers. An explicitly selected missing file is an error.
- Generate [JSON Schema](configuration-schemas.md) from input types. Keep semantic checks,
  filesystem access and duration-dependent rules in the loader. Never use `unrepresentable:
  'any'` to mask unsupported types. JSON Schema patterns need explicit case handling.
  `inspect --appearance` must round-trip without freezing resolved modulation defaults.
- Keep `parseSource` as the shared classifier for route evaluation, analysis demand and warnings.
  A scheduled scene can be the only consumer of audio. Earlier effect samples query the mix
  at that time but use the current frame's controls. See [Glitch](effects.md) for the limit.
- Keep the 2048-point FFT referenced to full scale. A window-relative peak changes the same
  sample across seeks. Preserve operation order and independent result arrays when tuning
  [spectrum calculations](spectrum-optimization.md). Waveforms and history use the master.
  The analyzer needs eight seconds of history and FFT lookahead before an offline frame is ready.
- `WholeSetReader` belongs to one preview or theme batch. Verify source identity on both sides
  of the decode and return independent arrays. A later theme can need travel even if the
  first needed only an envelope. Persistent preparation also keys on producer code and content.
- `analyze` uses bass energy for section drafts and onset evidence for tempo. Preserve detected
  timestamps. A beat estimate cannot establish the first beat of a bar. Keep explicit snapping
  separate from writing drafts.

## Packages and scenes

[Plugin packages](plugins.md) can supply several kinds. Node builds a catalog per project.
A generated browser entry registers drawings for visualizers and effects. Theme-only and
importer-only packages need no browser entry. Identify a plugin by kind and name. The same
name can denote a visualizer and an effect. Check the package digest for bundled copies
across the project and its scenes. Restart preview or live after code changes.

- Resolve host peers in Node, Vite and webpack, including Studio. Read `context.parentURL`
  **before** `nextResolve` because Node mutates the context along the hook chain. Vitest's
  module runner bypasses `module.registerHooks`. Keep bare peer tests in CLI child processes
  and installed fixtures. Vite deduplication alone misses `zod` under strict pnpm layouts.
- Resolve local package paths relative to the real directory of the file that lists them.
  Rebase with `rebasePluginEntry` on every move, including both moves during replay. Copy
  declared media and record installed versions. Never copy a local package tree or
  `node_modules` into a scene. Refuse copies that would resolve another install.
- Saved themes store composed CSS. Evaluate an `extends` chain when selected, since a
  flattened scene may no longer list the original parent package. Use `Object.hasOwn` for
  theme tables. [Retargeting](theme-plugins.md#retargeting) depends on class selectors.
  Visualizer and effect styles travel with their drawings in `@layer fallback`.
- Recorded scenes resolve the root's selected effect packages from the root directory.
  Replacing the list also replaces the corresponding default route block. Preview must
  verify the rest of the revision still matches before publishing an effect variant.
- A chosen art URL can be revoked on the next change. Start reading it when taking the
  snapshot. The journal caches the upload by art object. A delayed fetch can lose the file.

## Frame delivery

For [browser export](browser-renderer.md) and preview, request absolute frames and verify the
acknowledged frame. Invalidate paint after React commits and **before** `FrameReadiness.settle`.
Wait for fonts and decoded images inside the stable callback loop. Keep `useFontsReady` with
`useArtBehind`. Font changes can resize text without a DOM mutation. `useHoldUntil` must
remain held through the commit that exposes prepared state. See the [portrait art failure](research/art-readiness-2026-11-01/README.md)
and [paint history investigation](research/paint-history-2026-10-31/README.md).

- Video preparation uses BMP V4 blob URLs. Revoke each replaced URL and dispose pending opens
  on unmount. Preserve the image element's fit, transforms and theme selectors. The Quicksilver
  hint belongs on `.sc-bg`. Moving it to `.sc-bg-img` regressed macOS. Run the
  [cross-platform reproducer](linux-renderer-qualification.md#required-follow-up-for-the-promoted-quicksilver-repair).
- Keep stable worker assignments and ordered encoder writes with backpressure. A failed
  capture must interrupt waiting peers. Close pages and the encoder before awaiting blocked
  work. Racing every frame against one pending promise retains listeners for the whole set.
  Cancel and settle both video and soundtrack work before removing temporary files.
- Select hardware and workers before computing job identity. Never change encoder mid-job.
  Keep [JPEG color handling](renderer-color.md) separate from [straight-alpha PNG](compositing-output.md).
  Verify VP8L for lossless WebP. Preserve exact checkpoint comparisons on the marker scene
  and test animated theme paint independently.
- Resume tracks the complete job. Cache reuse across announcement edits requires bounded
  dependencies. Arbitrary plugin reads can invalidate that assumption. Keep the shared
  byte budget, writer lock and content checks for preparation and video. Use `openRegularFile`
  for existing journal, checkpoint and cache files. Windows lacks `O_NOFOLLOW`.
- [GPU canvases](gpu-visualizer.md) use explicit frame inputs. Bound long-running phases in
  double precision before converting to uniforms. `ShaderSession` owns recovery. Draw the
  latest state before releasing the hold, or hold until the fatal error commits. Release
  detached contexts without breaking React effect replay on a connected canvas.

## Optional Remotion adapter

The compatibility adapter serializes work that changes the process working directory.
Resolve paths first. On Windows, `launchChrome` uses a short temporary junction so Chromium
can find ICU files. Close it after use. Link the bundle's public directory to the project
so later jobs can see new assets. Keep the adapter's default public folder absent.

Avoid JSX at module scope. The classic bundle can evaluate it before global React exists.
Keep media props narrow because Studio rejects unknown attributes. Studio has its own audio
path. For file exports disable composition audio in both input and resolved props, while
preserving analysis holds. Use the packaged FFmpeg subprocess.

Headless Studio debugging uses `BROWSER=none`. Stop the CLI so it closes Studio and removes
temporary props. A read-only browser lookup belongs in a child process because refusing
a download can poison the process-wide browser queue. Retain the
[encoder failure and shared-memory checks](linux-renderer-qualification.md#6-current-upstream-fidelity-and-throughput-on-linux)
when evaluating an upgrade.

## Live capture

The output window owns the AudioWorklet, transport, MIDI input, journal and event receiver.
The operator is a React portal. Keep pending scenes hidden until ready, including inside the
projection iframe. Use its document for font readiness. Do not pause audio for a recall.

- Preserve absolute sample positions across packet loss. Gaps become silence in the 11-second
  ring. The worklet allows a half-second of unacknowledged 1024-sample packets rounded up,
  capped at 96. At 48 kHz this is 24 packets or 512 ms. Never retain scratch PCM through lazy
  features in the 2048-entry cache. Routing changes clear history without resetting the clock.
- After 1.5 seconds of starvation, confirm for 100 ms before stopping input. Animation callbacks
  can precede queued packets after a stall. Fresh packets or restart cancel confirmation.
  Reset diagnostics on source, availability and visibility changes. Apply each completed
  FPS sample to adaptive quality once. Preserve [zero-drop assertions](software-qualification-plan.md).
- Block sequence Run/Next throughout a manual fade, including after selection changes.
  Hold cancels pending recalls while an active fade finishes. Dwell starts after fade-in.
  Pause during blackout and input loss. Journal effective changes, including adopted tempo,
  independently of classifier state. Cue input stays active during fades.
- Bind journal writes to the capture that stamped them. While opening, reserve the origin
  scene and ramp plus up to 16 ramps, 12 cues and 2 later scenes within the 32-entry queue.
  Clear the opening state before flushing in sample order. Report per-entry outcomes.
  A cue can reach the stage even when its journal write fails.
- Keep [event delivery](live-events.md) ordered and retries scoped to the receiving window
  when the outcome is unknown. A lost credit response can leave a written line. Check the
  journal before resending. Test takeover, late answers and duplicates in `bench/events.ts`.
- Assisted tracking consumes ordered 100 Hz onset evidence with bounded history. Only explicit
  adoption changes tempo. Distinguish beat phase from downbeat and evidence from probability.
  See [beat evaluation](beat-evaluation.md).
