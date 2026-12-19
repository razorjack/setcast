# Extend Setcast or embed it in a host

Choose the smallest change that fits the job.

| I want to… | Start here |
| --- | --- |
| Change the look of one project | [Override CSS](themes.md#make-a-small-css-change) or [route a signal](modulation.md) |
| Share a design across projects | [Extend a theme](theme-plugins.md) |
| Draw a new layer or treatment | [Visualizer](visualizer-plugins.md), [overlay](visualizer-plugins.md#overlays) or [effect](effect-plugins.md) |
| Read another tracklist format | [Importer](plugins.md#importers) |
| Drive a running session from another program | [Local events](live-events.md) |
| Automate export | [Node script](library.md) |
| Build a custom player or editor | [Architecture](architecture.md), [input schemas](configuration-schemas.md) and [renderer diagnostics](renderer-diagnostics.md) |

Use [plugin packages](plugins.md) with the stock CLI. The direct registration example
below assumes you control the host and its browser bundles.

## Keep appearance, setup and performance distinct

Scene recall changes the prepared appearance after its assets are ready. Branding belongs to
that appearance, so recalling a scene restores its identity and message settings. Output setup
belongs to the current session: projector geometry, camera patterns and MIDI assignments must
not change because a scene was recalled. Sequence control and beat-tracker setup are also
session concerns.

Saved scenes omit `projection`, `testPattern`, `midi`, `sequence` and `beatTracking`. They contain
resolved theme CSS and copied assets. They can retain input, tempo and performance values as
startup defaults when opened as standalone projects. Recalling one inside a running session
preserves the session's input and active performance state. Do not interpret every key in a
saved `live.yaml` as an instruction to reconfigure the running capture device.

A journal records supported actions on the capture sample clock and includes scene snapshots.
A replay combines that metadata with a separately recorded master. It does not record audio,
physical projector correction, MIDI device setup or camera calibration. See the journal format
and timing limits in [live-input.md](live-input.md).

Portable setup profiles configure existing capabilities. Importing one does not grant device
access or start capture. A configured MIDI profile also does not overwrite the browser's saved
profile; explicit export preserves changes made during that session.

## Host responsibilities

[Public entry points](architecture.md#package-boundaries) separate Node project loading
from browser drawing. A host must deliver explicit `RenderFrame` time even after seeks,
remounts and worker changes. Use [Setcast hooks and media bindings](theme-plugin-contract.md)
for time, analysis and readiness. Keep operational messages outside the composition.

Generate [schemas](configuration-schemas.md) for the loaded catalogs and validate through
the loaders. Recorded mix input accepts `version: 1` and defaults to it. Live YAML,
journal lines, setup profiles and diagnostic reports have distinct contracts. A version
from one does not describe another. Put editor schema associations in a comment or editor
settings, never a `$schema` YAML key.

## Add a visualizer to an embedding host

A visualizer has a strict Zod configuration schema and a React component. Register its schema in
the host that loads or validates projects, and its component in every browser bundle that draws
it. These are separate JavaScript runtimes. Registering a schema in Node cannot register the
component in a browser tab.

```ts
// Shared contract, imported before project loading or schema generation.
import { z } from 'zod';
import { visualizers } from '@setcast/core';

export const PulseSchema = z.strictObject({
  name: z.literal('my-pulse'),
  gain: z.number().min(0).max(4).default(1),
});
export type PulseConfig = z.infer<typeof PulseSchema>;
visualizers.add({ name: 'my-pulse', schema: PulseSchema });
```

```tsx
// Browser registration, included in each renderer entry bundle by the host.
import { defineVisualizer, useAudioFeatures } from '@setcast/core/react';
import { PulseSchema, type PulseConfig } from './pulse-config.js';

function Pulse({ config }: { config: PulseConfig }) {
  const { bass } = useAudioFeatures();
  return <div className="my-pulse" style={{ opacity: Math.min(1, bass * config.gain) }} />;
}

defineVisualizer({ name: 'my-pulse', schema: PulseSchema, component: Pulse });
```

Give `.my-pulse` layout and appearance in CSS, then author
`visualizer: { name: my-pulse, gain: 1.2 }`. The host's generated visualizer schema includes
registered schemas. `defineVisualizer` completes an existing schema-only registration; duplicate
complete registrations fail. Keep the schema module single-instanced within each bundle.

Keep parsed visualizer configuration JSON-compatible: loaders pass resolved project data across
process and browser boundaries. Media readiness is separate from asset discovery. The built-in
loader, scene saver and resume fingerprint know core asset fields; they do not scan arbitrary
plugin configuration keys for file paths. Configured packages declare supported fields through
`assets`; an embedding host adding other file shapes must integrate validation,
serving, copying/rebasing and content fingerprints, or leave unsupported persistence/resume paths
disabled. Calling `useAsset` only provides readiness, not those asset-lifecycle guarantees.

For GPU effects, use the public `ShaderCanvas`, `Shader<C>` and `GpuCanvasConfigSchema`.
[GPU visualizer authoring](gpu-visualizer.md#shared-canvas-for-visualizer-authors) documents bounded
buffers, premultiplied output, absolute-time uniforms, context recovery and a complete shader
example. A registered visualizer's schema also needs its literal `name` field.

## Verify a platform extension

Validate the smallest relevant contract first, then exercise the real renderer or device path.
A schema test cannot establish visual output; a still cannot establish out-of-order frame
identity or sustained live behavior.

- Visualizers: arbitrary seeks, repeated frames, concurrent workers, portrait, readiness and
  both exporters. GPU effects also need context loss, restoration and software rendering.
- Live controls: capture ownership, queued input, scene recall, output protection and journal
  replay. Configuration import must reject invalid documents without partially applying them.
- Configuration tools: generated schema and runtime validation should agree where JSON Schema
  can represent the rule. Keep semantic/path checks in the loaders.
- Performance claims: record workload, revision, browser/backend, dimensions, resolution and
  concurrent load. Use [endurance tooling](endurance.md) and [beat evaluation](beat-evaluation.md)
  for reproducible evidence. Synthetic audio and browser metrics do not qualify physical mixers,
  projector presentation or camera shutter behavior.

The [active roadmap](rendering-and-live-roadmap.md) lists remaining work with next actions,
acceptance criteria and evidence. Completed milestones are in its linked delivery history.
