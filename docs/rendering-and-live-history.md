# Delivery history

This record connects shipped behavior to its documentation and tests. The
[roadmap](rendering-and-live-roadmap.md) tracks remaining work. Dates identify the
relevant implementation or report, without implying a published release.

## October 2026 · Shared scene and playback

- The [finite mix model](dj-mix-model.md) separated editorial listings from audible
  contributions, including returns, simultaneous credits and scoped annotations.
  The [evidence record](dj-mix-evidence.md) explains the choices.
- Recorded playback, independent preview and the browser exporter adopted the shared
  frame and PCM contracts. [Scheduling](renderer-scheduling.md) and
  [spectrum](spectrum-optimization.md) measurements cover specific optimizations.
- Live input gained a separate operator, performance ramps, scene recall and sequencing,
  assisted beat estimates, MIDI profiles, projector geometry and camera patterns.
  A journal can reconstruct a recorded project from a separate master.
  [Sustained tests](qualification-2026-10-23.md) include failed software rendering runs.
- [Branding](branding.md), announcements, [GPU visualizers](gpu-visualizer.md) and
  [effects](effects.md) work across modes. Configuration schemas, renderer capabilities,
  machine diagnostics and validation provide separate checks.

## October and November · Default exporter

The [renderer evidence index](renderer-replacement-log.md) covers the comparison harness,
worker scheduling, video preparation, caching, audible preview, ProRes and rejected capture
experiments. On 3 November, [browser became the default](research/browser-first-promotion-2026-11-03/README.md).
The optional adapter still supplies Remotion Studio. Follow-up repetitions on
[Linux](research/quicksilver-linux-2026-11-05/README.md) found a Quicksilver regression.

## November and December · Extensions

The [first installed visualizer checks](visualizer-plugins-plan.md) preceded the current
multi-plugin contract. The following ranges identify the implementation of each addition.

| Commits | Addition |
| --- | --- |
| `3da1ffe` through `8b6f088` | [Packages](plugins.md) with multiple visualizers or effects, local paths, host peers and stylesheets |
| `9179cd5` through `73b489c` | [Derived themes](theme-plugins.md) and [tracklist importers](plugins.md#importers) |
| `3a9b323` through `da60606` | [Modulation](modulation.md) from frequency bands and custom annotations |
| `30342e5` through `2fd4cc4` | [Eight live controls](live-performance.md#live-controls) with MIDI and replay |
| `26974f1` through `eed91ae` | Configuration variants and [library rendering](library.md) |
| `f1eb79c` through `5ff3fc6` | [Overlays](visualizer-plugins.md#overlays) with measured backgrounds |
| `211a782` through `21d06cf` | [Live cues](live-performance.md#cues) from the panel or MIDI |
| `b638dfa` through `527d509` | [External events](live-events.md) from local processes |

## December · Themes and Windows

The [theme catalog](themes.md) includes Mycelium and Spill, two still-image treatments,
and revised credits and tracklists (`654409b`). The [Windows development shell](windows.md)
pins the toolchain. [Local Windows checks](research/windows-2026-12-15/README.md) cover
fresh installation, both exporters and short NVENC runs, including the failed compact
Quicksilver cases. Follow-up `3060c5b` addresses short temporary paths in installed checks.
