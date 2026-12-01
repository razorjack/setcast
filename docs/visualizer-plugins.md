# Visualizer packages

A visualizer package adds one visualizer that projects use through `visualizer:` like a built-in:

```yaml
plugins:
  - setcast-viz-example
visualizer:
  name: example-pulse
  gain: 1.2
```

This page covers what is specific to visualizers. Installation, trust, the package layout, names,
media fields, saved scenes, restarts, stored work and the loader's errors are shared with effect
packages and described in [plugin packages](plugins.md).

## Definition

The default export of the package's `./setcast` entry is a `VisualizerPlugin` from
`@setcast/core`:

```js
import { z } from 'zod';

export default {
  apiVersion: 1,
  visualizer: {
    name: 'example-pulse',
    schema: z.strictObject({
      name: z.literal('example-pulse'),
      gain: z
        .number({ error: 'gain must be a number from 0 to 4.' })
        .min(0, { error: 'gain must be at least 0.' })
        .max(4, { error: 'gain must not exceed 4.' })
        .default(1),
    }),
  },
};
```

| field | meaning |
| --- | --- |
| `name` | the visualizer's name, as users write it in `visualizer:` |
| `schema` | a JSON-compatible Zod object schema with `name: z.literal(name)`. Write an `error:` message for every constraint a user can break, as above; Setcast shows it with the block's path, such as `visualizer[1].gain` |
| `wholeSet` | `true` requests the recorded set's envelope (`project.envelope`) before rendering. Live output omits the visualizer with a warning, because a live session has no end |
| `audio` | `false` when the component never reads real-time audio or audio history, so scenes without audio consumers skip analysis. Defaults to `true` |

`numberSetting(key, min, max)` and `wholeNumberSetting(key, min, max)` from `@setcast/core` build
number settings whose messages match the built-ins; see the
[effect reference](effect-plugins.md#public-helpers).

## Component

The default export of `./setcast/browser` is the React component. Setcast registers it before the
page mounts; the package must not call `defineVisualizer` or change a registry itself. The
component receives the parsed block as `config`:

```js
import { createElement } from 'react';
import { useAudioFeatures } from '@setcast/core/react';

export default function Pulse({ config }) {
  const { bass } = useAudioFeatures();
  return createElement('div', {
    className: 'example-pulse',
    style: { opacity: Math.min(1, bass * config.gain) },
  });
}
```

The `div` has no size of its own, so nothing shows until CSS gives it a box and a color. For
example, in the project's `css:` file:

```css
.example-pulse {
  position: absolute;
  inset: auto 0 0;
  height: 12cqh;
  background: var(--accent);
}
```

Supply layout and appearance through the project's or theme's CSS. Use the Setcast hooks, media
wrappers and readiness holds described in [the renderer contract](theme-plugin-contract.md).
A drawing may use audio, time and the other frame inputs, but it must produce the same result for
the same frame and configuration, whatever frame rendered before it, so a frame renders the same
after a backward seek or in another export worker. Parsed configuration must stay JSON-compatible and keep its literal
`name`.

## Verification

The fixture under `scripts/fixtures/setcast-viz-fixture` is packed and installed by
`vp run package-smoke`. It is a test package and is not published. The check exercises schema
loading, both validation modes, browser output pixels and media, cache and resume, different
plugin sets in one render session, preview seeks, the live and recorded players and saved scenes.
The compatibility installation also renders it with the optional Remotion exporter.
