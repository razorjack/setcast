# Renderer comparison and qualification

Use this protocol to assess a renderer change. For routine regression checks see
[development](development.md). For what has passed on each system see the
[roadmap](rendering-and-live-roadmap.md) and [evidence index](renderer-replacement-log.md).

## What must remain true

A user must be able to render the same project with its CSS, font selection, plugin drawings,
motion, credits and media intact. Exercise backward and shuffled seeks, fresh pages, different
worker counts, portrait and landscape, looping video, source changes and the last partial frame.
Check absolute timing, historical audio and delayed-asset readiness. Re-run both
[exporter suites](../scripts/export-acceptance/README.md) and the [focused video checks](linux-renderer-qualification.md#required-follow-up-for-the-promoted-quicksilver-repair).

Keep the continuous master soundtrack, atomic destination replacement, cancellation, failure
cleanup, resource bounds, input-change detection and checkpoint integrity. Verify the default
installation without Remotion and repeat with the optional adapter. Include plugin packages.
Measure recovery after successful and interrupted exports separately from first-export speed.
Never lower visual complexity or resolution silently to meet a timing goal.

## Phase 0: establish a fair benchmark

Compare three identified implementations: the current browser adapter, the installed Setcast
Remotion integration, and a current upstream Remotion configuration with compatible browser and
packages. Keep upstream experiments isolated from production dependencies. Record actual capture
transport, graphics backend, encoder, concurrency and overlap decisions. Do not force private
memory heuristics or ignore failure behavior to manufacture a faster reference.

The [portable corpus v1](research/replacement-corpus-v1.md) fixes project definitions and ranges
for these categories before their comparative results. Generate it with
`node packages/renderer-browser/bench/replacement-corpus.ts --out NEW_DIRECTORY`.

Use CSS-heavy typography/filter scenes, field/tunnel/constellation, looping video, changing art,
branding, DJ overlaps and portrait layouts. Include 1080p30, representative 60 fps and 4K stress
cases, short clips, chunk-boundary cases and a long real master. Extend correctness checks to every
current theme. Use legally usable fixtures for portable automation; do not commit local masters.

Separate cold preparation, warm exports, repeated jobs and edited-project exports. Run at least
three alternating paired repetitions for short performance cases; repeat long cases before a
general claim. Record revisions, input hashes, exact commands, runtime versions, failures and
background load. Report medians and spread, not only the best sample.

Measure end-to-end wall time, stage distributions, time to first frame, process-tree memory,
temporary disk use, encoded size and cleanup. Process-tree RSS can double-count shared pages;
label it accordingly and use platform memory/GPU tools where available. Preserve existing metrics
but do not present Node-only RSS as total render memory.

Use exact pre-encode pixel comparisons for transformations intended to preserve pixels in a
matching runtime. Keep exact hash failures visible. The paint-history investigation additionally
reports a predefined sparse source-rounding budget: at most one 8-bit channel level on at most
`ceil(width * height * 0.00001)` pixels per frame. Larger differences fail; this budget does not
weaken exact checkpoint, timeline, audio or readiness checks. For changed capture/encoding, compare against lossless references, inspect
text, dark gradients, glows and edges, and report encoded quality and size. Equal CRF values
across encoders, or one global SSIM value, do not establish matched quality. Keep timestamp,
decoded-frame, chunk-boundary and stereo-alignment verification separate from image quality.

The qualification tools now separate lossless reference capture from timed export. Run
`node packages/renderer-browser/bench/quality-reference.ts PROJECT --at 90 --seconds 10 --out NEW_DIRECTORY`
to capture PNG frames into lossless FFV1, with complete source/decoded RGB hash equality. The
manifest records the resolved project digest and unions of credit, branding and tracklist bounds
across all captured frames. Reference capture is never included in export timing.

`node scripts/render-quality.ts --reference reference.json --video output.mp4 --comparison report.json --out NEW_DIRECTORY`
checks absolute frame ranges and exact project/asset/output identity against comparison report
version 4, dimensions, frame
count and FPS. It records per-frame RGB PSNR/SSIM for the full frame and each text region, plus a
pinned VMAF NEG model and low-percentile scores. Raw metric logs remain beside the report. Missing
color metadata remains visible; matrix/range interpretation follows FFmpeg, without display transfer
conversion. These measurements do not replace visual review, timing/audio acceptance or receiving-app
checks. An identical reference can score below 100 in VMAF. See
[FFmpeg's metric filters](https://ffmpeg.org/ffmpeg-filters.html#libvmaf) and
[Netflix's model notes](https://github.com/Netflix/vmaf/blob/master/resource/doc/models_v0.md).

The comparison runner accepts separate `--browser-concurrency` / `--remotion-concurrency`
(including `auto`), `--browser-crf` / `--remotion-crf`, and JPEG-quality overrides. Every run records
its effective settings. Use `--idle-busy .15` for final timing; the pre-run check waits at most a
minute, then retains a failed report for a later retry. Keep observing external CPU during export.
These options enable quality matching; their existence does not establish it.

## Interpreting a result

Use [render-compare](render-comparison.md) for the installed adapters. The
[Linux runbook](linux-renderer-qualification.md#6-current-upstream-fidelity-and-throughput-on-linux)
also covers an isolated upstream comparison, encoder failure injection, independent shared-memory
observations and matching timed outputs to references. Keep the 15% idle check, all busy attempts
and the tuned worker settings. Recheck quality if the worker count or backend changes.

The [quality calibration](research/quality-calibration-2026-11-01/README.md) includes missing
credits and shifted inputs as negative controls. Check the [full corpus](research/corpus-quality-2026-11-01/README.md)
before drawing conclusions from a sample. Report failures per workload, including inconclusive
audio alignment and unavailable resource metrics. An empty temporary directory cannot establish
that native resources were released.

The target is at least 30% less median wall time than tuned current Remotion at matched quality
across the predefined core suite. Include loading through cleanup, without unrelated validation
jobs. Retain the workload breakdown and all regressions. Use [decoded verification](endurance.md#decoded-verification)
for long masters and test [compositing](compositing-output.md) in each receiving application.
A physical live setup requires its own [hardware checks](development.md#hardware-checklist).
