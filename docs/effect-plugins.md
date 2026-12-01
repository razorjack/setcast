# Effect packages

An effect is a whole-frame treatment, such as film grain or a color grade, that a project switches
on with `effects:` over any theme (see [effects](effects.md) for the seven built-ins). An effect
package adds one more effect from an npm package, without changing Setcast. This page starts with
a tutorial that builds a light leak from an empty directory to a rendered still, then documents
the contract in full. What effect packages share with visualizer packages (installation, trust,
saved scenes, restarts, the loader's errors) is in [plugin packages](plugins.md).

![The light leak over the demo art: warm light from the lower left and a faint pink glow in the upper right](assets/effect-plugins/leak.jpg)

## Tutorial: a light leak

A light leak is stray light that reaches film through a gap in the camera body: a warm glow from
an edge of the frame. This effect draws two soft glows that drift slowly along the edges and swell
when the music's highs are loud, and warms the picture's color slightly. The finished package is
in the Setcast repository under [`examples/setcast-fx-leak`](../examples/setcast-fx-leak); the
code below is that package's code.

You need a clone of Setcast that runs (see the README's quick start), Chrome or Chromium for the
player, and a shell on macOS or Linux. The commands assume the clone is at `~/src/setcast`; adjust
the path to yours.

### 1. Create the package

Make a directory beside your projects, outside the Setcast clone:

```sh
mkdir setcast-fx-leak && cd setcast-fx-leak
```

Create `package.json`:

```json
{
  "name": "setcast-fx-leak",
  "version": "0.1.0",
  "private": true,
  "description": "A warm light leak for Setcast that swells with the highs.",
  "files": [
    "schema.js",
    "browser.js"
  ],
  "type": "module",
  "exports": {
    "./setcast": "./schema.js",
    "./setcast/browser": "./browser.js"
  },
  "peerDependencies": {
    "@setcast/core": "0.1.0",
    "react": ">=19",
    "zod": ">=4 <5"
  }
}
```

Setcast reads the two `exports`. `./setcast` is the definition, which Node loads when a project
is read, so it must not import React or touch the DOM. `./setcast/browser` is the drawing, which
runs in the page that renders frames. Setcast, React and Zod are peer dependencies because the
package must use the host's copies: two copies of React in one page break hooks, and Setcast
recognizes a schema only if it comes from the same Zod. `private: true` prevents an accidental
`npm publish` while you work; remove it when you publish.

### 2. Define the effect

Create `schema.js`, the definition:

```js
import { EffectScopeSchema, effectSchema, numberSetting } from '@setcast/core';

export default {
  apiVersion: 1,
  effect: {
    name: 'leak',
    schema: effectSchema('leak', 0.5, {
      warmth: numberSetting('warmth', 0, 1).default(0.6),
      scope: EffectScopeSchema,
    }),
    routes: [{ source: 'highs', target: 'fx-leak-swell', smooth: 0.4 }],
    layers: true,
  },
};
```

- `name` is what users write in `effects:`.
- `schema` checks one `effects:` entry. `effectSchema('leak', 0.5, { … })` builds an object schema
  with `name: leak`, an `amount` from 0 to 1 that defaults to 0.5, and the settings you pass.
  `numberSetting('warmth', 0, 1)` gives `warmth` the same error messages the built-ins use, such
  as `effects[0].warmth: warmth must be a number from 0 to 1, not 3.` Give every setting a
  default or make it optional, because themes and the player switch an effect on with its name
  alone.
- `scope: EffectScopeSchema` lets users write `scope: art` to apply the filter only to the
  background art and leave text untouched. Setcast reads `config.scope` to place the filter.
- `routes` are the effect's default reactions. This one maps the highs, averaged over 0.4 s, onto
  the modulation target `fx-leak-swell`, a number from 0 to 1 the drawing reads on every frame.
  Routes use the same keys as `modulation:` in `setcast.yaml`, and a project can re-route or
  silence them.
- `layers: true` says the drawing adds elements to the scene. Node needs to know this without
  loading the drawing, because a transparent export omits layers and warns about it.

### 3. Draw it

Create `browser.js`, the drawing:

```js
import { createElement as h } from 'react';
import { useFrame } from '@setcast/core/react';

/** Two soft glows of warm light that drift along the frame's edges and swell with the highs. */
function Leak({ strength }) {
  const { timeSeconds, composition, modulation } = useFrame();
  const { width, height } = composition;
  const swell = modulation['fx-leak-swell'] ?? 0;
  const glow = strength * (0.55 + 0.45 * swell);
  const drift = Math.sin(timeSeconds * 0.07);
  const main = { x: Math.round(width * (0.08 + 0.06 * drift)), y: Math.round(height * 0.72) };
  const corner = { x: Math.round(width * (0.9 - 0.04 * drift)), y: Math.round(height * 0.12) };
  return [
    h('div', {
      key: 'main',
      className: 'sc-fx-leak-glow',
      style: glowStyle(main, '55% 80%', 'var(--fx-leak-ink, #ff8a3d)', glow),
    }),
    h('div', {
      key: 'corner',
      className: 'sc-fx-leak-glow',
      style: glowStyle(corner, '30% 45%', 'var(--fx-leak-ink-2, #ff4f6d)', glow * 0.7),
    }),
  ];
}

function glowStyle(center, size, ink, opacity) {
  return {
    position: 'absolute',
    inset: 0,
    background: `radial-gradient(ellipse ${size} at ${center.x}px ${center.y}px, ${ink}, transparent 70%)`,
    mixBlendMode: 'var(--fx-leak-blend, screen)',
    opacity: Math.min(1, opacity),
  };
}

/** Warms the picture: a little more red, a little less blue. */
function leakFilter({ config, strength }) {
  const warm = config.warmth * strength;
  const values = [
    [1 + 0.08 * warm, 0, 0, 0, 0],
    [0, 1 + 0.02 * warm, 0, 0, 0],
    [0, 0, 1 - 0.12 * warm, 0, 0],
    [0, 0, 0, 1, 0],
  ];
  return h('feColorMatrix', { type: 'matrix', values: values.flat().join(' ') });
}

export default { Over: Leak, filter: leakFilter };
```

The default export says how the effect draws: `Over` is a React component drawn over the whole
scene, and `filter` returns an SVG filter for the frame. An effect may also have `Under`, drawn
over the art but below visualizers and credits.

- `strength` is `amount` times the target `fx-leak`, clamped to 0..1. Setcast skips an effect
  whose strength is 0, so the drawing never runs for an effect that is switched off.
- `useFrame()` returns this frame's `RenderFrame`: its time, the composition size, audio features,
  mix state and modulation values. Everything the effect draws derives from it, so a still shows
  exactly what playback shows at the same moment, and every export worker draws the same pixels.
- The glows move by whole pixels (`Math.round`). Fractional positions paint slightly differently
  in different browser tabs, which shows as a shimmer when workers render alternate frames.
- Colors and the blend mode are CSS variables with fallbacks. A theme or a project's `css:` can
  set `--fx-leak-ink` under `.sc-fx-leak`, or for its whole stage, without touching the package.
- The filter is a plain function of the frame: Setcast calls it, so it cannot use hooks. It
  returns SVG filter primitives whose input is the rendered frame (`SourceGraphic`).

JSX works too if you compile it to JavaScript before publishing; Setcast does not compile
packages.

### 4. Install it in a project

Setcast is not published to npm yet, so link the package into a project by hand. Create a demo
project beside the package:

```sh
cd ..
SETCAST=~/src/setcast
setcast() { node "$SETCAST/packages/cli/bin/setcast.js" "$@"; }
setcast init my-set --demo --yes
```

The shell function stands in for the `setcast` command in this shell session. Define it again in a
new terminal.

Link the clone's `@setcast/core` into the package, then the package into the project:

```sh
mkdir -p setcast-fx-leak/node_modules/@setcast
ln -s "$SETCAST/packages/core" setcast-fx-leak/node_modules/@setcast/core
mkdir -p my-set/node_modules
ln -s ../../setcast-fx-leak my-set/node_modules/setcast-fx-leak
```

Node resolves a linked package's imports from its real directory, so the package needs its own
link to `@setcast/core`; because that link points into the clone, Setcast and the package share
one copy. If your definition imports `zod` itself, link
`"$SETCAST/packages/core/node_modules/zod"` to `setcast-fx-leak/node_modules/zod` the same way.
Once Setcast and your package are on npm, `npm install setcast-fx-leak` in a project that has
`@setcast/cli` replaces these links.

Add the package and the effect to the end of `my-set/setcast.yaml`:

```yaml
plugins:
  - setcast-fx-leak
effects:
  - name: leak
```

Check the project:

```sh
setcast validate my-set
setcast schema effect --project my-set | grep -c '"leak"'
```

`validate` loads the package, checks its definition and the `effects:` entry, and prints
`Valid project`. If the package has a mistake, the error names the package, the field and the fix;
[the error table](plugins.md#loader-errors) lists them all. `validate` does not load
`browser.js`: the player in the next step, or a still render, checks the drawing.

### 5. Watch it in the player

```sh
setcast play my-set
```

Open the printed URL in Chrome. The leak warms the lower left of the frame and brightens when
hi-hats and cymbals come in. The effects menu in the player's dock (its button shows the active
effects, and its tooltip reads "Switch effects on and off") lists the built-in effects followed by
`leak`. Switching effects there changes the URL (`?effects=leak,grain`), never `setcast.yaml`. A
project that does not list the package rejects `?effects=leak`.

Re-route the swell to the bass, or silence it, from the project. Replace the `modulation: []` line
that `init` wrote in `my-set/setcast.yaml` with:

```yaml
modulation:
  - { source: bass, target: fx-leak-swell, smooth: 0.2 }   # swell with the kick instead
  # - { source: highs, target: fx-leak-swell, range: [0, 0] }   # or hold the glow steady
```

Setcast reads a package once per process. After you edit `schema.js` or `browser.js`, stop the
player with Ctrl+C and start it again.

### 6. Check stills

Render the moment after the demo's drop, then the same moment in every built-in theme:

```sh
setcast still my-set --at 0:09 --out my-set/out/leak.jpg
setcast still my-set --at 0:09 --theme all --out my-set/out/leak.jpg
```

Look at each image. Credits must stay readable. On themes with a light background, such as pirate,
escapement and quicksilver, `screen` adds little; a theme can set `--fx-leak-blend` and the inks
under `.sc-fx-leak`. Then check portrait: in the `output:` block of `my-set/setcast.yaml`, change
`width` to 1080 and `height` to 1920, and render again. Finally, set `background:` to a dark and
then a bright piece of real art and render once more for each.

### 7. Before you publish

- [ ] The name is unique, and the package is named `setcast-fx-<name>`.
- [ ] `setcast validate` passes in a recorded project, and `setcast validate --live` passes in a
      directory whose `live.yaml` lists the package (see below).
- [ ] `{ name: <name> }` alone gives a sensible look; every setting has a default and a
      meaningful error message.
- [ ] Stills at landscape and portrait, over dark and bright art and over several themes, keep
      credits readable.
- [ ] Nothing flashes more than three times a second (see [Rules](#rules)).
- [ ] The drawing uses only `RenderFrame`, the config and integer-seeded randomness; it keeps no
      state between frames.
- [ ] `node_modules` and development links are not in the package (`files` in `package.json`
      lists what ships), and `private: true` is removed.
- [ ] The README lists the settings, the modulation targets and the CSS variables.

A minimal `live.yaml` for the live check needs only the package and the effect; everything else
has defaults:

```yaml
plugins:
  - setcast-fx-leak
effects:
  - name: leak
```

Put it in a new directory beside `my-set`, link the package into that directory's `node_modules`
as in step 4, and run `setcast validate <directory> --live`. `setcast schema effect --project`
reads `setcast.yaml`, so run it against the recorded project, not this directory.

## Reference

### Definition

The default export of `./setcast` is an `EffectPlugin`:

| field | type | meaning |
| --- | --- | --- |
| `apiVersion` | `1` | the contract version |
| `effect.name` | string | lowercase letters, digits and hyphens, starting with a letter (see [Names](#names)) |
| `effect.schema` | Zod schema | parses one `effects:` entry (see [Schema](#schema)) |
| `effect.routes` | route list | default reactions, written like `modulation:` entries (see [Default routes](#default-routes)) |
| `effect.layers` | boolean | `true` when the drawing has `Under` or `Over`; default `false` |
| `effect.travel` | boolean | `true` when the drawing reads `project.travel`; default `false` |
| `assets` | string list | top-level schema fields that hold project-relative media paths (see [plugin media](plugins.md#media)) |

`layers` and `travel` live in the definition because Node never loads the drawing. With
`travel: true`, recorded commands read the whole set before rendering and fill
`frame.composition.project.travel`: the running sum of the set's bass and high energy, in seconds
at full energy. Read it at a moment with `travelAt(travel, timeSeconds)` from `@setcast/core`,
which returns `{ bass, high }`. Motion driven by the sum surges through loud passages and idles in
quiet ones without swinging back on each kick, as the built-in `haze` does. Live output has no
whole set, so `travel` is null there; fall back to time.

### Names

An effect name must not equal a built-in effect (`grain`, `grade`, `crt`, `haze`, `glitch`,
`vhs`, `signal`) or the effect of another package the project lists. In addition, no effect name
may be another followed by a hyphen, in either direction. Each effect owns the modulation target
`fx-<name>` and every target that starts with `fx-<name>-`, so an effect named `grain-flicker`
would own `fx-grain-flicker`, which is grain's flicker reaction. Visualizer names are a separate
namespace: an effect may share a name with a visualizer.

### Schema

Any Zod schema that meets these requirements is accepted; `effectSchema` meets the first two.

- It is a JSON-compatible object schema with `name: z.literal(<effect name>)`, without
  transforms. Setcast generates editor JSON Schemas from it (`setcast schema effect --project`),
  and the browser receives the parsed entry as JSON.
- Parsing `{ name }` alone succeeds, keeps `name` and gives a finite `amount` from 0 to 1. Themes
  name default effects and the player switches effects on with the name alone, so every other
  setting needs a default or must be optional.
- If it has `scope`, it is an enum of exactly `frame` and `art` (use `EffectScopeSchema`).
  Setcast places the filter from `config.scope`.
- Every field in `assets` exists in the schema. Do not constrain a media path's form, such as
  requiring an `assets/` prefix: Setcast rewrites the path when a saved scene is recalled from
  another directory, and parses the entry only before that.

Write an error message for every constraint a user can break. Setcast reports the message under
the entry's path, such as `effects[1].warmth`; a default Zod message reaching a user is a bug in
the package. `effectSchema` rejects unknown keys and lists the keys the effect takes.

### Strength and modulation targets

An effect's strength on a frame is `amount` times the value of the target `fx-<name>`, clamped to
0..1. When no route writes `fx-<name>`, the strength is `amount`. A package's default routes may
write it; a user route on it fades the effect with the music or the timeline:

```yaml
modulation:
  - { source: since:drop, target: fx-leak, range: [1, 0], window: 8 }   # gone 8 s after a drop
```

Reactions are targets named `fx-<name>-<reaction>`. The drawing reads them from
`useFrame().modulation` (or `frame.modulation` in `filter`); CSS reads every target as
`--mod-<target>` on the stage root, so `--mod-fx-leak-swell` is available to a theme too. A
target without any route is absent from `modulation`, so read it with a fallback
(`modulation['fx-leak-swell'] ?? 0`).

### Default routes

`routes` uses the keys of a `modulation:` route: `source` and `target` are required; `range`
(default `[0, 1]`), `curve` (`linear`), `smooth` (0 s), `window` (1 s) and `when` are optional.
Sources are the audio features `bass`, `mids`, `highs`, `rms` and `onset`; the timeline sources
`since:<kind>`, `until:<kind>` and `in:<section>`; and the tempo sources `beat` and `bar`. See
[effects](effects.md#strength-and-reactions) and the [theme contract](theme-plugin-contract.md)
for their meaning.

Setcast checks the routes when the project loads, under the package's name:

- Each target is `fx-<name>` or `fx-<name>-<reaction>`, so a package cannot change a theme's
  targets or another effect's reactions.
- No route sets `scope: play`. Effects read stage modulation; per-panel routes never reach them.

The routes of every effect in `effects:` follow the theme's patch and precede the project's
`modulation:`, in the order the effects apply. A project route on the same target replaces a
default one, and `range: [0, 0]` silences it.

### Drawing

The default export of `./setcast/browser` is an object with at least one of these members:

| member | type | drawn |
| --- | --- | --- |
| `filter` | `({ config, strength, frame }) => ReactNode` | an SVG filter over the frame, or over the art with `scope: art` |
| `Under` | React component, props `{ config, strength }` | over the art, below visualizers and credits |
| `Over` | React component, props `{ config, strength }` | over the whole scene, including branding |

`config` is the parsed `effects:` entry, `strength` is 0..1 as above, and `frame` is the
`RenderFrame`. Components read the frame with `useFrame()` and the other hooks of
`@setcast/core/react`. Setcast registers the drawing before the page mounts; the package never
calls `defineEffect` itself. `Under` or `Over` without `layers: true` in the definition is an
error.

**Filters.** Setcast calls `filter` on every frame where the effect's strength is above 0. It
returns SVG filter primitives (`feColorMatrix`, `feTurbulence`, `feDisplacementMap`, …) or `null`
when it filters nothing on this frame. Setcast wraps them in a `<filter>` element with
`filterUnits="objectBoundingBox"`, `x="0" y="0" width="1" height="1"`,
`primitiveUnits="userSpaceOnUse"` and `color-interpolation-filters="sRGB"`. The input is
`SourceGraphic`, coordinates are pixels of the filtered element (the composition for `scope:
frame`, the background for `scope: art`), and the last primitive's result is the output. The
filter element sits inside the stage, so a primitive's CSS properties can read theme variables,
for example `style: { floodColor: 'var(--accent)' }`. `filter` is called as a function, not
rendered as a component, so it cannot use hooks; give each element a `key` when you return a
list.

A `scope: frame` filter applies to a wrapper outside the stage, so it processes everything,
including layers of effects listed earlier or later. A `scope: art` filter applies to the
background after the theme's own filter on the art image. Setcast's base stylesheet applies it
to `.sc-bg` through the CSS variable `--fx-art-filter`; a custom theme that sets its own `filter`
on `.sc-bg` must end it with `var(--fx-art-filter,)`, or art-scoped filters have no effect there. Filters of several effects chain in list order.

**Layers.** Setcast renders each component inside
`<div class="sc-fx sc-fx-<name>" data-layer="under|over" style="--fx-strength: …">`. The base
stylesheet makes that root `position: absolute; inset: 0; overflow: hidden; pointer-events: none`
and every direct child `position: absolute`; direct children of an `over` root also get
`z-index: 5`, above branding. Give each child `inset: 0` or an explicit box. The root forms no
stacking context, so a child's `mix-blend-mode` blends with the scene below. The stage root
carries `data-effects="leak grain"`, so a theme can adapt to an active effect.

Layers unmount whenever the strength reaches 0, and live output can mount a scene twice during a
transition. Keep no state in components: derive everything from the frame.

**Media.** Draw declared media with `Img`, `Video` or `useAsset` from `@setcast/core/react`.
Hold the frame for any other asynchronous work with `useHoldUntil(label, load)`, so no frame is
captured before it finishes.

### Styling with CSS variables

A package cannot ship a stylesheet. Layers style themselves with inline styles and read CSS
variables with fallbacks, such as `var(--fx-leak-ink, #ff8a3d)`. Themes and a project's `css:`
set those variables under `.sc-fx-<name>`, on the stage root, or under a theme class such as
`.theme-pirate .sc-fx-leak`. Give child elements class names of the form `sc-fx-<name>-<part>` so
users can target them. Document every variable with its default.

### Public helpers

From `@setcast/core`:

| name | purpose |
| --- | --- |
| `effectSchema(name, defaultAmount, shape)` | object schema with `name`, `amount` (0..1, default `defaultAmount`) and `shape`; unknown keys are listed with the keys the effect takes |
| `numberSetting(key, min, max)` | a number from `min` to `max` with one message naming `key`; chain `.default(value)` |
| `wholeNumberSetting(key, min, max)` | the same for whole numbers |
| `EffectScopeSchema` | `frame` or `art`, default `frame` |
| `hash(...values)` | an unsigned 32-bit hash of whole numbers |
| `random(...values)` | a number in [0, 1) from whole numbers |
| `randomInt(low, high, ...values)` | a whole number in [low, high] from whole numbers |
| `travelAt(travel, seconds)` | the set's accumulated `{ bass, high }` energy at a moment, for `travel: true` |
| types `EffectPlugin`, `EffectDefinition`, `SetcastPlugin`, `EffectConfig` | for TypeScript authors |

From `@setcast/core/react`:

| name | purpose |
| --- | --- |
| `useFrame()`, `useTime()`, `useAudioFeatures()`, `useAudioHistory(seconds, count)`, `useMixState()`, `useModulation()`, `useComposition()` | the frame's inputs |
| `Img`, `Video`, `useAsset(src)`, `useHoldUntil(label, load)`, `useHoldWhile(label, waiting)` | media and readiness |
| types `EffectDrawing`, `EffectFrame`, `EffectLayers`, `RenderFrame` | for TypeScript authors |

Seed randomness with whole numbers derived from frame time, never `Math.random`. Inside a layer
component:

```js
import { randomInt } from '@setcast/core';
import { useFrame } from '@setcast/core/react';

function Sparks({ config }) {
  const { timeSeconds, composition } = useFrame();
  const slot = Math.floor(timeSeconds * 8); // a new pattern 8 times a second
  const x = randomInt(0, composition.width - 1, config.seed ?? 1, slot, 17);
  // …
}
```

The last arguments are any whole numbers that tell the draws apart: here a seed from the config,
the time slot and a constant for this particular draw.

### Rules

The built-in effects follow these rules; a package must too, for the reasons given.

- **Readable credits.** Distortion and color shifts reach text only in short bursts or at a
  capped strength. Credits, the tracklist and branding are what viewers came for. Use `scope: art`
  for treatments that would smear type.
- **Flashes.** Bursts start at most twice in any second, flickers stay under three per second, and
  no burst steps luminance by 10% or more. Faster or larger flashes are uncomfortable and can
  trigger photosensitive seizures. A change that does not repeat, such as a drop, may change the
  picture by a bounded step.
- **Patterns.** Regular full-frame patterns (stripes, dots, scanlines) are fine-pitched, low in
  contrast, or both. Periods around 10–20 px at 1080p cause visual strain.
- **Compression.** Noise steps at most 12 times a second and stays coarse and low in amplitude.
  Fine noise that changes every frame is what video encoders compress worst; it bloats the file
  and turns to blocks after YouTube re-encodes it.
- **Light backgrounds.** Inks and blend modes are CSS variables, so a theme with a light
  background can choose a dark ink and `multiply`.
- **Portrait.** The effect holds at 9:16. Size things from `composition.width` and `height`, or
  the shorter side.
- **Whole pixels.** Anything that moves, moves by whole pixels, so every export worker paints the
  same frame.
- **Determinism.** Every value derives from the `RenderFrame` and the config: no state across
  frames, no `Math.random`, no CSS animations or transitions, no timers, no reading DOM pixels.
  Exports render frames out of order and in parallel workers, and a still must equal the same
  frame in playback.

### Transparent output

With `output.transparent`, Setcast omits every effect's layers and prints a warning, because a
full-frame layer would replace the foreground's alpha. Filters still apply. A filter that moves or
blurs pixels changes the alpha of edges, and one that combines channels can raise the alpha of
translucent pixels.

### Live output

Effect packages work in `setcast live`. List every package that a recalled scene needs in the
root `live.yaml`'s `plugins:`, because the session bundles its plugins once at startup. Timeline
sources (`since:drop`, `in:breakdown`, …) rest in live output, because a live session has no
annotations; audio and tempo sources react. `project.travel` is null live, and `project.mix` is
null. Live `intensity` scales the audio features every route reads, and brightness and blackout
cover effects.

### Limits

- One effect per package; no packs.
- Each effect appears once in `effects:`, because its strength and reactions are shared targets.
- No package stylesheet; style layers inline and expose CSS variables.
- `filter` is a function, not a component, and cannot use hooks.
- No state across frames, `Math.random`, CSS animation or reads of DOM pixels.
- Media fields are top-level strings; nested fields and lists of files are not tracked.

### Verification in Setcast

`vp run package-smoke` packs and installs `scripts/fixtures/setcast-fx-fixture`, a test effect with
a layer, a filter, a default route and a media field, and this page's leak. It checks validation,
schemas, export pixels, a project re-route, cache and resume, mixed plugin sets in one render
session, preview seeks, the players and their effect toggles, live output, saved scenes and the
optional Remotion exporter. To compare export workers frame by frame for an effect package, run
this from the Setcast clone, with the package directory after `--plugin` and a directory that does
not exist yet after `--out`:

```sh
node packages/renderer-browser/bench/worker-frames.ts --plugin examples/setcast-fx-leak --effects '[{"name":"leak"}]' --out /tmp/leak-frames
```
