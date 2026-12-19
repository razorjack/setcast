# Renderer decisions and evidence

Use this index to find the original experiments, including failed attempts. Dates and
version numbers in reports refer to the tested checkout. The [browser exporter guide](browser-renderer.md)
describes current behavior. The [roadmap](rendering-and-live-roadmap.md) owns open work.

## What changed

| Decision | Evidence |
| --- | --- |
| Keep the shared DOM and CSS scene. Capture screenshots after explicit readiness. | [Paint differences between workers](research/paint-history-2026-10-31/README.md), [art at scene boundaries](research/art-readiness-2026-11-01/README.md) |
| Use BMP V4 blob URLs for decoded video frames. Keep the image element and revoke replaced URLs. | [Pixel and source-switch checks](research/bitmap-video-2026-11-01/README.md), [one worker](research/bitmap-video-timing-2026-11-01/README.md), [automatic workers](research/bitmap-auto-timing-2026-11-01/README.md), [full master](research/bitmap-endurance-2026-11-01/README.md) |
| Overlap ordered encoder writes and capture. Remove display refresh pacing for offline export. | [Pipeline measurements](benchmarks/browser-pipeline-2026-10-22.csv), [scheduling](renderer-scheduling.md), [worker timing](research/worker-scaling-2026-11-01/README.md) |
| Separate interruption recovery from reuse after a successful export. Share the persistent cache budget with whole-set summaries. | [Chunk cache](research/persistent-cache-2026-10-29/README.md), [incremental results](research/incremental-cache-2026-10-31.json), [preparation](research/preparation-cache-2026-11-01/README.md) |
| Use the export driver for preview. Keep reference capture and queued exports in pinned Chromium. | [Preview jobs](research/preview-exports-2026-10-29/README.md), [reference comparison](research/preview-reference-2026-11-01/README.md) |
| Declare JPEG color explicitly for H.264. Capture straight-alpha PNG for transparent ProRes. | [Color probes](research/color-contract-2026-10-29/README.md), [PNG reference](research/png-reference-2026-11-01/README.md), [ProRes and alpha](research/prores-alpha-2026-11-01/README.md) |
| Make browser the pre-release default and retain the optional Remotion adapter. | [Fresh install](research/browser-first-final-2026-11-01/README.md), [promotion](research/browser-first-promotion-2026-11-03/README.md), [compatibility settings](browser-first-migration.md) |

## Approaches that did not qualify

- The [direct canvas](research/video-canvas-2026-10-29/README.md) changed pixels and slowed
  export. The [decoder readback follow-up](research/readback-followup-2026-11-03/README.md)
  did not justify replacing the bitmap path.
- [Early capture research](capture-feasibility.md) motivated a [native DOM trial](research/native-browser-capture-2026-11-01/README.md).
  Its theme differences ruled it out. [Electron bitmaps](research/electron-bitmap-2026-11-01/README.md)
  and [direct CDP capture](research/direct-capture-2026-11-01/README.md) also fell short.
- The [first worker comparison](research/worker-scaling-2026-10-29/README.md) predates the
  [paint correction](research/worker-scaling-2026-10-31/README.md). [Contiguous chunk scheduling](research/chunk-scheduling-2026-11-01/README.md)
  did not justify changing worker assignment.
- The [Remotion performance study](render-performance.md) records the 4.0.534 encoder failure.
  The [4.0.539 comparison](research/remotion-539-2026-10-29/README.md) needs the separate
  [Linux shared-memory check](research/linux-qualification-2026-11-01/upstream-cleanup.md).
  Production remains on 4.0.513.

## How to read the results

Use the [benchmark protocol](renderer-replacement-plan.md), [calibration](research/quality-calibration-2026-11-01/README.md)
and [corpus results](research/corpus-quality-2026-11-01/README.md) together. The
[macOS comparison](research/current-upstream-2026-11-01/README.md) and
[Linux timings](research/linux-qualification-2026-11-01/performance-table.md) miss the
first-export objective. [Process sampling](research/process-monitor-2026-10-29/README.md)
and [endurance monitoring](research/endurance-monitor-2026-11-01/README.md) describe what
the resource numbers include.

Quicksilver needs a test beyond the general exporter suites. The
[original macOS failure](research/macos-followup-2026-11-03/README.md) led to the
[parent-layer repair](research/quicksilver-repair-2026-11-03/README.md). Repeated exports still
fail on [Fedora](research/quicksilver-linux-2026-11-05/README.md) and
[Windows](research/windows-2026-12-15/README.md). The [isolated wrapper experiment](research/quicksilver-clipping-2026-11-05/README.md)
changes portrait appearance and custom CSS matching. Keep all three platform reproducers.
