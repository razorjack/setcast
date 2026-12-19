# Setcast roadmap

Browser is the default exporter and Remotion remains available for compatibility.
The [pre-release switch on 3 November](research/browser-first-promotion-2026-11-03/README.md)
left two questions open. Can we cut first-export time at the same quality? Can we reproduce
the same output on every platform we intend to support? Current measurements fall short on
both counts. Live reliability has its own tests.

This is the active backlog, reviewed against `3060c5b` on 19 December 2026. See
[delivery history](rendering-and-live-history.md) for what shipped and
[renderer evidence](renderer-replacement-log.md) for the experiments behind these decisions.
Priorities below carry no delivery dates.

## Current work

| Area | Next decision |
| --- | --- |
| [R1 · First export](#r1-first-export) | Which measured cost justifies another optimization? |
| [R2 · Platform coverage](#r2-platform-coverage) | Can Quicksilver preserve its appearance and repeat video frames across workers? |
| [R3 · Live sample loss](#r3-live-sample-loss) | What delays audio delivery during software-rendered scene changes? |
| [R4 · Physical setups](#r4-physical-setups) | Which equipment and receiving applications can we recommend on measured evidence? |

### R1. First export

The [macOS](research/current-upstream-2026-11-01/README.md) and
[eleven-case Linux](research/linux-qualification-2026-11-01/performance-table.md)
comparisons missed the target. Bitmap video preparation improved on Setcast's own PNG
path. Cache hits help repeat exports. Neither measures the first export against Remotion.

Profile standard and GPU scenes before changing capture or scheduling. Test one measured
cost against the [frozen corpus and quality rules](renderer-replacement-plan.md).
Keep production dependencies separate from the tuned upstream comparison.

**Acceptance** requires at least 30% lower median wall time than tuned current Remotion
at matched quality on the predefined suite. Run alternating pairs on quiet hosts, apart
from validation. Record results by workload, including spread,
regressions, observed runtime paths, resources and cleanup. Changing this objective
requires an explicit roadmap decision.

### R2. Platform coverage

| Tested setup | Evidence and remaining work |
| --- | --- |
| [macOS](research/quicksilver-repair-2026-11-03/README.md) | The parent-layer repair passed compact and HD repetitions. Keep that reproducer when testing a new clip structure. |
| [Fedora x64](research/linux-qualification-2026-11-01/README.md) | Fresh installations and short NVENC checks passed. [Quicksilver video](research/quicksilver-linux-2026-11-05/README.md) failed compact runs in both orientations and one HD portrait repetition. Explicit NVIDIA ANGLE failed precision and capture checks. |
| [Windows 11 x64](research/windows-2026-12-15/README.md) | Both installation modes, general acceptance, preview and short NVENC/resume passed. All six compact Quicksilver video groups failed. HD and source switches still need checks. |

First review the [clipping-container candidate](research/quicksilver-clipping-2026-11-05/README.md).
It passed browser repetitions on Fedora SwiftShader but removes a portrait color rim and
changes direct-child CSS matching. Keep it isolated until appearance and CSS compatibility
are resolved. Repeat the [shared repair suite](linux-renderer-qualification.md#required-follow-up-for-the-promoted-quicksilver-repair)
on all three systems. The focused Remotion checks also failed on both baseline and candidate.
Passing general acceptance or a later source diagnostic cannot clear a decoded video failure.

**Acceptance** requires fresh installs with and without Remotion, installed plugins,
theme and CSS checks, audio/video timing, readiness, cancellation, recovery, cache, resume
and sustained export for each claimed OS and backend. Record revision, graphics and encoder
paths, process-tree resources and cleanup. Linux and Windows still need full real-master
resource runs. CI configuration alone supplies no results. Keep Remotion pinned to 4.0.513
pending separate qualification, including [shared-memory cleanup](research/linux-qualification-2026-11-01/upstream-cleanup.md).

### R3. Live sample loss

On Fedora SwiftShader the separate-operator software preset dropped analysis samples near
scene changes, even in isolation. A diagnostic observed an approximately 875 ms packet gap
against a 512 ms queue budget. The browser cause is unresolved. The one-hour recovery
preset passed with a different workload. See the [failure report](research/linux-qualification-2026-11-01/live-qualification.md).

Profile the Constellation-to-Field transition. Separate drawing, context creation and disposal,
operator placement and concurrent load. Use [the investigation procedure](software-qualification-plan.md)
before considering bounded resource reuse or a worker.

**Acceptance** requires a demonstrated fix and the unchanged 90-minute software preset
with zero dropped analysis samples, bounded resources and valid journals. Repeat scene,
recovery and restart checks. Keep queue limits and failure assertions intact.

### R4. Physical setups

Run the [one-to-two-hour hardware checklist](development.md#hardware-checklist) with the intended
mixer, interface, MIDI controller, displays and OBS. Define acceptable latency first. Measure
offset, drift, drops and recovery through scene changes, reconnects and restarts. Check
[camera exposure and banding](camera-setup.md) and [projector geometry](projector-setup.md).

**Acceptance** requires a report for each claimed workflow with equipment, versions, settings,
duration, measurements and recovery behavior. Qualify long [ProRes exports](compositing-output.md)
and color and alpha in the intended editor or OBS separately. Synthetic capture and a local
decoder cannot establish these results.

## Product candidates

These need a scope decision before implementation. They do not displace R1–R4.

### P1. Portable scene collections

Start with one versioned manifest and one transfer workflow for named scenes, previews,
energy tags, art, fonts and plugin dependencies. A collection must round-trip into a fresh
project. Reject invalid paths, collisions and incompatible or missing dependencies before
partial import. Installation stays explicit. Recall must preserve [session setup and levels](platform.md#keep-appearance-setup-and-performance-distinct).

### P2. One live metadata adapter

[Local events](live-events.md) already accept cues and journal credits. Choose one physical
source and collect a reproducible fixture. Define the consumer, source identity, observation
time, uncertainty and drift correction. Decide whether credits should appear on stage.
Test the fixture and device across reconnects and duplicate observations. Verify credits,
annotations and effective actions against a [separate master](live-input.md#session-journal-and-replay).
Resolve or document the remaining sensitivity and delay restrictions for that workflow.

### P3. Beat tracking on labeled music

Collect independently labeled four-on-the-floor, breaks, half-time, offbeat and tempo-change
passages. [Evaluate](beat-evaluation.md) tempo, metrical level, phase, coverage and false
confident locks separately. Require a documented detector decision plus adoption, loss of
confidence, restart and journal tests. [Manual tempo and explicit adoption](live-beat-tracking.md)
remain authoritative. Continuous following and downbeat detection need their own criteria.

## Deferred decisions

- Stateful visuals need deterministic seeking or checkpoints. Additional GPU effects need
  resource budgets and recovery checks.
- Native capture, OBS browser-source integration and direct broadcasting are separate from
  window capture. Curved or multi-projector output follows physical one-projector tests.
- Further importers, metadata transports, generative backgrounds and live configuration
  variants need concrete use cases. A precomputed audio sidecar needs measured reuse benefits.
- VP9 alpha, cross-machine caches, contiguous chunk scheduling and removing Remotion compatibility
  each require a separate decision.

When work closes, move its result to [history](rendering-and-live-history.md). Link the
producing revision, report and remaining limitations. Keep run logs and measurements with
their fixtures.
