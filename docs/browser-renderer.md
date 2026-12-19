# Browser exporter

Use `render` for a video, `still` for an image and `clip` for a short cut around a drop.
The browser exporter runs pinned Chromium through Playwright and sends frames to system
FFmpeg. Install Chromium once, check your setup and try a short section before rendering
the full mix. From a checkout, use `vp exec setcast` in place of `setcast`.

```sh
setcast browser-install
setcast doctor
setcast still my-set --at 0:30 --out frame.png
setcast render my-set --range 0:30-0:40 --out test.mp4
```

An explicit `--out` resolves from the working directory. `output.file` resolves from the
project. Give test renders a separate destination. See [renderer selection](browser-first-migration.md)
for Remotion and Studio, or [preview](independent-preview.md) to compare frames before export.

| Goal | Setting |
| --- | --- |
| Standard video | H.264 and AAC, 1920×1080 at 30 fps by default |
| Faster software encoding | `output.profile: fast` |
| Edit with alpha | [ProRes 4444 MOV or transparent PNG](compositing-output.md) |
| Recover after interruption | [`render --resume`](#resume-an-interrupted-export) from the first attempt |
| Reuse completed work | [`render --cache DIRECTORY`](#persistent-reuse-after-successful-exports) instead of `--resume` |

**Quicksilver with video** can produce different pixels on repeated Linux and Windows
exports. Use still art with this theme if exact repeatability matters. See
[platform results](rendering-and-live-roadmap.md#r2-platform-coverage).

## Supported settings and limits

The exporter writes PNG, JPEG and WebP stills, and H.264 video with AAC audio in MP4, MOV or
MKV. Video requires FFmpeg with AAC and the selected H.264 encoder; software encoding uses
`libx264`. PNG, JPEG and lossless WebP need no system
FFmpeg. Audio analysis accepts mono or stereo recordings supported by the pinned Chromium
and Mediabunny decoder. Re-export an unsupported input as PCM WAV.

`output.gl` currently accepts `auto`, `default` and `angle`. Other graphics backends fail
with an explicit alternative before capture.
On Linux, `auto` uses Chromium's default graphics selection (SwiftShader in the pinned
runtime). NVIDIA ANGLE produced theme pixel differences and screenshot timeouts during Linux
qualification. Explicit `angle` remains available but is unqualified on that driver. Graphics
selection is independent of NVENC encoding; inspect `doctor` and export runtime reports for
the actual backend. See [Linux evidence](research/linux-qualification-2026-11-01/README.md).
Linux offline capture also disables font hinting to match the existing Remotion output.
Without the shared setting, glyph-edge differences dominate text fidelity measurements.

### Quality and encoding

Standard uses JPEG quality 95 and x264 `medium`. The `fast` profile uses 92 and `veryfast`.
Both default to CRF 18 and preserve the configured size and frame rate. Explicit
`jpegQuality`, `x264Preset` and `crf` override the defaults. Compare moving detail and dark
gradients on a short slice. Keep `parallelEncoding: true` for browser export.

Hardware encoding changes compression independently of Chromium's graphics backend.
Use VideoToolbox on macOS or NVENC on Linux and Windows with a compatible NVIDIA device.
For a bitrate target, omit `crf`. For hardware encoding also omit `x264Preset`.

```yaml
output:
  hardwareAcceleration: if-possible
  videoBitrate: 12M
```

`12M` and `12000k` denote the same bitrate. This is a starting point for 1080p30.
A given bitrate does not guarantee a match to a particular CRF.

Software encoding remains the default. A bounded one-frame encode checks the requested dimensions,
FPS and bitrate before capture. VideoToolbox cannot silently use its software implementation.

`required` fails if the probe cannot encode. `if-possible` falls back to libx264 at the requested
bitrate; the CLI prints the reason. Library callers can inspect `onRuntime` encoding-selection
events. A failure after capture begins fails the job atomically; it does not mix hardware and
software chunks. Resume identity uses the resolved hardware setting. Run `setcast doctor
--renderer browser --require hardwareEncoding` to check the current machine.

VideoToolbox has passed the export acceptance suite on Apple M1 Pro. Linux NVENC passes required-hardware
acceptance, color, resume and a fully decoded 120-second synthetic export on Fedora x64 with an
RTX 3070 Ti. See the [Linux evidence](research/linux-qualification-2026-11-01/README.md) for runtime
identities and limits. [Windows 11 x64](research/windows-2026-12-15/README.md) passes short
NVENC acceptance and resume on an RTX 3070 Ti. Full-master Linux and Windows resource checks
and matched-quality hardware comparisons remain open. Hardware bitrate equality does not
establish equal visual quality.

### Workers and chunks

CLI renders and clips split the range into 60-second chunks by default. Set
`output.chunkSeconds` to a whole number from 0 to 60. Zero disables chunking.
Smaller chunks bound work per batch but add startup overhead and can change compression
near joins. The master audio runs continuously across the entire range.

`--concurrency` accepts 1 through 8. The default selects 1, 2 or 4 workers from CPU and
memory limits, with one worker below 300 frames. Explicit values override automatic selection.
The memory calculation is a selection estimate, not an enforced limit on native/GPU allocations.
Selection happens before cache/resume identity and reports its reason. The CLI reports actual capture workers
when preparation completes, including zero when all chunks are reused. Each worker retains bounded
PCM windows and decoder state. Capture overlaps encoder writes through a bounded queue: at most
one pending capture per worker plus the image being written. Frames reach FFmpeg in order with
backpressure. Measure your project before raising concurrency; independence is not a speed guarantee.

Ctrl+C or SIGTERM cancels a CLI export. Programmatic `render` and `still` accept an
`AbortSignal`. Preparation may need to finish before cancellation is observed. Video output
is assembled in a temporary directory beside the destination and renamed only after success.
Failure and cancellation preserve an existing output file and remove temporary files.
With `--resume`, completed checkpoints are retained separately as described below.

## Resume an interrupted export

Install both `ffmpeg` and `ffprobe` on PATH, then add `--resume` from the first attempt:

```sh
setcast render path/to/project --renderer browser --resume --out set.mp4
```

After Ctrl+C, SIGTERM or a render failure, rerun the same command. Setcast stores completed
silent-video chunks in `set.mp4.setcast-resume` beside the output. The progress line reports
reused frames. It captures only missing or invalid chunks. Each attempt encodes the continuous
master audio alongside video work and assembles the final output again. A failure during final assembly can therefore
resume without capturing any frames. The existing output survives until successful replacement.
Checkpoints are removed after the final video is published.

Checkpoint frequency follows `output.chunkSeconds` in setcast.yaml, which defaults to 60.
For less work lost between checkpoints, choose a shorter chunk:

```yaml
output:
  chunkSeconds: 20
```

Only completed chunks are reusable. `chunkSeconds: 0` makes the entire range one chunk, so an
interruption during frame capture cannot reuse partial work. Resume is available on `render`,
including `--range` and `--bundle`; it is not a `clip` or `still` flag. Remotion explicitly
rejects the resume option. Programmatic browser `render()` accepts `resume: true`.

Reuse requires an identical resolved project, frame ranges, encoding settings, concurrency and
graphics backend. Setcast hashes audio, global/per-play/replay backgrounds, the capture bundle
and adapter code, and records runtime identity including Chromium, Playwright, FFmpeg, Node,
OS and host. Embedded fonts and artwork are covered by the resolved CSS. Changed identity
starts a fresh set of checkpoints; it never mixes chunks from two configurations. Missing or
checksum-mismatched chunks are rendered again. Each newly encoded chunk is checked for codec,
dimensions, frame rate and frame count before being flushed and atomically added to the manifest.

Keep source files unchanged during a job. Changes detected during capture or assembly stop the
export. Resumable jobs require self-contained CSS: use relative local `url()` references so
Setcast embeds them, and remove `@import`. Network requests and untracked resources are rejected.
Render without `--resume` if the scene needs them. Checkpoints are local recovery files, not
portable render artifacts; keep the machine's fonts and graphics environment unchanged.

Allow disk space for the checkpoints, working chunk copies and final output. Hashing large
source files and validating checkpoints adds startup work. Without `--resume`, the existing
temporary-file workflow is unchanged.

Concurrent resumable jobs cannot share one checkpoint directory. `lock.json` contains the
writer's PID, host and start time. Graceful cancellation removes the lock. A process crash or
forced kill can leave it behind: confirm that the recorded process is no longer running before
removing only `lock.json` and retrying. Setcast never steals a lock based on its age. A missing
or malformed manifest produces an error; remove that checkpoint directory to start fresh.
Temporary files left by a forced kill can be removed after the process has stopped. Do not
edit a checkpoint directory while a render is running.

The recovery regression is:

```sh
node packages/renderer-browser/bench/resume.ts
```

It verifies frame-identical resumed output, interruption before and during assembly, missing and
corrupt chunks, changed audio/artwork/configuration/encoding, source edits during a job and
untracked resource rejection. CI runs this check and both exporter acceptance suites.

## Persistent reuse after successful exports

`render --cache <directory>` retains validated video chunks after success and interruption, plus
whole-set overview/travel summaries when the CLI project needs them. An identical export can
reuse those chunks without capturing frames and reuse preparation without decoding whole-set audio. Cache use is opt-in, supports
only the browser renderer, and is separate from output-specific `--resume` checkpoints. The two
options cannot be combined.

```sh
setcast render examples/demo --renderer browser --cache examples/demo/out/render-cache
setcast render examples/demo --renderer browser --cache examples/demo/out/render-cache
setcast cache inspect examples/demo/out/render-cache --json
setcast cache clear examples/demo/out/render-cache
```

Use a new dedicated directory or an existing recognized Setcast render cache. Exported files must
be outside it. Existing unmarked directories and symbolic directory links are rejected. The CLI
resolves `--cache` relative to its working directory. `--cache-size 2048` sets the combined payload-byte limit
in MiB; 2048 MiB is the default. Lowering the limit evicts old entries when the next export opens
the cache. Payloads larger than the entire limit are computed but not retained. The index also has
a 4096-entry limit. Eviction uses last-use timestamps; equal timestamps use a deterministic key order.
A cache smaller than a job may therefore retain only some of its chunks.

The limit covers managed video and analysis payloads, including a pending copy after space is reserved.
It excludes index/lock metadata, unrelated files, the export's working copies and final output.
`inspect` reports indexed bytes and keys, not a recursive disk-usage or integrity audit. `clear`
resets the index and removes managed video/analysis/temporary files while preserving unrelated files and
unexpected directories. It also recovers a corrupt index. Only one export or management operation
can hold the cache lock at a time. A killed process can leave `lock.json`; inspect its process/host
before removing that file. Do not clear another active export's cache.

Preparation has its own identity: source content and extension, required summary kinds, core and
producer code, decoder versions, Node, OS and host. Appearance changes can reuse summaries when
they require the same kinds. Source metadata and aliases are checked again after preparation.
Stored summaries are checksummed and shape-validated before use, with a 64 MiB read/store limit.
Invalid summaries are recomputed. PCM and per-frame FFT features are not persisted. Low-level
callers can use `prepareProject(project, { projectDir, cache })` from the browser export entry;
`render()` continues to consume the supplied resolved project without silently changing analysis.

The cache index now uses version 2 with explicit video/analysis kinds. Existing version-1 entries
migrate as video under the writer lock. Older binaries reject version 2; use the current
`setcast cache clear` before returning to an older binary. The inspection report remains version 1
and adds `kind` to each entry. Metadata and temporary preparation files are outside the payload limit.

Video identity includes source-file contents, ranges, encoding, worker count, graphics choice,
browser/bundle/adapter/FFmpeg versions, Node, OS and host. Project changes invalidate reuse except
for announcement text outside a chunk's captured frame range. For an eligible project, editing only announcement text
recaptures intersecting chunks. Timing, duration, ordering, additions and removals affect
the entire project. This optimization requires every scene to use only
[audited drawings](../packages/renderer-browser/src/export/cache-dependencies.ts).
Mycelium, Spill and bundled plugin code disable it. Identical repeat jobs can still reuse
chunks.

Changing only the destination path also reuses chunks. Cached exports require the same
self-contained local inputs and resource restrictions as resumable exports. Resume checkpoints
still use the complete project identity, including every announcement text. Cross-host sharing
and other selective project edits are not qualified.

Each stored chunk passes stream/frame-count validation before publication. Reuse copies the
chunk into the export's temporary directory and checks its byte count and SHA-256. Missing or
corrupt chunks are rendered again. Input changes during export still prevent publication, and
cancellation preserves the previous destination. Cache write failures fail the export rather than
silently claiming that work was retained; rerun without `--cache` or choose another directory.

Cache hits still compute input/runtime identity and encode one continuous master soundtrack.
They do not skip browser startup or reuse audio. A fully cached job opens zero capture pages;
progress reports reused frames. Successful repeat reuse and decoded equivalence are checked by
`node packages/renderer-browser/bench/cache.ts --out NEW_DIRECTORY`. Announcement edits, fractional
chunk boundaries, global invalidation and exact fresh-versus-incremental video/audio are checked by
`node packages/renderer-browser/bench/incremental.ts --out NEW_DIRECTORY`.

H.264 exports declare the [sRGB screenshot color contract](renderer-color.md), including separate
YCbCr matrix, range, RGB primaries and transfer properties. Qualification and receiving-app limits
are recorded with the retained color probe.

## Frame delivery and profiling

The driver requests an absolute frame, prepares the PCM window and decodes the background
video at the requested time. It checks the acknowledged frame after React, assets, fonts
and paint have settled. The offline process removes display refresh pacing. The user's
browser keeps its usual scheduling during play and preview. See [implementation notes](implementation.md#frame-delivery)
and the [exporter tests](../scripts/export-acceptance/README.md).

```sh
node packages/renderer-browser/bench/export.ts examples/demo --seconds 10 --at 30 --concurrency 2 --out examples/demo/out/browser-profile
```

Read `profile.mp4` alongside `report.json`. The optional `onMetrics` callback separates
audio preparation, frame resolution, commit, readiness, capture, encoder backpressure,
flush, soundtrack encoding and muxing. Older mux measurements include audio encoding.
Workers overlap, so their summed durations exceed wall time. Encoder writes measure time
waiting on the pipe. Node RSS excludes Chromium and FFmpeg. Use the
[benchmark protocol](renderer-replacement-plan.md) for comparisons.
