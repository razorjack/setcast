# Setcast documentation

[Install Setcast and render the demo](../README.md#get-started) · [Browse the themes](themes.md) · [Look up a term](glossary.md)

## Choose a workflow

| I have… | Start here | Next |
| --- | --- | --- |
| A finished mix and a tracklist | [Make a video](recorded-projects.md) | [Credit blends and returns](dj-mix-model.md) |
| A project I want to listen to | [Play and try different looks](browser-playback.md) | [Inspect a frame or export a range](independent-preview.md) |
| A live mixer feed | [Connect the input](live-input.md) | [Run the show](live-performance.md) |
| A journal and a separate recording | [Align and replay](live-input.md#session-journal-and-replay) | [Check the timeline](dj-mix-model.md#deterministic-projection) |
| A video editor or compositor | [Export ProRes or transparent PNG](compositing-output.md) | [Check color handling](renderer-color.md) |
| A script or another application | [Render with Node](library.md) | [Embed Setcast](platform.md) |

## Find a command

From a checkout, use `vp exec setcast` wherever a guide says `setcast`.
Run `vp exec setcast <command> --help` for flags and defaults.

| Task | Commands and guides |
| --- | --- |
| Start a project | [`init`](recorded-projects.md#create-the-project), [`import`](recorded-projects.md#bring-in-a-tracklist), [`analyze`](recorded-projects.md#mark-the-music) |
| Check configuration | [`schema` and `validate`](configuration-schemas.md), [`inspect`](theme-plugin-contract.md#importers-and-inspection) |
| Check the machine | [`browser-install`](browser-renderer.md), [`capabilities` and `doctor`](renderer-diagnostics.md) |
| Watch or edit | [`play`](browser-playback.md), [`preview`](independent-preview.md) |
| Export | [`render`](browser-renderer.md), [`still`](themes.md#try-them-on-your-mix), [`clip` and `chapters`](recorded-projects.md#export-and-publish) |
| Reuse work | [`render --resume`](browser-renderer.md#resume-an-interrupted-export), [`render --cache` and `cache`](browser-renderer.md#persistent-reuse-after-successful-exports) |
| Perform and reconstruct | [`live`](live-input.md), [`replay`](live-input.md#session-journal-and-replay) |

## Design a scene

- [Themes and credits](themes.md) covers art, typography, panels and tracklists.
  [Branding](branding.md) adds logos, messages and announcements.
- [Visualizers](visualizers.md) draw spectrum, waveforms, history and light.
  [WebGL 2](gpu-visualizer.md) adds contours, tunnels and linked points.
- [Effects](effects.md) treat the image or frame. [Modulation](modulation.md) connects
  audio, annotations, tempo and controls to CSS. The [CSS reference](theme-plugin-contract.md)
  lists the classes, attributes and custom properties available to a theme.

## Run a live set

- [Scene bank](live-performance.md#scene-bank) · [Automatic sequences](live-performance.md#automatic-scene-progression) · [Beat tracking](live-beat-tracking.md)
- [MIDI setup](midi-controls.md) · [Live cues](live-performance.md#cues) · [Local HTTP events](live-events.md)
- [Camera setup](camera-setup.md) · [Projector setup](projector-setup.md) · [Hardware checklist](development.md#hardware-checklist)

Try a [filmed backdrop](../examples/live-backdrop/README.md), [projection](../examples/live-projection/README.md)
or one of the GPU presets for [Field](../examples/live-field/README.md), [Tunnel](../examples/live-tunnel/README.md)
and [Constellation](../examples/live-constellation/README.md).

## Extend Setcast

Read [how packages load](plugins.md) before running third-party code. Build a
[visualizer](visualizer-plugins.md), [lower third](visualizer-plugins.md#overlays),
[light leak](effect-plugins.md), [derived theme](theme-plugins.md) or
[tracklist importer](plugins.md#importers). For a configuration key, start with the
[recorded project reference](recorded-projects.md#configuration-reference) or
[live configuration](live-input.md#configuration).

## Work on the engine

- [Architecture](architecture.md) · [Implementation notes](implementation.md) · [Development and verification](development.md) · [Windows setup](windows.md) · [Theme review](theme-development.md)
- [Roadmap](rendering-and-live-roadmap.md) · [Delivery history](rendering-and-live-history.md) · [Mix model evidence](dj-mix-evidence.md)
- [Renderer selection](browser-first-migration.md) · [Exporter acceptance](../scripts/export-acceptance/README.md) · [Linux runbook](linux-renderer-qualification.md) · [Windows results](research/windows-2026-12-15/README.md)
- [Compare renderers](render-comparison.md) · [Quality criteria](renderer-replacement-plan.md) · [Renderer decisions and reports](renderer-replacement-log.md)
- [Endurance tests](endurance.md) · [Dropped samples](software-qualification-plan.md) · [Beat evaluation](beat-evaluation.md)

The [research archive](research/) preserves original measurements, fixtures and rejected
experiments. Use the roadmap for current limitations and the guides above for today's commands.
