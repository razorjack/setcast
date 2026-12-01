# Visualizer packages

A plugin package can add visualizers that projects use through `visualizer:` like a built-in:

```yaml
plugins:
  - ./plugins/logo-pulse
visualizer:
  name: pulse
  gain: 1.2
```

This page covers what is specific to visualizers. Local and installed packages, trust, the
package layout, peers, stylesheets, names, media fields, saved scenes, restarts, stored work and
the loader's errors are shared with effects and described in [plugin packages](plugins.md). One
package can provide visualizers and effects together.

## A complete local package

This package draws a bar whose opacity follows the bass. Create it inside a project, at
`plugins/logo-pulse/`, with four files.

`package.json`:

```json
{
  "name": "logo-pulse",
  "type": "module",
  "exports": {
    "./setcast": "./schema.js",
    "./setcast/browser": "./browser.js"
  }
}
```

`schema.js`, the definition:

```js
import { z } from 'zod';

export default {
  apiVersion: 1,
  visualizers: [
    {
      name: 'pulse',
      css: './pulse.css',
      schema: z.strictObject({
        name: z.literal('pulse'),
        gain: z
          .number({ error: 'gain must be a number from 0 to 4.' })
          .min(0, { error: 'gain must be at least 0.' })
          .max(4, { error: 'gain must not exceed 4.' })
          .default(1),
      }),
    },
  ],
};
```

`browser.js`, the drawing:

```js
import { createElement } from 'react';
import { useAudioFeatures } from '@setcast/core/react';

function Pulse({ config }) {
  const { bass } = useAudioFeatures();
  return createElement('div', {
    className: 'pulse',
    style: { opacity: Math.min(1, bass * config.gain) },
  });
}

export default { visualizers: { pulse: Pulse } };
```

`pulse.css`, the stylesheet, which gives the bar its box and color:

```css
.pulse {
  position: absolute;
  inset: auto 0 0;
  height: 12cqh;
  background: var(--accent);
}
```

List `./plugins/logo-pulse` in `plugins:` and `pulse` in `visualizer:` as at the top of this page,
then check it with `setcast validate` and look at a frame with `setcast still --at 0:09` (any time inside the recording). The
package needs no `node_modules`: `zod`, `react` and `@setcast/core` resolve to the copies of the
Setcast that runs the command.

## Definition

Each entry of the definition's `visualizers` list is a `VisualizerDefinition` from
`@setcast/core`:

| field | meaning |
| --- | --- |
| `name` | the visualizer's name, as users write it in `visualizer:` |
| `schema` | a JSON-compatible Zod object schema with `name: z.literal(name)`, without `transform`, `preprocess`, `catch` or value-changing checks (`overwrite`, `trim`, `toLowerCase`, `toUpperCase`): `setcast inspect --appearance` and saved scenes write the parsed block back, which must parse to the same block. Write an `error:` message for every constraint a user can break, as above; Setcast shows it with the block's path, such as `visualizer[1].gain` |
| `wholeSet` | `true` requests the recorded set's envelope (`project.envelope`) before rendering. Live output omits the visualizer with a warning, because a live session has no end |
| `audio` | `false` when the component never reads real-time audio or audio history, so scenes without audio consumers skip analysis. Defaults to `true` |
| `assets` | top-level schema fields that hold project-relative media paths (see [plugin media](plugins.md#media)) |
| `css` | a stylesheet relative to the package root, applied while a scene draws the visualizer (see [stylesheets](plugins.md#stylesheets)) |

`numberSetting(key, min, max)` and `wholeNumberSetting(key, min, max)` from `@setcast/core` build
number settings whose messages match the built-ins; see the
[effect reference](effect-plugins.md#public-helpers).

## Component

The drawing of a visualizer is a React component under its name in the `visualizers` map of
`./setcast/browser`: a function, or what `memo`, `forwardRef` or `lazy` returns. Setcast registers
it before the page mounts; the package must not call `defineVisualizer` or change a registry
itself. The component receives the parsed block as `config`.

Ship layout and appearance in the plugin's stylesheet. Its rules sit in a cascade layer, so a
theme or a project's `css:` restyles the visualizer with ordinary rules, whatever their
specificity. Give the root element a class named after the visualizer and start every selector of
the stylesheet with it.

Use the Setcast hooks, media wrappers and readiness holds described in
[the renderer contract](theme-plugin-contract.md). A drawing may use audio, time and the other
frame inputs, but it must produce the same result for the same frame and configuration, whatever
frame rendered before it, so a frame renders the same after a backward seek or in another export
worker. Parsed configuration must stay JSON-compatible and keep its literal `name`.

## Verification

The fixture under `scripts/fixtures/setcast-viz-fixture` is packed and installed by
`vp run package-smoke`. It is a test package and is not published. The check exercises schema
loading, both validation modes, browser output pixels and media, cache and resume, different
plugin sets in one render session, preview seeks, the live and recorded players and saved scenes.
The compatibility installation also renders it with the optional Remotion exporter. The local
package under `scripts/fixtures/local-pair` provides a visualizer and an effect with one
stylesheet; package smoke renders it with the installed CLI from a project directory that has no
`node_modules`, in both exporters, and checks that a theme rule overrides the plugin's CSS.
