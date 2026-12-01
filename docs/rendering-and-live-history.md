# Rendering and live performance history

Historical snapshot of the roadmap before its 5 November 2026 consolidation.
The [active roadmap](rendering-and-live-roadmap.md) owns current priorities, status and
acceptance criteria. The records below retain their original wording, including superseded
defaults, completed plans and session-specific instructions; they are not new work orders.
Detailed evidence remains in the linked reports.

# Rendering and live performance roadmap

Setcast will support both a filmed DJ backdrop and direct projection from mixer audio. Browser
is the default exporter; Remotion remains available as an optional compatibility adapter.
Live and offline output share scene components, audio features and explicit time. Operator actions
must survive in the session journal so a recorded master can reproduce the performance.

## Current renderer priority, 2026-11-03

The [independent renderer replacement plan](renderer-replacement-plan.md) defines the next
renderer work: a current comparative benchmark, direct decoded video frames, capture without
intermediate image compression, resource-aware scheduling and hardware encoding, persistent
reuse, unified musical preview/export, output fidelity and a Remotion-free distribution.
Packaging and cross-platform qualification run throughout. This sequence takes priority over
broad plugin infrastructure, additional effects and scene collections for the replacement effort.

The user authorized browser-first promotion before full platform qualification. The initial
performance target is 30% lower wall time than tuned current Remotion on a predefined workload
suite at matched quality; it is not an achieved result or a speedup forecast. Existing resume,
independent preview, bounded pipelines and diagnostics are foundations already delivered.
Live software stalls and physical-device qualification retain their separate requirements.

## Renderer replacement progress, 2026-11-01

The browser exporter now has automatic resource-based worker selection, continuous audio/video
encoding overlap, hardware H.264 probing, persistent chunk and audio-preparation reuse, bounded
incremental announcement edits, and an audible preview with exact reference frames and export
controls. Transparent ProRes 4444 MOV and PNG stills are implemented with decoded and native
AVFoundation checks. These capabilities retain the Setcast time, CSS and readiness contracts.

Offline video preparation now uses BMP blob images. Exact theme/seek/loop/alpha checks, a complete
56-minute master and quiet automatic-worker comparisons pass. The measured video fixture improves
against the previous PNG preparation without changing decoded output. See the
[bitmap qualification](research/bitmap-auto-timing-2026-11-01/README.md).

The browser-first distribution is implemented separately and passes local fresh installations
with Remotion physically absent, including current cache and ProRes workflows. It remains a
candidate. The current-upstream first-export target and Linux/Windows qualification remain
unsatisfied, so Remotion stays the production default. The
[replacement plan](renderer-replacement-plan.md) records completed implementation, rejected
capture experiments and the outstanding release requirements.

## Original delivery order

The sequence below records the original scope. Completed milestones and remaining product
candidates follow; the renderer replacement sequence above sets the current renderer priority.

1. **Live performance controls and replay.** Add visual intensity, master brightness and blackout,
   smooth timestamped changes, a scene bank, beat-aligned transitions and MIDI mapping. Preserve
   one capture owner. Keep input gain separate from visual intensity. Record effective actions,
   including transition timing, instead of relying on browser animation state.
2. **Exporter measurements and recovery.** Measure decode, frame preparation, capture, encoding
   and memory separately. Preserve verified chunks for resume using a manifest identifying source
   assets, configuration and renderer versions. Optimize the measured bottleneck.
3. **Output setup and reliability.** Select a display, recover fullscreen, retain operator controls,
   report input loss privately and use a deliberate output fallback. Add four-corner projection
   correction, masks, crop and saved venue configurations before multi-projector blending.
4. **Deterministic GPU visualizers.** Add shader fields, particles and large geometric patterns as
   visualizer plugins. Keep CSS typography. Derive motion from explicit time/audio/seed; simulations
   need deterministic replay or checkpoints. Preserve random-access offline frames.
5. **Musical automation.** Curated scene progression with minimum dwell and phrase-aligned changes;
   sustained energy changes influence selection. Beat tracking needs confidence and tap override.
   A stereo master does not reliably reveal track identity or future drops.
6. **Independent preview and wider qualification.** Frame stepping, audio-feature inspection,
   readiness diagnostics and reference-image comparison. Qualify Linux, Windows, longer real
   projects, physical mixers, cameras and OBS. Reduce live effect complexity under load without
   changing the capture clock.

## Filmed DJ backdrop

Use broad shapes and restrained motion, with a configurable quiet region behind the performer.
Keep highlights and overall brightness controlled. Support small branding and a curated,
hands-off scene sequence. Provide camera test patterns and motion samples; refresh/frame-rate
settings cannot by themselves eliminate camera/display banding. A backdrop preset should favor
legibility at a distance over tiny track credits or fine spectrum bars.

## Rave projection

Use large spatial movement and clear geometry. Map bass to scale/depth, mids to density, highs
to detail. Reserve major changes for phrases or operator actions. Provide scene pads, intensity,
brightness, transition length, blackout and hold. MIDI should work without a laptop interaction
for every change. Projection setup starts with one projector, four-corner correction and masks.

## Export optimization decisions

The first two-minute 1080p browser export took about 169 seconds versus Remotion's 144 seconds
on the development machine, with some concurrent local work. This is a comparison, not a
bottleneck diagnosis or a general performance guarantee.

Readiness measurements justified reducing three stable animation-frame callbacks to two, with
font/image decoding inside the stability loop. Preserve video and scene-change correctness.
Hardware encoding helps only when encoding is
a meaningful cost. Shared analysis caching and contiguous worker assignments may reduce repeated
decoding. Capture transport and image compression deserve measurement before a pipeline rewrite.

WebCodecs supplies codec interfaces, not an HTML/CSS scene renderer. Native HTML-in-canvas
feasibility has already been sampled in [capture-feasibility.md](capture-feasibility.md).
Extend those fixtures through the independent renderer as described in the replacement plan;
preserve full CSS painting and verify the actual capture path before claiming an improvement.

## First milestone design

Visual thesis: the scene remains the full-canvas focus; performance controls form one compact,
dark operator strip using the existing accent and type.
Content plan: scene recall, intensity/brightness, transition timing, MIDI connection, then
secondary diagnostics and journal controls.
Interaction thesis: frame-driven fades, clear queued/active scene state, immediate blackout;
no decorative UI motion. MIDI changes use the same actions as pointer controls.

Keep scene selection separate from input routing and the global tempo grid. A scene recall must
not restart capture or unexpectedly change the mixer channels. Resolve preparation failures
without replacing a working scene. Journals must remain bounded and ordered under rapid input.

## Verification and completion

For each milestone, record its implemented scope and evidence here. Run `vp run ready`; run
both export acceptance suites for frame/readiness changes. Exercise the actual operator UI,
capture restart, scene failures, MIDI parsing, journal replay and arbitrary frame seeks.
Keep unqualified hardware behavior explicit. Commit coherent completed pieces on master.

### Completed milestone, 2026-10-22

Starting revision: 1d75a94. Implemented:

- Core performance state and absolute-time ramps, visual intensity, composition brightness and
  blackout. The dimmer sits outside theme CSS. Replay preserves interrupted and trimmed ramps;
  ordered automation uses binary search for frame lookup.
- Live scene bank, manual bar-aligned fades through black, readiness failure recovery and MIDI
  defaults/learning. Input capture and MIDI remain owned by the output window. Current tempo,
  routing and performance levels survive scene recall.
- Performance events in the session journal, scene snapshots only after successful preparation,
  separate manual/internal scene directories and bounded cached tail validation for appends.
- Filmed-backdrop and projection examples. Both load and render; their stills were inspected.
- Browser exporter timing metrics and a benchmark command. A 300-frame 1080p slice fell from
  16.86 to 13.40 seconds after the readiness change, with identical decoded frames. This is a
  local 20.5% reduction, not a general throughput guarantee. Direct CDP screenshot capture did
  not improve the first comparison and was not retained.

Validation: `vp run ready` passed all 434 tests, lint/types, dependency checks and smoke render.
Both export acceptance suites passed, including brightness/blackout and out-of-order requests.
The direct same-page frame check and installed-package smoke check passed. The performance UI
check passed scene saves/recall, synthetic MIDI, operator transfer, corrupt-artwork recovery and
journal replay. A final 120-second synthetic-input run passed all 16 theme selections, operator
transfer and capture restart, with zero dropped analysis samples and bounded feature caching.
Physical controllers, camera/display interaction and projector routing remain
unqualified. See [live-performance.md](live-performance.md) and
[browser-renderer.md](browser-renderer.md) for commands and limits.

### Completed resume milestone, 2026-10-22

Starting revision: 1872692. Implemented browser-only `render --resume`, including CLI progress
for reused frames and explicit rejection by Remotion. Completed silent chunks use an atomic
manifest beside the output. Project settings, source contents, adapter/bundle code and runtime
identity determine reuse. Chunk checksums reject damaged files; ffprobe validates new chunks
before publication. Missing/invalid chunks render again, and final output replacement stays
atomic. Successful output removes the checkpoints; failure retains completed work.

The checkpoint directory has an exclusive writer lock. An abandoned lock requires checking
the recorded process before manual removal. Resumable jobs reject remote/untracked resources
and require embedded CSS dependencies. Source metadata is rechecked during the job. Checkpoints
are local recovery files, with additional disk and hashing cost. Details and recovery instructions
are in [browser-renderer.md](browser-renderer.md#resume-an-interrupted-export).

Validation: all 437 tests and `vp run ready` passed. Both exporter acceptance suites passed.
Installed-package smoke covers `--resume`. The recovery check reused 30 of 75 frames and
captured the remaining 45, with identical decoded output to an uninterrupted export. A complete
checkpoint set reused all 75 with no new captures. Missing/corrupt chunks and changed
audio/artwork/configuration/encoding rebuilt correctly; source changes during a job and untracked
resources failed explicitly. Relative asset paths were exercised. CI now includes browser
acceptance and recovery; its Linux run has not been executed from this local session.

### Completed GPU field milestone

Starting revision: 9f63697. Implemented the first deterministic GPU visualizer, `field`, ahead of
projector setup at the user's request. It draws broad WebGL 2 contours using explicit seed/time, bounded time phases
and current audio features. CSS supplies color and composition. Configurable resolution bounds
the drawing buffer; no simulation history, new dependency or renderer-specific import is needed.
Remotion stays the default and the visualizer is opt-in.

Both exporters passed repeated stills and exact decoded-frame comparisons between one-worker
and two-worker chunked exports. The browser check passed shuffled/backward seeks, concurrent
fresh capture pages, scene remounts, seed/audio changes, CSS resizing/color, portrait output,
unavailable WebGL and forced context loss. SwiftShader also repeated frames exactly within its
own backend. Synthetic live input advanced and restarted with no
dropped analysis samples. Physical hardware and cross-driver identity remain unqualified.
`vp run ready` passed all 440 tests, lint/types, dependency checks and smoke render;
installed-package smoke with browser export passed too. CI now runs the field check.

The short 1080p capture comparison was about 20 frames/s for field at half/full resolution,
spectrum and radial on the local Apple M1 Pro. This measures capture/readiness overhead too;
it does not establish a GPU speedup or live frame rate. See [gpu-visualizer.md](gpu-visualizer.md)
for configuration, limits and reproducible checks. The runnable preset is `examples/live-field`.

### Completed output reliability milestone

Implemented session display selection through the Window Management API, explicit fullscreen
recovery, private exit/disconnection notices and clean output after unexpected operator closure.
Capture now distinguishes available input from a running but muted track. Input loss defaults
to black with an optional quiet scene; missing packets and interrupted contexts fail explicitly.
Adaptive resolution reduces only the live GPU field under sustained overload, with slower
recovery and an operator override. Audio capture timing and offline resolution remain explicit.

The browser regression uses actual Chromium capture/fullscreen with simulated display inventory,
track events and slow animation callbacks. Physical projector routing and device unplugging
remain unqualified. Four-corner correction, masks and saved venue geometry were completed in the projector milestone below.
See [live-input.md](live-input.md#output-setup-and-recovery) for controls and limits.

Validation: `vp run ready` passed all 445 tests, lint/types, dependency checks and smoke render.
Both exporter acceptance suites passed, including deterministic GPU frames. The output recovery
and existing performance/MIDI/journal browser checks passed. Operator and output screenshots
were inspected; CI now runs the output regression. An initial cache stress-test timeout under
concurrent Chromium load passed when the full validation suite ran alone.

### Completed export optimization milestone

Browser capture now overlaps the next frame with encoder writes, removing the batch barrier
between workers. Buffering stays bounded to one pending capture per worker plus the active
write. Capture failures interrupt pending waits and settle resources before cleanup. Existing
frame assignments, JPEG quality, absolute-time readiness and resume semantics are preserved.

Two 300-frame 1080p comparisons improved from 13.55/14.19 seconds to 10.56/10.48 seconds,
a local 22–26% reduction. All four decoded videos matched exactly. Audio-window preparation and
encoder backpressure were small relative to screenshot/readiness time, so shared analysis
caching, hardware encoding and compression changes remain measurement-driven follow-ups.
See [browser-renderer.md](browser-renderer.md#capture-and-encoding-overlap) and its raw measurements.

Validation: `vp run ready` passed all 450 tests, lint/types, dependency checks and smoke render.
Both exporter acceptance suites, resume recovery and installed-package smoke with browser
export passed. The live output check also verifies that quality changes keep artwork mounted.

### Completed automatic sequence milestone

Implemented ordered saved-scene lists, per-entry dwell, loop, hold/resume and skip. Lists can be
provided in live.yaml, edited in the operator UI and exported. Dwell uses available capture time
after fade-in; input loss and blackout pause it. Manual scene recall takes control. Failed or
cancelled recalls settle explicitly and hold progression; capture restart requires Run again.
Effective scenes and ramps use the existing journal path. Saved snapshots omit sequence settings.

Validation: all 456 tests and `vp run ready` passed. The Chromium sequence check passed dwell,
loop, hold/skip, manual takeover, failed artwork recovery, usable journal snapshots and capture
restart. The existing performance/MIDI/journal check passed and operator screenshots were
inspected. CI now includes the sequence check. Automatic beat tracking and energy-based scene
selection remain follow-ups.

### Completed one-projector milestone

Implemented opt-in four-corner correction, source crop, up to eight fixed output masks, a static
calibration pattern and up to 16 named venue profiles with versioned JSON import/export. YAML
can supply initial geometry. Invalid configurations keep the working output; loading a venue
turns off calibration. Blackout and input-loss fallback cover the pattern.

Geometry stays separate from scenes and journal snapshots. An iframe keeps theme/art measurements
in composition coordinates while its outer transform maps to the projector. Font readiness uses
the iframe document; capture continues in the parent. The direct scene path remains the default.
See [projector-setup.md](projector-setup.md) for alignment, controls and profile storage behavior.

Validation: `vp run ready` passed all 462 tests, lint/types, dependency checks and smoke render.
Both exporter acceptance suites and installed-package smoke with browser export passed. The
Chromium projector check covers GPU motion, unwarped artwork measurements, delayed fonts,
invalid corners, drag/keyboard adjustment, crop/masks, pixel-black calibration blackout, profiles,
scene recall and snapshots. Existing sequence, performance/MIDI/journal and output recovery
checks also pass. Operator and calibration screenshots were inspected. The output test now
scopes artwork upload separately from venue import; CI includes the projector check. Physical
projector alignment and sustained performance remain unqualified.

### Remaining product candidates

The configuration, rendering and host APIs are mapped in [platform.md](platform.md). These
candidates remain useful beyond the active [renderer replacement sequence](renderer-replacement-plan.md#delivery-sequence).
Browser-first promotion is complete. Platform qualification and throughput objectives remain
follow-up work under the 3 November pre-release decision.

1. **Explicit plugin loading in the stock CLI.** Implemented through configured package schema
   and browser entries, with declared assets, scene persistence and content identity. Installed
   workflow verification is tracked in [the plugin plan](visualizer-plugins-plan.md).
2. **Portable scene collections.** Package scenes, artwork/fonts and a versioned manifest with
   display names, previews and energy tags. Validate paths and dependencies before import. Keep
   venue geometry, device routing, MIDI and active performance state outside scene recall. Saved
   self-contained scene directories are the existing building block; archive transfer and a
   collection format are not implemented.
3. **A concrete live metadata adapter.** Choose one transport with a reproducible captured fixture,
   then define its adapter contract around that consumer. Map source observations onto capture
   time, retain timing uncertainty and source identity, handle reconnect/duplicates, and record
   replayable events. Manual journals already work; hardware deck occupancy and protocol adapters
   do not. Avoid inventing an adapter framework before the first real integration establishes it.
4. **Labeled music for beat tracking.** Extend the evaluation corpus with legally usable, labeled
   passages across steady four-floor, breaks, half-time, offbeat accents and tempo changes. Measure
   tempo, metrical level, phase error and false confident locks separately. Current spectral novelty
   experiments did not justify replacing live energy detection. Continuous following and downbeat
   inference need evidence beyond synthetic pulses and unlabeled coverage.
5. **Renderer and device qualification.** Local hour/two-hour workloads and a full 56-minute real
   master are now exercised; see [qualification-2026-10-23.md](qualification-2026-10-23.md). Repeat
   on Linux/Windows and additional drivers, then physical mixers, MIDI controllers, cameras and
   projectors. Further export optimization should target measured capture costs, with decoded
   parity, readiness and bounded memory checked for every retained change.
   For live software stalls, first separate scene preparation, recovery and concurrent load using
   the [software qualification plan](software-qualification-plan.md#follow-up-investigation).
6. **More GPU effects with explicit resource budgets.** The public stateless shader canvas is ready
   for external authors. Profile cost at target resolutions and qualify recovery in the same
   workload. Accumulated particle state requires deterministic replay or checkpoints before it can
   support arbitrary seeks and independent export workers.
7. **Projection beyond one flat target.** Qualify the current setup with a physical projector first.
   Curved meshes, color matching and multi-projector edge blending each need separate geometry,
   calibration and overlap contracts.

These are remaining candidates, not claims of implemented features. No recurring automation or
external publication is installed by the autonomous development session.

### Sustained workload tooling

`packages/renderer-browser/bench/endurance.ts` accepts versioned JSON workloads for live input
and browser exports. It streams samples, checkpoints reports, repeats live scenes/announcements
and capture restarts, validates journals and checks exported stream structure. Workloads use
existing live configuration and renderer contracts. See [endurance.md](endurance.md).
This enables longer local and cross-platform qualification; it does not itself establish
physical hardware support or a memory bound for the entire browser process tree.

### Completed camera setup patterns

Core now exports a strict test-pattern schema, versioned settings format and renderer-independent
React component with explicit size, time and brightness. Alignment, grayscale, detail and motion
patterns work in direct output and inside projector correction. The live operator can show/hide,
adjust and transfer settings; live.yaml supplies initial settings without activating output.
Settings belong to output setup and survive scene recall, but do not enter saved scenes or
performance journals. The existing projector alignment control uses the same component.
Brightness, blackout, input-loss fallback, crop and masks still apply. See [camera-setup.md](camera-setup.md).

Validation: 510 tests and `vp run ready` passed. Installed-package smoke with browser export
passed. The camera Chromium check covers static output without input, all four patterns in
landscape and portrait, explicit-time motion, settings transfer, scene recall and projected
blackout. Existing output-recovery and projector checks passed. Pattern and operator images
were inspected. Physical display/camera flicker, exposure and moiré remain unqualified.

## References

- [WebCodecs specification](https://www.w3.org/TR/webcodecs/)
- [Chrome Window Management API](https://developer.chrome.com/docs/capabilities/web-apis/window-management)
- [Resolume projection transformation](https://resolume.com/support/en/output-transformation)

## Implementation record: sequence and one-projector setup

Delivered automatic scene progression, then projector geometry, with separate validation and
commits. Browser is now the default exporter; Remotion remains optional.

- Sequence: an explicitly started, ordered list of saved scenes with per-scene minimum dwell,
  looping, hold/resume and skip. Dwell uses available capture time and starts after a transition
  completes. Reuse manual bar alignment, fade/readiness and journal paths. Manual scene recall
  takes control; failed recall holds progression. Capture restart requires explicit restart.
  YAML supplies the curated list; the operator can reorder/edit it and export settings.
- Projector: normalized four-corner homography, source crop, rectangular output masks, an explicit
  calibration pattern and named venue profiles with JSON import/export. Geometry belongs to the
  live output session and is excluded from saved scenes/journal replay. Invalid or crossed corners
  are rejected before changing the working output. Brightness, blackout and input-loss fallback
  must cover the test pattern as well as the scene.
- Projected scenes render inside an iframe so theme layout measurements stay in composition
  coordinates while the iframe itself is warped. Font readiness must use that document. Keep the
  existing direct scene path when projection is disabled. Capture stays in the parent window.
- Visual thesis: retain the dark, compact operator workspace and one accent. Content: sequence
  actions and ordered rows beside the bank; projection editor and venue controls in Output setup.
  Interaction: existing frame-driven fades, direct corner adjustment, explicit pattern toggle;
  no decorative animation or calibration controls on the projected image.
- Verification: state-machine and geometry/schema tests, real Chromium operator workflows,
  journal replay, failure/restart behavior, scene/readiness regression, both exporter acceptance
  suites for the document binding, installed packages and `vp run ready`. Physical projector
  alignment and camera behavior remain hardware qualification work.

## Independent preview delivered

`preview --renderer browser` and `renderer: browser` now select a frame inspector independently
of Remotion Studio. It shares the browser export driver, with exact seeking, silent sequential
playback, rendered audio/timeline inspection, readiness diagnostics and local reference-image
comparison. Resolved project inputs reload automatically; invalid edits retain the last valid
project. Browser is now the default; Remotion remains optional. See [independent preview](independent-preview.md).

The browser bench covers export-frame agreement, backward seeks, video loops, reference import,
reload and recovery. The CLI is exercised with Remotion imports forbidden. Wider platform and
physical hardware qualification remain open; this completes the preview portion of milestone 6.

## Implementation plan: tunnel and constellation

Starting revision: ab73cac. Adds two opt-in WebGL 2 visualizers next to `field`, with the same
frame contract: every draw is a pure function of absolute time, current audio features, seed,
configuration and CSS color. No visualizer keeps simulation state between frames.

- Shared shader canvas. Move context creation, program linking, CSS color readback, bounded
  drawing-buffer size, context-loss errors, disposal and live `renderScale` into one component.
  `field`, `tunnel` and `constellation` supply a fragment shader and their uniforms. Field
  pixels and error wording stay unchanged.
- `tunnel`: a large perspective tunnel of polygon or round rings and wall spokes, for rave
  projection. Bass breathes depth and widens rings, mids light seeded wall panels, highs add
  intermediate detail rings. Travel and spin are reduced on the CPU to bounded phases; ring and
  panel identities use integer hashes with a fixed period, so long sessions keep precision.
- `constellation`: drifting points linked by fading lines in three parallax layers that fly
  toward the viewer, for a filmed backdrop or projection. Points move on bounded orbits of
  integer multiples of CPU-reduced phases. Layer cycles and drift come from absolute time;
  integer hashes (no `sin` hash) choose positions. Bass swells points, mids lengthen links and
  highs twinkle points. An exact 3x3 neighbor search draws every link that crosses a pixel.
- Configuration through `visualizerSchema` with written errors, registration in both registries,
  `.sc-tunnel`/`.sc-constellation` placement in base.css, live presets under `examples/`,
  README and `docs/gpu-visualizer.md`. No theme default changes.
- Verification: motion/schema unit tests; the browser GPU check generalized to all three
  visualizers (random and backward seeks, fresh workers, seed and audio response, CSS
  color/size, portrait, scene remounts, unavailable WebGL, context loss, live input, adaptive
  scale, SwiftShader); export acceptance stills and worker/chunk frame identity for both new
  visualizers in both exporters; capture benchmark; inspected stills under
  `examples/demo/out/gpu-check/`. Physical projectors and cross-driver identity stay unqualified.

### Completed GPU visualizer expansion

`tunnel` and `constellation` are implemented as planned above, on a `ShaderCanvas` shared with
`field`. Live presets: `examples/live-tunnel` (projection) and `examples/live-constellation`
(filmed backdrop with a CSS-masked quiet region). Browser is now the default exporter, and no
theme default changed. The tunnel's twist turns the whole wall about the center, rather than only
the spokes, because spiralling spokes alone read as unrelated straight lines. Constellation
links are drawn from the twelve neighbor pairs that can cross a pixel; that cut its historical
SwiftShader readiness measurement from 197 to about 70 ms at half-resolution 1080p. The benchmark
now includes screenshot readback because readiness alone does not measure completed drawing;
see [gpu-visualizer.md](gpu-visualizer.md) for the current capture measurements.

Validation: `vp run ready` passed all 474 tests, lint/types, dependency checks and smoke render.
Both exporter acceptance suites passed repeated stills and identical decoded frames between
one- and two-worker chunked exports for all three GPU visualizers. The browser GPU check passed
for each visualizer (seeks, fresh workers, seed/audio/CSS/portrait, scene remounts, missing
WebGL, context loss, SwiftShader order independence) plus stacked live input and capture
restart. The output check verified adaptive resolution on all three canvases. The projection
check and installed-package smoke with browser export passed. Stills, portrait, software and
live preset images under `examples/demo/out/gpu-check/` were inspected. Capture throughput
matched SVG visualizers on the local M1 Pro; see [gpu-visualizer.md](gpu-visualizer.md) for
the measurements. Physical projectors, cameras, sustained GPU load and cross-driver pixel
identity remain unqualified.


## Completed energy-aware scene selection

Opt-in `live.sequence.mode: energy` selects low, medium or high tagged scenes after sustained
smoothed RMS/bass energy and the existing minimum dwell. Hysteresis rejects threshold chatter;
`any` is a fallback, and no match retains the current scene. Ordered progression stays default.
Manual hold/skip, non-looping lists, transition readiness and effective-scene journaling remain
shared with the ordered sequencer. Input loss, routing changes and blackout reset classification.
See [live-performance.md](live-performance.md#energy-aware-scene-selection).

Validation: `vp run ready` passed 479 tests, lint/types, dependency checks and smoke render.
The energy Chromium check passed synthetic live capture, transient rejection, sustained scene
selection, hold/resume, settings export and journal recording. The existing ordered-sequence
check also passed. The operator screenshot was inspected. Physical mixers remain unqualified.

## Completed assisted beat-tracking prototype

Opt-in live analysis estimates BPM, beat phase and evidence with explicit listening/uncertain/
locked states. The operator adopts a locked estimate through the existing tempo and journal
path; speculative estimates never rewrite output. Manual BPM, tap and downbeat controls remain
valid. Analysis retains eight seconds of onset values and reads cheap stereo energy from the
existing PCM ring without additional FFTs. See [live-beat-tracking.md](live-beat-tracking.md).

Synthetic regular percussion locks; half/double-time competition, missing rhythm and unstable
phase prevent adoption. Local recorded D&B excerpts remained uncertain. This is an assisted
prototype, not a qualified continuous follower. Physical mixer timing and musical downbeats
remain unqualified.

Validation: `vp run ready` passed 484 tests, lint/types, dependency checks and smoke render.
Chromium beat capture/adoption/journal/restart and existing performance/MIDI/scene/replay
checks passed. The final operator screenshot was inspected.

### Shared beat-analysis contract

The detector's bounded evidence tracker and window estimator now live in core. Adapters feed
ordered absolute 100 Hz onset samples; the live adapter supplies the existing stereo log-energy
novelty. Estimates expose periodicity, phase concentration and competing-tempo margin for
evaluation. The initial range can be configured with `beatTracking.range` in live.yaml, without
enabling detection or changing scene content. Acceptance thresholds and explicit adoption remain
unchanged. This establishes a common contract for comparing onset methods, not a claim of better
real-music accuracy. See [live-beat-tracking.md](live-beat-tracking.md#core-analysis-contract).

Validation: 515 tests and `vp run ready` passed. Core checks cover clock validation, gaps,
bounded history, configuration isolation and diagnostics. The Chromium beat check passed
configured-range startup, confidence loss, adoption, journaling and restart.

### Beat evaluation workbench

Versioned corpora now compare the shared tracker across stereo energy, three-band and bass-only
onset inputs. Synthetic fixtures have authored grids; file segments can supply partial reference
intervals or remain explicitly unlabeled. Reports distinguish coverage, tempo errors, phase
errors and false locks, retain source hashes and stream observations. Cancellation and short
recordings fail explicitly with retained reports. See [beat-evaluation.md](beat-evaluation.md).

The first corpus exposed half-beat shifts under strong offbeat accents and stale locks after
abrupt tempo changes. Simple filter candidates did not justify replacing the live baseline;
six real-recording segments supplied coverage evidence only. Validation: 520 tests and ready
passed, including metric/decoder/configuration checks and a complete synthetic evaluation.

### Recent beat evidence

Confidence now also requires recent accents to agree with the candidate grid. The unchanged
eight-second estimator can no longer retain a lock solely on old periodicity when current
transients have moved away. The abrupt tempo-change fixture cleared its stale lock at the next
half-second observation, with regular-pulse and four-floor coverage unchanged for the live
energy method. Offbeat ambiguity remains unresolved; accepted output timing still changes only
through the operator. The expanded evaluation corpus covers phase-continuous changes, phase
steps and missing beats. Validation: 521 tests and ready passed; the live beat browser check
passed adoption, confidence loss, journal and capture restart.

## Completed effect packages

Starting revision: a562f96. `plugins:` loads effects as well as visualizers: a package's
`/setcast` definition contributes exactly one `visualizer` or `effect`, and its
`/setcast/browser` drawing supplies `filter`, `Under` or `Over`. Each project gets its own effect
catalog; `effectPluginSpec` checks the schema (name literal, a defaulted `amount`, an exact
`scope`) and limits default routes to the effect's own mix-scope `fx-<name>` targets, in Node and
in the generated browser entry. No effect name may be another followed by a hyphen. Package
effects work in every workflow visualizer packages do, the play and preview toggles list them,
declared media is copied and fingerprinted, and announcement-only chunk reuse is disabled for
them. `effectSchema`, `numberSetting`, `wholeNumberSetting` and `EffectScopeSchema` are public.
Docs: [plugin packages](plugins.md), [effect packages](effect-plugins.md) with a tutorial, and
the [`setcast-fx-leak`](../examples/setcast-fx-leak) example.

Validation: `vp run ready` passed 730 tests, lint/types, ban-check and the smoke render. Both
export acceptance suites passed. `vp run package-smoke` passed with both fixtures and the leak,
including the optional Remotion export. Worker-frame comparisons of the fixture effect and the
leak were identical at one, two and four workers in landscape and portrait (sterile-tech,
640x360). Linux, Windows, live hardware and physical displays were not tested with package
effects.

## Completed external events

Phase 8 of the [extensibility design](extensibility-design.md), commits `b638dfa` through
`527d509`. A local process can post one JSON event to `setcast live`'s `POST /events`: a cue
(`{"type":"cue","kind":"drop"}`, or a namespaced kind with optional data) or a credit
(`{"type":"credit","title":"…","artist":"…"}`), with an optional `id` for retries. `setcast live`
prints a random token per run, required in `X-Setcast-Token` and compared in constant time; a
foreign `Origin` is refused even with it. The server validates the event with core
`readExternalEvent` before any window sees it (16 KiB body, `id` 1-128 visible ASCII, credit title
1-500 characters after trimming, artist at most 500, the phase 7 cue rules), so an invalid event
gets a 400 naming its field. One output window receives events over a streaming `fetch` of NDJSON
lines (`POST /events/stream`) and answers each delivery (`POST /events/answer`); both page routes
keep the exact-origin and `X-Setcast-Player` rule. Further windows wait and take over when the
first closes; a window whose stream ends reconnects. The window stamps each event on arrival on
the capture clock, fires a cue through `LiveCues.fire` and journals a credit through
`JournalRecorder.credit` (the **Log track now** line shape, only while a journal records), and
answers after the journal outcome. Responses carry `sample` (capture) and, when journaled,
`journalSample`; `sample` equals `journalSample` plus the header's `originSample`. The server waits
2 s (504), bounds outstanding deliveries to 32 and the receiver's unread stream to 1 MiB (503), and
remembers applied and unknown ids for ten minutes, at most 10,000 (new ids beyond it get a 503);
the window remembers applied ids from settlement. A retry of an unanswered id goes to the same
window, which answers duplicate, or gets `unknown-outcome` after a takeover. `setcast play`,
preview and export servers have no event routes. Docs: [live events](live-events.md) with the
response and reason tables, a `curl` quick start and
[`examples/live/forward-events.mjs`](../examples/live/forward-events.mjs), and updates to
[live input](live-input.md#session-journal-and-replay) and
[live performance](live-performance.md#cues).

Departures from the design: every response body is JSON with `accepted`, and refusals carry
`reason` and `message`; the design's 400, 403 and 504 bodies are plain messages. Added reasons:
`invalid` (400), `token` and `origin` (403), `method` (405), `no-window` and `no-journal` (409),
`busy` (503) and `no-answer` (504). A credit refused while capture is not running uses
`not-running`, like a cue. `unknown-outcome` also answers when no window is connected. A late
answer within 30 s settles an id that received a 504. The memories refuse new ids at their limit
instead of evicting, and the output window reconnects its stream.

Validation on macOS (M1 Pro, Node 26.7.0) at `527d509`: `vp run ready` (901 tests and the smoke render), the
events, cues, MIDI, performance, sequence, branding, output and player benches, `vp run
package-smoke` with and without `--browser`, and `vp run export-acceptance` for Remotion
(`--gl swangle`) and the browser adapter, because `server.ts` also serves capture. All passed.
`bench/events.ts` (now in CI) covers the verification list: a burst of refused cues leaves one
notice; without a journal a cue applies with `journaled: false` and a credit gets 409; a journal
started a second into capture holds each event at its response's `journalSample`, and `sample`
equals it plus `originSample`; a full queue and a failed append, for a cue and for a credit; a
repeated `id` applies once; a missing token is refused; with two windows only the first receives;
and a window closed after applying and before answering, and one closed before applying, both
yield 504 and then `unknown-outcome` after a takeover. The `curl` quick start and the forwarding
script ran as written against `setcast live examples/live` in zsh. One full `vp test` run during
review failed 14 tests whose output was not kept; the three runs after it passed. Linux, Windows
and a real hardware adapter were not tested.

Two review rounds ran. Round 1 found eleven issues. Fixed: a late answer of one delivery could
clear or overwrite another delivery's outcome; a window that stopped reading could buffer events
without bound (now 503 past 1 MiB unread); a pending credit could expire from the window's memory;
16 KiB of nested cue data overflowed validation; an oversized chunked upload could lose its 400; a
top-level `__proto__` field was dropped silently; the forwarding script could send the token
off-machine and missed body failures; the quick start exported a fixed token; and the bench lost
page errors. Declined: idempotent journal appends for a lost acknowledgment (a loopback write path
that loses its response has failed and stopped the journal, and the contract refuses such a
credit), header-arrival ordering of concurrent requests (separate connections have no order a
poster can rely on; sequential posting keeps order), and deadlines on the window's answer requests
(they go to the same process that delivers). Round 2 found nine. Fixed: eviction at the id limit
broke the ten-minute guarantee (new ids are now refused, on a monotonic clock); nested values in
other fields could still crash `describeValue`; a window whose stream ended stopped receiving for
good; the quick start's `read -p` failed in zsh; curl honored proxies; the page routes' trust of
local processes was undocumented; and a failed test setup left its fixture. Declined again: the
lost-acknowledgment case (documented instead) and further browser-side bounds, which the server's
32 deliveries, the unread-stream limit and the journal's bounded queue already limit.

## Completed live cues on stage

Phase 7 of the [extensibility design](extensibility-design.md), commits `211a782` through
`21d06cf`. A cue marks a moment of the music on the live stage: `drop`, `breakdown`, `buildup`,
`rewind`, `section_end` or a namespaced kind such as `vj:strobe`, with optional JSON data on a
namespaced kind. The operator fires one from a button row and a **Cue kind** field under the
sliders, or from a MIDI `cue:<kind>` action, which triggers on a note-on or a control change's
rising edge and has no default mapping. Cues are session state on the capture clock
(`LiveCues.fire`, which returns accepted or refused with a reason, and a promise of the journal
outcome). Core `liveMixState` derives the live mix state from them, so the stage's sections,
`data-section`, `--since-*`, `in:<section>` and `since:<kind>` routes, `when:` and glitch's drop
bursts react as in a recorded set, and an effect's earlier-moment routes see the cues at those
moments. Journals record each cue with its data, and `setcast replay` writes them as annotations,
so the replay shows the same reaction. Starting the input or **Start journal** clears the cues; a
session keeps the last 68 seconds of cues and the latest of each kind, at most 256 kinds and 4096
cues. Same-sample section cues keep only the last, live and in the replay. The live loader warns
only about routes that cues cannot move. The journal now records the ramps and up to two scene
changes made while it opens, which it previously dropped. Docs:
[live performance](live-performance.md#cues) with a strobe pad walkthrough,
[live input](live-input.md#session-journal-and-replay) (the journal's cue lines and the replay
limit), [MIDI controls](midi-controls.md), [modulation](modulation.md), the
[renderer contract](theme-plugin-contract.md) and [overlays](visualizer-plugins.md#overlays) in a
live session.

Departures from the design: a namespaced kind whose namespace is a built-in annotation kind
(`drop:x`) is refused as a typo; a cue kind has at most 100 characters and its data at most
1024 bytes of JSON without an own `__proto__` key, so 4096 held cues and a journal line stay
bounded; cues are accepted during scene transitions; **Start journal** clears the cues even when
the journal then fails to open; and `scenePad` and `controlAction` are removed in favor of
`parseMidiAction`.

Validation on macOS (M1 Pro, Node 26.7.0) at `21d06cf`: `vp run ready` (881 tests and the smoke
render), `vp run export-acceptance` for Remotion (`--gl swangle`) and the browser adapter,
`vp run package-smoke` with and without `--browser`, and the cues, MIDI, performance, sequence,
branding, projection, measure, player, transport, output, camera, energy, beats and preview
benches. `bench/cues.ts` (now in CI) fires a panel drop and a MIDI pad strobe, reads them on the
stage, sees a drop inside Signal's 0.3 s lookback, starts a journal after a breakdown and checks
that both the stage and the replay begin without a section, compares the replay's annotations and
`--mod-*` values with the live ones, learns a namespaced cue and fills the kind limit to its
refusal notice. A CLI test replays a journal with a pad cue without data and two section cues at
one sample and compares the section and `since:` values with `liveMixState` frame by frame. The
strobe pad walkthrough was run as written against `setcast live`. `bench/performance.ts` failed
in about one run of five when the journal's last sample gave a seek value the range input did not
read back as written; `21d06cf` fills a short value and four reruns passed.

Two review rounds ran. Round 1 found nine issues: a cue from a capture restarted while the
journal opened reached the old journal, a scene change or a 13th cue during opening changed or
lost the replay's reaction without a notice, data was applied before the journal checked it and
`__proto__` was dropped silently, glitch's replay differences were undocumented, a tied group held
the cue limit forever and was built quadratically, `since:note` lost its warning, and the strobe
walkthrough skipped connecting MIDI; all were fixed. Declined: keeping `scenePad` and
`controlAction` as wrappers (Setcast is pre-release and `parseMidiAction` replaces both), accepting
`drop:x` and larger data (departures above), and restoring cues after a failed journal start
(documented instead, since the press already cleared the stage). Round 2 found ten: a revoked art
blob URL and a restarted capture's ramps and scenes could corrupt the opening journal, only the
last scene change of the opening survived, a replay lookback before time zero saw a sample-zero
cue, retention kept the last cue of an old tied group, an idle session kept deriving state from
an expired burst, glitch spacing compared seconds in floating point, a valid MIDI export exceeded
the import limit, live warnings missed `since:drop:x`, and some errors omitted values or the
journal entry; all were fixed. Of round 2's request to index cue lists across queries, the pruning
part was done; a query over a full 68 s window (4096 cues) costs about 0.18 ms, which an index
would not remove at the limit, so none was added. Linux, Windows and physical MIDI controllers
were not tested with cues.

## Completed overlays

Phase 6 of the [extensibility design](extensibility-design.md), commits `f1eb79c` through
`5ff3fc6`. An overlay is a visualizer plugin that draws information instead of audio; it has no
kind, registry or schema key of its own. Any element inside the stage with `data-sc-measure`
receives `--bg-luma-behind` and `--bg-detail-behind` like the built-in measured elements while the
stage shows measured image art, and neither with no art, video art, transparent output or a box
outside the frame (such an element gets `initial`, so it does not inherit a measured ancestor's
values). Each pass also clears the previous pass's elements, and a `MutationObserver` on the stage
measures again when a component changes the stage's DOM after its own state changes, such as when
a readiness hold resolves; every pass drops the pending records, so its own writes trigger nothing.
[`examples/setcast-viz-lower-third`](../examples/setcast-viz-lower-third) is a local package that
shows the first focused play's label and an `extensions` catalog number, and a countdown to the
next mix drop, with measured legibility plates. `describeValue` is exported from `@setcast/core`,
and the shared number settings now report `.nan` and `.inf` as written. Docs: the
[overlays](visualizer-plugins.md#overlays) section with a tutorial, the
[renderer contract](theme-plugin-contract.md), [plugin packages](plugins.md), the
[mix model](dj-mix-model.md) and the [effect helpers](effect-plugins.md#public-helpers).

Validation on macOS (M1 Pro, Node 26.7.0) at `5ff3fc6`: `vp run ready` (851 tests and the smoke
render), `vp run export-acceptance` for Remotion (`--gl swangle`) and the browser adapter,
`vp run package-smoke` with and without `--browser` (the example rendered without
`node_modules` in both exporters over white and grey art), and the measure, projection,
plugin-styles and GPU benches. `bench/measure.ts` (now in CI) renders bright art, no art, video
art and dark art from per-play backgrounds in shuffled order on one page, a fresh page and a
transparent page; reverting each stage fix alone makes it fail. A 330-frame 1080p slice with the
overlay rendered identical decoded frames with four capture workers and with `--concurrency 1`,
over the demo art and over busy art. Stills over the local dark, bright and busy test images,
with and without `--bg-correction: 0`, and in portrait were read before committing; none are
committed. Measuring the five built-in elements of a sterile-tech slice took 1.2 ms a frame, the
lower third's two plates about 0.1 ms more and sixteen further elements about 0.05 ms more; the
observer fired zero times over 180 frames. Two review rounds ran; every finding was fixed and
none was declined. Linux and Windows were not tested with overlays.

## Completed configuration variants and library use

Phase 5 of the [extensibility design](extensibility-design.md), commits `26974f1` through
`eed91ae` (`5392028` inside the range repairs a phase 4 package-smoke assertion). `--config
<file>` on render, still, clip, preview, play, validate, inspect, chapters, analyze, import and
`schema --project` selects a YAML file in the project directory instead of `setcast.yaml`, so one
project holds a 16:9 and a 9:16 variant. The value is checked once before any read; a directory
part, an absolute or drive-qualified path, a non-YAML name, `live.yaml`, a missing file, a
directory, an unreadable file and a link outside the project each fail with a three-part error.
`--config` with `--live` is a usage error. Loading, validation reports, warnings, the preview
watcher and its exports, the player's selections, Save scene (which still writes the saved
scene's `setcast.yaml`) and both `--write` commands use the selected file. `loadProject` takes
`configFile` or a `config` object. `schema --project --live` reads `live.yaml`. The `analyze
--write` merge is `mergeDraftAnnotations` in `@setcast/core/node`. Docs: [library use](library.md)
with [`examples/library/render.mjs`](../examples/library/render.mjs), the README's variant passage,
[configuration schemas](configuration-schemas.md), [plugin packages](plugins.md), the
[platform guide](platform.md) and [independent preview](independent-preview.md).

Validation on macOS (M1 Pro, Node 26.7.0) at `eed91ae`: `vp run ready` (850 tests and the smoke
render), `vp run export-acceptance` for Remotion (`--gl swangle`) and the browser adapter, and
`vp run package-smoke` with and without `--browser`, both of which run the library example on an
installed portrait variant. `bench/preview.ts` timed out once waiting for audible playback to pass
1.5 s when run right after the acceptance suites, then passed in two reruns at the same revision
and once at `c182f03`. Checked by hand: two variants rendered into one `--cache` directory keep
separate entries and reuse only their own chunks; Save scene from a variant through the player
server, then `validate` on the saved directory without a flag; `preview --config` publishes a new
revision when the variant changes; `analyze --write --config` writes only the variant. Two review
rounds ran. Declined: export identities stay keyed by the resolved project, so variants that
resolve identically share chunks; standalone `schema --config` reports the missing `--project`
instead of an unknown option; the `import --write` reread keeps its own message because the
importer load reads the same file first; `saveScene` does not keep the old string fourth
argument and throws for it instead. Linux and Windows were not tested with variants.

## Completed live controls as route sources

Phase 4 of the [extensibility design](extensibility-design.md), commits `30342e5` through
`2fd4cc4`. Performance state gains `controls`, up to eight levels from 0 to 1, in `performance:`,
`automation:` ramps and journal `performance` events. A route reads one with `control:<n>`, so a
knob can drive any `--mod-*` target, including an effect's `fx-<name>` strength. Intensity does not
scale controls. MIDI actions `control-1` to `control-8` set a level from a control change and toggle
it on a note-on; they have no default mapping and the profile version stays 1. The operator panel
shows a slider for each control the shown scene's live routes read, labelled with its targets, and
a hint when none does; a scene recall keeps the levels. Journals record control changes, including
ones made while the journal opens, and `setcast replay` writes them into `automation:`. Recorded
loading warns about a control that nothing sets. Docs: [modulation](modulation.md#live-controls),
[live performance](live-performance.md#live-controls), [MIDI controls](midi-controls.md) and the
knob-and-pad walkthrough in [effects](effects.md#driving-an-effect-from-a-knob).

Validation on macOS (M1 Pro, Node 26.7.0) at `2fd4cc4`: `vp run ready` (833 tests and the smoke
render), `vp run export-acceptance` for both adapters, `bench/midi.ts` (a knob and a pad on one
control reaching different results, learning `control-3`, the slider labels and the no-route hint)
and `bench/performance.ts` (a slider kept across recall, and a learned MIDI knob whose live
`--mod-*` value equals the one the recorded player draws from the `setcast replay` project) passed.
The effects walkthrough was run as written in the live harness. Two review rounds ran. Declined:
a MIDI level change queued in the last 100 ms of a scene transition can apply just after it, and a
live frame evaluates a running ramp at capture time while the replay uses frame time, so the two
can differ by up to a frame during a 150 ms ramp; both predate this phase and apply to intensity
and brightness too. Linux, Windows and physical controllers were not tested with live controls.

## Completed route sources for annotation kinds and bands

Phase 3 of the [extensibility design](extensibility-design.md), commits `3a9b323` through
`da60606`. A modulation route reads a namespaced annotation kind with `since:<ns>:<name>`,
`until:<ns>:<name>` and `in:<ns>:<name>`, which follows the kind's spans from `at` to `until`, and
a frequency band with `band:<low>-<high>`, the weighted mean of the 64 spectrum bins over the
band. Built-in `in:<section>` keeps holding a section until another begins. Play routes read
annotations scoped to their play and reset with its run. One classifier, `parseSource`, replaces
every string test on a source, and near misses fail with their own messages. Loading warns about
routes on kinds that no annotation in their scope has and about `in:` routes on kinds without
spans, also for recorded scenes. The Remotion adapter analyzes audio when only a recorded scene's
route reads it. Docs: [modulation](modulation.md), with a strobe cue and a kick band as worked
examples.

Validation on macOS (M1 Pro, Node 26.7.0) at `da60606`: `vp run ready` (819 tests and the smoke
render), `vp run export-acceptance` for both adapters and `vp run package-smoke` with and without
`--browser` passed. At `f950165`, a probe fixture that encodes `--mod-*` values as the stage color gave
identical stills in the browser and Remotion exporters for a band route as the only audio
consumer (`visualizer: []`), in the project and in a recorded scene, and for since: and in: routes
on custom kinds. The strobe example ran as written on a copy of `examples/demo`. Two review
rounds ran; their findings were fixed, except that the live warning still covers only the routes
written in `live.yaml`, not theme or effect defaults. Linux,
Windows and live hardware were not tested with the new sources.

## Completed theme and importer packages

Phase 2 of the [extensibility design](extensibility-design.md), commits `9179cd5` through
`73b489c`. A plugin package's `/setcast` definition can list `themes` and `importers` beside
visualizers and effects, and a package of only themes and importers has no browser entry and
never reaches the bundle. A package theme is a stylesheet plus optional modulation, default
visualizers, effects and tracklist counts; it can `extends` a built-in or another package theme,
whose stylesheet then names the derived theme's class (`.theme-<parent>` becomes
`.theme-<child>`). A theme's parents are resolved when a configuration names the theme, so a scene
saved under a derived theme loads without a theme-only package. Theme stylesheets pass the plugin
stylesheet checks, and `!important` stays rejected so the project's `css:` file still wins.
Importers receive the file's path, bytes and text; Setcast validates their rows before
`setcast import` prints or writes anything, and `setcast import` reads only `plugins:` from
`setcast.yaml`. `setcast inspect --appearance` prints the resolved `visualizer`, `effects`,
`tracklist` and `panel` so they can be pasted into `setcast.yaml` unchanged. Docs:
[theme packages](theme-plugins.md) and the importer section of [plugin packages](plugins.md).
Fixtures: `scripts/fixtures/local-theme`, `local-theme-only` and `local-importer`.

Validation on macOS (M1 Pro, Node 26.7.0) at `73b489c`: `vp run ready` (801 tests and the smoke
render), `vp run package-smoke` with and without `--browser` (derived package themes in the
browser and optional Remotion exporters, a theme-only package, `still --theme all`, the player's
theme menu, a saved scene under a derived theme reloaded without the theme-only package, and a
package importer) and `vp run export-acceptance` for both adapters passed. Stills of the derived
fixture theme beside its parent were read by eye. Linux, Windows, live hardware and Remotion
Studio with package themes were not tested.

## Completed plugin packages

Phase 1 of the [extensibility design](extensibility-design.md), commits `3da1ffe` through
`8b6f088`. One package can provide any number of visualizers and effects: its `/setcast`
definition lists them under `visualizers` and `effects`, and its `/setcast/browser` export is a
map of drawings by name. The old single-plugin form fails with an error that shows the rewrite.
`plugins:` also accepts local package directories (`./plugins/leak`), resolved from the listing
config's directory and rewritten wherever a scene's YAML or package list moves, including both
moves in `setcast replay`. Inside a package, `@setcast/core`, `react`, `react-dom` and `zod`
resolve to the host's copies in Node, Vite and Remotion, so a local package needs no
`node_modules`. A plugin's `css:` stylesheet travels with its drawing, wrapped in
`@layer fallback`, and applies only while a scene draws that plugin. Docs:
[plugin packages](plugins.md), [visualizer packages](visualizer-plugins.md) and the effect
tutorial in [effect packages](effect-plugins.md), which now builds a local package.

Validation on macOS (M1 Pro, Node 26.7.0) at `8b6f088`: `vp run ready` (765 tests and the smoke
render), `vp run package-smoke` with and without `--browser` (installed plugins, the leak example
and `scripts/fixtures/local-pair` rendered without `node_modules`, including the optional
Remotion export) and `vp run export-acceptance` for both adapters passed. Earlier in the phase,
`bench/worker-frames.ts` gave identical decoded frames at one, two and four workers for the
installed effect fixture, the local pair and the leak example, and `bench/plugin-styles.ts`
passed. Linux, Windows, live hardware and Remotion Studio with a local package were not tested.

## Completed global visual effects

Starting revision: 005a2c7. `effects:` (setcast.yaml, live.yaml and saved scenes) applies
whole-frame treatments over any theme: grain, grade, crt, haze, glitch, vhs and signal. Strength
is `amount` times the `fx-<name>` target; built-in reactions are default modulation routes
between the theme's patch and the project's, including the new `in:<section>` source. Effects
draw as layers inside the stage and/or an SVG filter on a wrapper outside `.setcast`, or on
`.sc-bg` for `scope: art`. Noise comes from integer hashes drawn into canvas tiles once per
document. Darkroom applies grain at 0.4 by default. Usage, rules and cost: [effects.md](effects.md).

Validation: `vp run ready` passed 709 tests, lint/types, ban-check and smoke render. Both export
acceptance suites passed, and browser resume recovery passed. Worker-frame comparisons of all
seven effects were identical at one, two and four workers in landscape and portrait; a demo
slice with every effect was identical at concurrency 1 and 4. A resumed export (180 frames
reused, 900 captured) and cached re-exports matched fresh output, and changing `amount`
invalidated the cache. Stills of every effect over the demo and two licensed real images were
inspected. Live sessions, Linux, Windows and physical displays were not tested with effects.

## Completed branding and overlays

Starting revision: ac48ad6. `branding:` (setcast.yaml and live.yaml) adds a logo, name, event
and episode label in one of nine frame areas, with size, opacity and visibility, and rotating
messages. `announcements:` adds timed lines; the live operator announces and clears them, and
the journal replays them. Branding belongs to the scene: saved scenes copy the logo, recall and
recorded scenes restore it. Presentation is fade-only and a pure function of frame time. The
logo uses the `Img` wrapper, so both exporters and live output hold frames until it loads. Each
built-in theme sets edge insets so the defaults clear its furniture in landscape and portrait.
Plan and progress: [branding-plan.md](branding-plan.md); usage: [branding.md](branding.md).

Validation: `vp run ready` passed 506 tests, lint/types, dependency checks and smoke render.
Both export acceptance suites passed with a delayed-logo readiness check. The new Chromium
branding check passed operator edits, MIDI, announcements, scene recall, blackout pixels,
projected iframe loading, journal replay and portrait; performance, sequence, projection,
output and energy checks still pass. Installed-package smoke with browser export renders
branding in every theme and in a resumable export. Stills of all 16 themes and live screenshots
were inspected. Physical displays, cameras and projectors remain unqualified for legibility.

A 10-second 1080p demo slice took 10.3/11.4 s without and 11.4/12.4 s with branding through
Remotion, and 17.5/17.6 s against 17.2/17.6 s through the browser exporter, including setup.
The Remotion difference was not investigated; the browser difference is within run-to-run noise.

## Completed offline renderer scheduling optimization

After the branding handoff, profiles identified screenshot capture and display-paced readiness
as the largest costs in the one-worker browser export. Offline Chromium now uses
`--disable-frame-rate-limit`, preserving the existing asset/React readiness checks, JPEG quality,
ordered bounded capture queue, encoding and resume behavior. Live playback and independent
preview are unchanged; Remotion stays default.

One-worker branded CSS, GPU and looping-video exports improved by 22–33% locally. A one-minute
branded export fell from 94.53 to 63.45 seconds. All 3,600 compared decoded frames and captured
JPEG byte totals matched. The single two-worker pair improved only 4.2%; that difference needs
more repetitions. See [renderer-scheduling.md](renderer-scheduling.md) for the matrix, raw
measurements, reproduction and qualification limits.

Both exporter acceptance suites, same-page seeking, resume recovery and installed-package smoke
passed. The SwiftShader benchmark now measures readiness plus screenshot readback; its earlier
readiness-only measurements did not establish completed software rendering throughput.

## Completed bounded GPU recovery and shader authoring API

All three GPU visualizers share a configurable `recoverySeconds` policy (0–15, default 5).
A restored context rebuilds resources and draws the latest explicit frame before releasing
readiness; timeouts fail explicitly. Live capture continues and operator diagnostics stay private.
Scene replacement cancels pending recovery. Core exports the shader canvas and shared schema for
stateless visualizer authors, with a documented frame, uniform, alpha and resource contract.
See [gpu-visualizer.md](gpu-visualizer.md).

Validation: 522 tests and ready passed, both exporter acceptance suites passed, and installed
package smoke verified the public exports. Browser checks exercised repeated restoration of all
three visualizers, unchanged requested pixels, SwiftShader, fail-fast/timeout behavior, unmount
during recovery and simultaneous live loss without dropped samples. The projection check restored
an iframe context; the Remotion check forced loss during the first GPU draw, compared reference
pixels and verified timeout failure. Forced extension events do not qualify real driver resets.

## Completed configuration schema interface

`configurationSchema(kind)` and `setcast schema [kind]` generate draft-2020-12 authoring schemas
for recorded/live projects, visualizers and portable venue/test-pattern settings. Visualizer
alternatives derive from the registry; input shorthand and defaults remain distinct from normalized
runtime output. Local editor association and validation limits are documented in
[configuration-schemas.md](configuration-schemas.md). No schema service or plugin loader is added.

Validation: ready passed 531 tests. Independent Ajv checks compile every schema, validate repository
examples and reject invalid structure/visualizer controls. CLI checks cover JSON stdout outside
projects and invalid arguments. Installed-package smoke passed with the schema command.

## Completed project validation interface

`validateProject` in core/node and `setcast validate [dir] [--live] [--json]` load projects and
check direct scene references without a renderer or whole-set feature decode. Version 1 reports
include root-relative filenames, configuration key paths, warnings, resolved composition summaries
and explicit exit status. Missing live configuration is identified as defaults. Recorded scene
errors retain the referenced filename. Runtime loading remains authoritative for timeline,
asset-path and cross-field rules that JSON Schema cannot express.

Validation: ready passed 541 tests; installed-package smoke and all seven source example projects
passed. Tests cover structured failures, aliases, scene deduplication/warnings, timeline errors,
missing files, unexpected probe failures and CLI exit behavior. Browser media readiness and
physical input/output qualification remain separate checks.

## Completed decoded export qualification tooling

Endurance export workloads can decode every video frame and compare bounded stereo windows with
the source master. The verifier accounts for rounded range origins, checks each channel, reports
signed offsets and rejects silent/periodically ambiguous evidence. Existing exports can be checked
without rendering again. Media hashes, decoder versions, explicit checkpoints and verification
time make reports reproducible. See [endurance.md](endurance.md#decoded-verification).

Validation: ready passed 555 tests. The short browser/FFmpeg regression accepted correct exports
and rejected timing shifts, missing sound, truncated video and invalid checkpoints. Cancellation
during full decoding retained a cancelled report. This supplements pixel/readiness acceptance;
it does not establish correctness of every scene pixel or unsampled audio interval.

## Completed live sampling and transport resilience

Live diagnostics reset their one-second window across capture/availability/visibility changes,
and adaptive quality consumes each complete sample once. Paused startup time no longer supplies
false overload evidence. The worklet transport now permits half a second of outstanding packets,
rounded up and capped at 96 packets / 768 KiB, while keeping immediate healthy-path delivery and
absolute sample positions. This absorbs brief scene/GPU stalls without an unbounded message queue.

Validation: ready passed 567 tests. Worklet tests cover queue bounds across sample rates, exact
gaps and recovery. A real 300 ms browser-thread stall dropped 6144 samples with the old eight-packet
fixture and zero with the new worklet. Output recovery/adaptive quality and installed-package smoke
passed. A short stacked SwiftShader scene/recovery/restart workload that previously skipped audio
analysis now passed without drops. Longer stalls and physical hardware remain separate limits.

## Completed portable MIDI setup

Core owns MIDI channel decoding, finite actions, strict mapping/profile schemas and a bounded
continuous-control buffer. live.yaml can supply project mappings; versioned JSON import/export
transfers them between machines. Configured sessions keep edits local and do not overwrite the
user's unrelated browser profile. Unconfigured sessions migrate valid legacy mappings and persist
by origin. Scene recall preserves setup; saved scenes omit it. Replacing mappings discards queued
values and old button edges. See [midi-controls.md](midi-controls.md).

Validation: ready passed 548 tests. Chromium checks passed configured startup, transfer through
keyboard file selection, validation failures, learning/reset, popup ownership, scene isolation,
journaled actions and browser migration. Existing performance, branding, camera and projection
checks passed. Operator images were inspected; installed-package smoke verified the public API and
schema command. Physical MIDI controllers and device permission behavior remain unqualified.

## Completed exact-output spectrum optimization

Profiles identified FFT copying and smoothing as routine live CPU costs. Indexed loops and
two call-owned smoothing arrays preserve arithmetic order and independent results. Against
ff76fe1, a local 4000-transform median fell from 1075.74 to 217.82 ms in Node and from 1014.05
to 218.50 ms in Chromium. This is a kernel improvement, not an export-throughput claim.
The reusable comparison command, raw timings and limits are in
[spectrum-optimization.md](spectrum-optimization.md).

Validation: exact equality for 256 windows in both runtimes, ready with 571 tests, both exporter
acceptance suites and all GPU visualizer/live checks passed. A real-master frame at 15:30 has
the same decoded-pixel MD5 as the pre-optimization image. Sustained software-rendering failures
remain unqualified; profiling identifies context creation/disposal as additional costs without
yet establishing a complete correction. See [software-qualification-plan.md](software-qualification-plan.md).


## Completed renderer capability reporting and setup diagnostics

Each adapter exports a lightweight, versioned capability descriptor and `diagnose(options)`.
`setcast capabilities` describes supported settings without starting a runtime; `setcast doctor`
executes small local browser/codec probes and reports feature-specific readiness. Hosts can
consume the same JSON/types, require only the features they use and distinguish unsupported,
unchecked and unavailable capabilities. Remotion stays the default, and diagnostics do not
install anything. See [renderer-diagnostics.md](renderer-diagnostics.md).

Local probes passed both pinned browsers, PNG/JPEG pixels, H.264/AAC containers and WebGL 2 on
ANGLE Metal / Apple M1 Pro. Remotion WebP and VideoToolbox passed. The initial probe found system
FFmpeg lacked libwebp; the native WebP work below removes that dependency. This is
setup evidence, not a replacement for the existing sustained/physical qualification work.

Validation: ready passed 584 tests. Both exporter acceptance suites and installed-package smoke
passed, including packed diagnostics for both adapters. Failure tests cover missing tools without
downloads, optional feature failures, cancellation, timeouts and browser cleanup.

## Completed renderer-aware project validation

Recorded CLI validation checks output settings against the configured renderer or an explicit
`--renderer` override without loading rendering libraries. Unsupported settings retain their
`output.*` paths, optional hardware fallback is a warning, and reports record renderer selection
and whether capabilities were checked. Live scene validation remains independent of offline
export settings. Hosts can use the pure `rendererCompatibility` function and supply capability
resolvers to `validateProject`. See [configuration-schemas.md](configuration-schemas.md).

Validation: ready passed 591 tests and installed-package smoke passed both selections. Tests
cover override isolation, scene warnings, unsupported options, fallback and runtime import bans.

## Completed native lossless WebP capture

Browser still export captures WebP directly from pinned Chromium and verifies lossless VP8L
encoding before replacing the output. PNG, JPEG and WebP need no system FFmpeg. Setup diagnostics
use the same capture path and report WebP readiness independently of video tools. The regression
check compares decoded WebP and PNG pixels across all 16 themes and three GPU visualizers in
landscape and portrait, with FFmpeg absent during capture. See [browser-renderer.md](browser-renderer.md).

Validation: ready passed 594 tests, both exporter acceptance suites passed, and the WebP regression
check passed with exact decoded pixels. Installed-package smoke passed, including WebP capture.

## Renderer replacement: comparison tooling, 2026-10-29

`vp run render-compare` now compares installed adapters through their actual export APIs with
aligned timing boundaries, alternating run order, project output settings and fresh sessions.
It retains input identity, package pins, system-load observations, completed runs and decoded
video verification. Cancellation preserves a report; existing output directories are rejected.
See [render-comparison.md](render-comparison.md) for commands, verification and limits.

Phase 0 remains in progress. Short harness checks do not establish a speed advantage. Current
upstream comparisons, actual runtime-path instrumentation, whole-process resource measurements,
quality matching and broader workloads remain required. Other projects may generate background
load; suspicious pairs must be repeated in a quiet interval without hiding the original results.
