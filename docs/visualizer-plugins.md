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

## Overlays

An **overlay** is a visualizer that draws information instead of audio: a lower third, a
countdown, a sponsor line. It is an ordinary visualizer plugin, with the same definition, the same
`visualizer:` block and the same catalog. Setcast's own credits (the panel, the tracklist and up
next) cannot be replaced, because their markup is what every theme styles. A project hides them
(`panel: false`, `tracklist: false` or CSS) and draws its own with an overlay.

### The lower third example

[`examples/setcast-viz-lower-third`](../examples/setcast-viz-lower-third) is a complete local
package. It shows the focused play's label and a catalog number on one plate, and a countdown to
the next drop on another. Its block takes two keys:

| key | default | meaning |
| --- | --- | --- |
| `catalog` | `lower-third:catalog` | the `extensions` key that holds a play's catalog number |
| `countdown` | `30` | whole seconds from 0 to 300: the countdown appears when the next drop is at most this far ahead; `0` turns it off |

What it shows in each case:

- **Focused play**: the first play in focus order (`focusPlays[0]` of the mix state), which is the
  play whose art the background shows. When several plays are in focus, only the first is
  credited.
- **Label**: the play's recording `label`. Without one, the plate shows the catalog number alone.
- **Catalog number**: the `extensions` entry named by `catalog`. Nonempty text or a number is
  shown; any other JSON value, and empty text, is ignored. The play's entry is used when it can be shown, otherwise the
  recording's. Without a label and a catalog number, the credit plate is not drawn.
- **Countdown**: the time to the next drop in mix scope, in whole seconds rounded up, as `m:ss`. A
  drop scoped to plays does not count. With no drop ahead, or one further away than `countdown`,
  the countdown plate is not drawn; it disappears at the drop. When the drop after it is already
  within `countdown`, the plate stays and counts down to that drop instead.
- **Fades**: the credit fades in over the first 0.6 s of the focused play's run and out over its
  last 0.6 s. The countdown fades in over 0.6 s once the drop comes within range. Both fade with
  opacity only, and the digits use tabular numerals, so neither plate moves or changes width.
- **Live scenes** have no plays and no known future: nothing is in focus, and a live drop cue is
  already history when it lands, so no drop is ahead and the overlay draws neither plate.

Each plate carries `data-sc-measure` (see [measured elements](#measured-elements)) and darkens
over bright or busy art. Over dark art it keeps the opacity in `--lower-third-plate-opacity`.

### Tutorial: a lower third in a demo project

Create a demo project and copy the example into it from a clone of the Setcast repository:

```sh
git clone https://github.com/razorjack/setcast
setcast init my-set --demo --yes
mkdir -p my-set/plugins
cp -R setcast/examples/setcast-viz-lower-third my-set/plugins/lower-third
cd my-set
```

Per-play data that Setcast does not define belongs in `extensions:`, under a namespaced key such
as `lower-third:catalog`. Setcast keeps those entries as they are, for plugins to read. In
`setcast.yaml`, give the first play a catalog number:

```yaml
plays:
  - at: 0:00
    artist: Null Vector
    title: Sterile Room
    label: Setcast Recordings
    extensions:
      lower-third:catalog: SC001
```

Then hide the built-in panel, list the package and draw it. A `visualizer:` key replaces the
theme's own visualizers, so list them too. `setcast inspect --appearance` prints the ones the
theme draws; the first two entries below are sterile-tech's bloom and spectrum:

```yaml
panel: false
plugins: [./plugins/lower-third]
visualizer:
  - { name: bloom, gain: 0.8, lights: 0.02, radius: 0.01 }
  - { name: spectrum, bars: 64, gain: 0.85, floor: 0.04, gap: 0.8 }
  - { name: lower-third, countdown: 10 }
```

Check the project and look at the frame four seconds before the first drop:

```sh
setcast validate
setcast still --at 0:04
```

`setcast validate` warns that the video credits no plays, because Setcast cannot tell what an
overlay shows; this lower third shows the label and not the title. `setcast still` writes
`out/set.jpg`.

To restyle the overlay, write ordinary rules in a theme or in the project's `css:` file. They win
over the package's stylesheet whatever their specificity, because that stylesheet sits in a
cascade layer. Create `overrides.css`:

```css
.lower-third {
  --lower-third-accent: #7fdcff;
  --lower-third-plate-opacity: 0.35;
}

.lower-third .lower-third-countdown {
  top: round(12cqh, 1px);
  bottom: auto;
}
```

Add `css: overrides.css` to `setcast.yaml` and run `setcast still --at 0:04` again: the accent
turns cyan, the plate is lighter over dark art and the countdown moves to the top right.

The stylesheet's variables, all set on `.lower-third`:

| variable | default | meaning |
| --- | --- | --- |
| `--lower-third-ink` | `#f3efe6` | label color |
| `--lower-third-ink-dim` | `rgb(243 239 230 / 0.7)` | catalog number and caption color |
| `--lower-third-accent` | `#ffc46b` | countdown digits and the plates' edge |
| `--lower-third-plate` | `rgb(8 10 13)` | plate color |
| `--lower-third-plate-opacity` | `0.5` | plate opacity over dark art and when nothing is measured; it rises to 0.92 over bright or busy art |
| `--lower-third-inset` | `round(5cqw, 1px)` | distance of the plates from the frame's sides |
| `--lower-third-bottom` | `round(8cqh, 1px)`, `round(14cqh, 1px)` in portrait | distance of the plates from the frame's bottom |

Its elements are `.lower-third` (covering the frame), `.lower-third-credit` with
`.lower-third-label` and `.lower-third-catalog`, and `.lower-third-countdown` with
`.lower-third-caption` and `.lower-third-digits`. The plates use the theme's `--font-display` and
`--font-mono`, and their own colors, so they stay legible on light themes.

### Writing an overlay

- Declare `audio: false`, so a scene that draws nothing else from audio skips analysis.
- Compute everything that changes over time from the frame: `useMixState()` and `useTime()` from
  `@setcast/core/react`, and `sinceAnnotation`, `untilAnnotation`, `lastAnnotations`,
  `nextAnnotations` and `toSeconds` from `@setcast/core` (mix state times are integer
  microseconds). Never use a CSS animation, a timer or `Date`: an export renders frames out of
  order in several tabs.
- Fade with opacity. Use `font-variant-numeric: tabular-nums` for changing digits, so they do not
  move the text around them. If an element is composited (it has a `backdrop-filter`, for example)
  and moves, move it in whole pixels; Chrome paints its text a pixel off otherwise.
- Handle missing data without throwing: a play without a label or an `extensions` entry, no
  annotation ahead, no play in focus, and a live scene, whose mix state holds only the session's
  [cues](live-performance.md#cues): the latest of each kind in mix scope and the section, with no
  plays, listings or next annotations.
- Read per-play data from `extensions:` under a namespace of your own.

### Measured elements

Any element inside the stage with the attribute `data-sc-measure` is measured like the built-in
panels: on every frame it receives `--bg-luma-behind` and `--bg-detail-behind`, the brightness and
busyness of the art under its box (see
[the renderer contract](theme-plugin-contract.md#css-state)). It has neither property
while the stage shows no measured image art (no art, video art or transparent output) or when its
box lies entirely outside the frame; in the second case Setcast sets both to `initial`, so the
element does not inherit the values of a measured ancestor either. Read both with fallbacks, and declare the values you derive
from them on the measured element itself:

```css
.lower-third :is(.lower-third-credit, .lower-third-countdown) {
  --lower-third-glare: clamp(0, (var(--bg-luma-behind, 0) - 0.2) * 3, 1);
  --lower-third-busy: clamp(0, (var(--bg-detail-behind, 0) - 0.03) * 12, 1);
  --lower-third-veil: max(var(--lower-third-glare), var(--lower-third-busy));
}
```

Use the values for appearance only, never for size or position: they are measured from the layout
without them. The stage measures while it renders a frame, after every visualizer has rendered, so
render a measured element as part of the frame. When a component changes the stage's DOM later,
after its own state changes (when a readiness hold resolves, for example), every measured element
is measured again before the frame is captured. A change to a measured element's size or position
without a DOM change, such as an image inside it finishing loading, is measured on the next frame.

Each measured element adds one layout read per frame. On an M1 Pro, timing the stage's
measurement over 180 frames of a 1080p sterile-tech slice, measuring the five built-in elements
took 1.2 ms a frame, the lower third's two plates added about 0.1 ms and sixteen further empty
elements about 0.05 ms more. Most of the 1.2 ms is the layout pass that the first read forces, which Chrome
would otherwise run before painting.

## Verification

The fixture under `scripts/fixtures/setcast-viz-fixture` is packed and installed by
`vp run package-smoke`. It is a test package and is not published. The check exercises schema
loading, both validation modes, browser output pixels and media, cache and resume, different
plugin sets in one render session, preview seeks, the live and recorded players and saved scenes.
The compatibility installation also renders it with the optional Remotion exporter. The local
package under `scripts/fixtures/local-pair` provides a visualizer and an effect with one
stylesheet; package smoke renders it with the installed CLI from a project directory that has no
`node_modules`, in both exporters, and checks that a theme rule overrides the plugin's CSS. Package
smoke renders the lower third example the same way over white and grey art and checks that its
plate shows over both and, measured, darkens over the white. `node packages/renderer-browser/bench/measure.ts` checks
measured plugin elements across image art, no art, video art and transparent output in one
export.
