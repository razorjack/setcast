# Effects

An effect is a whole-frame treatment that sets the mood of a set on top of any theme: film grain,
a color grade, a CRT, club haze, digital glitches, a VHS tape or a weak broadcast signal. Each is a
complete look with one `amount` (0..1) and a few parameters. Effects respond to the music and the
mix timeline through modulation routes that `modulation:` can re-route or silence.

```yaml
effects:
  - name: vhs
    amount: 0.6
  - name: grain
```

`effects:` takes one block or a list, applied in order; `[]` applies none. Each effect appears
once, because its strength and reactions are the shared `fx-<name>` targets. Order applies within
each mechanism (see Mechanisms): filters chain in list order and layers stack in list order. A
frame filter wraps the whole stage from outside, so it processes every layer wherever the list
places it: `[grade, grain]` and `[grain, grade]` both grade the grain. Without the key, a
project applies the effects its theme names (`Theme.effects`); a project's key replaces the
theme's list wholesale. Darkroom is the only built-in theme with a default, `grain` at amount
0.4: grain belongs to a darkroom print. Errors name the entry, such as `effects[1].amount`. `live.yaml` takes the
same key, and effects belong to a scene's appearance: recorded `scenes:`, saved scenes, live pads
and journal snapshots carry them like the theme. `setcast schema effect` prints the input schema.

`setcast play` and the browser preview switch effects on and off while you watch, without writing
to `setcast.yaml` (see [browser playback](browser-playback.md) and
[independent preview](independent-preview.md)). An effect the project configures keeps its
parameters; any other turns on with the defaults below.

## Effects from packages

A plugin package, a directory in the project or an installed npm package, can add effects. List
the package in `plugins:` and use its effects in `effects:` like built-ins:

```yaml
plugins: [./plugins/leak]
effects:
  - name: leak
    warmth: 0.8
```

A package effect has the same `amount`, `fx-<name>` targets, default routes, layers, filters,
`scope` and toggles as the built-ins below, and may bring a stylesheet that the theme can
override; its own README lists its settings, classes and CSS variables.
[Effect packages](effect-plugins.md) has a tutorial that builds one and the full contract.

## Strength and reactions

An effect's strength on a frame is `amount` times the modulation target `fx-<name>`, clamped to
0..1. No route writes `fx-<name>` by default, so the strength is `amount`. A route on it fades an
effect with the music or the timeline:

```yaml
modulation:
  - { source: since:drop, target: fx-vhs, range: [1, 0], window: 8 }   # off at a drop, back to full over 8 s
```

Each effect's built-in reactions are default routes on documented targets (`fx-<name>-<reaction>`,
listed below). They follow the theme's patch and precede the project's routes, so a project route
on the same target replaces one. A route with `range: [0, 0]` silences a reaction. The
`in:<section>` source, added for effects but usable anywhere, is 1 while a section is current: it
climbs over `window` seconds after the section starts and drops to 0 when another begins. Any
route source works on an effect target, including a band (`band:40-90`), your own annotation
kinds (`since:vj:strobe`, `in:vj:wash`) and a live control (`control:1`, see
[Driving an effect from a knob](#driving-an-effect-from-a-knob)); [modulation](modulation.md) lists
them all. When an effect samples a route at an earlier moment, as glitch and signal do, a
namespaced kind is read with the mix of that moment and a band with the audio of that moment. A
control is read at the level of the frame being drawn, live and in a replay alike, because a live
session keeps no history of controls.

Live performance `intensity` scales the audio features that every route reads, so it scales the
audio reactions of effects as it scales visualizers. It does not scale `amount` or live controls. Brightness and
blackout cover effects, because the dimmer sits above them. Journal replay reproduces live
effects: they are part of the scene snapshot, and timeline reactions rest in live mode like any
timeline route.

## Driving an effect from a knob

A [live control](live-performance.md#live-controls) lets the operator of `setcast live` set an
effect's strength or one of its reactions from a slider or a MIDI controller. This setup puts the
strength of vhs on a knob and switches glitch on and off with a pad. Save it as `live.yaml` in an
empty directory:

```yaml
title: Knob check
effects:
  - name: vhs
    amount: 1
  - name: glitch
    amount: 1
modulation:
  - { source: control:1, target: fx-vhs }
  - { source: control:2, target: fx-glitch }
performance:
  controls: [0.5]
midi:
  name: Effect knobs
  mapping:
    cc:1:21: control-1
    note:1:48: control-2
```

Check it with `setcast validate --live <directory>`, then run `setcast live <directory>` and start
input. Each route writes an effect's strength target, so the strength of vhs is its `amount` times
control 1 and the strength of glitch is its `amount` times control 2. `performance.controls`
starts control 1 at 0.5 and leaves control 2 at 0, so the output opens with the tape at half
strength and no glitch.

Under **Intensity** and **Brightness** the operator panel shows **Control 1 · fx-vhs** at 50% and
**Control 2 · fx-glitch** at 0%. Dragging Control 1 to 0% takes the tape away, and 100% gives the
full effect. Raising Control 2 switches glitch on: its default `fx-glitch-trigger` route fires
bursts on the music's onsets. The level scales how hard a burst hits and also which onsets fire,
so changing it changes the pattern of bursts, not only their strength; a higher level does not
always give more bursts, because a burst starts only after two slots that did not fire.

Route a control to an effect's strength or to a reaction that scales an amount. Glitch's
`fx-glitch-trigger` is a poor target for a control: a slot fires when the trigger beats a seeded
threshold, and a burst starts only after two slots that did not fire. Glitch reads the control at
the level of the frame being drawn for every slot it samples, so with glitch at full strength
(`amount: 1` and `fx-glitch` at 1) a control held at 1 fires every slot and starts no burst at
all. For the same reason, a control that changes the trigger or the strength reclassifies the
slots glitch already passed: lowering the level can turn a slot that started a burst into a quiet
one, so a new burst can start less than 0.6 s after the previous one.

The `midi:` block maps both controls on channel 1. Open **MIDI controls**, choose **Connect MIDI**
and select the controller. CC 21, a knob, sets control 1 and moves its slider. Note 48, a pad,
toggles control 2: the first press sets it to 1 and switches glitch on, the next sets it to 0. Your
controller's numbers likely differ: choose `control-1` or `control-2` under **Control** and press
**Learn MIDI**, then move the knob or press the pad. A supplied mapping replaces the default one, so
add the defaults from [live performance](live-performance.md#midi) to keep intensity, brightness,
blackout and the scene pads on the controller.

The control levels enter the session journal with the other performance changes, and
`setcast replay` writes them into `automation:`, so the replay renders the same strengths.

## Mechanisms

Effects draw in two ways:

- **Layers**: elements inside the stage, under `.sc-fx.sc-fx-<name>`. `data-layer='under'`
  layers sit over the art and below visualizers and credits; `data-layer='over'` layers sit over
  the whole scene at `z-index: 5`, above branding (4). The root carries `--fx-strength` (0..1).
  It forms no stacking context, so each layer's `mix-blend-mode` blends with the scene.
- **Filters**: an SVG filter per effect and frame. A `scope: frame` filter applies to a wrapper
  outside `.setcast` (`.sc-fx-frame`), so no theme selector, container query or containing block
  changes. A `scope: art` filter applies to `.sc-bg` through `--fx-art-filter`. It applies after
  the theme's own filter on `.sc-bg-img`, so bristol's two inks are graded or glitched as printed.
  A theme whose `.sc-bg` rule sets its own `filter` appends `var(--fx-art-filter,)`; no built-in
  theme does. While an art-scoped effect is configured, `.sc-bg` always has a filter (an
  identity filter between bursts), so the stacking of the art's own layers never changes between
  frames. The filter elements sit inside the stage (`.sc-fx-filters`), so their CSS properties
  such as `flood-color` read theme variables.

The stage root carries `data-effects="vhs grain"` with the configured effect names, so a theme can
adapt to an active effect: `.theme-x[data-effects~='vhs'] .sc-title { … }`.

Every value derives from the `RenderFrame`: frame time, audio, mix state and modulation. There is
no CSS animation, `Math.random` or state across frames. Randomness is an integer hash of a time
slot and a salt (`hash`, `random` in `@setcast/core`). Noise textures are drawn once per document
from those hashes into exact canvas pixels, held through the renderer's readiness, and moved by
whole pixels. A still therefore equals the same frame in playback, and every render tab draws
identical pixels.

Layers are omitted on a transparent output (`output.transparent`), with a loading warning,
because a full-frame layer would replace the foreground's alpha. Filters still apply to the
foreground and keep fully transparent pixels clear, except where they move or soften it. The
channel split of glitch, vhs and signal raises the alpha of partly transparent pixels, such as a
translucent panel, because it recombines the separated channels by screening them. Effects work in `setcast live`; whole-set inputs such as `--travel-*` are absent there,
so effects that use them fall back to time.

## Rules every effect follows

- Credits, tracklist and branding stay readable. Distortion and chroma shift reach text only in
  short bursts or at a capped strength; `scope: art` keeps a filter off the text entirely.
- Regular patterns (scanlines, masks, herringbone) are fine-pitched, low in contrast, or both.
- Noise steps at most 12 times a second where it can, and stays coarse and low in amplitude, so
  H.264 and YouTube's re-encode keep it.
- Bursts start at most twice in any second and flickers stay under 3 per second; no burst steps
  luminance by 10% or more. A change that does not repeat, such as signal locking at a drop,
  changes the picture by a bounded step.
- Ink and blend are CSS variables, so a light-ground theme sets a dark ink.
- Every effect holds at 9:16, and motion is in whole pixels.

## grain

Film emulsion: grain, sparse dust and scratches, and an exposure that flickers with the bass; dust
and scratches increase through a breakdown. The grain is soft clumps of smooth noise rather than
independent pixels, and a new pattern appears 8 times a second. Both keep it cheap to encode: on a
10 s 1080p slice at CRF 18 it adds 86% to the flat demo art (5.0 MB to 9.3 MB) and 42% over a
photograph (12 MB to 17 MB), and it survives a 4 Mbit/s re-encode as texture. Hard per-pixel noise
stepping 12 times a second had added 180% on the demo.

| key       | default | meaning                                               |
| --------- | ------- | ----------------------------------------------------- |
| `amount`  | 0.5     | strength                                              |
| `size`    | 1       | grain size, 0.5 to 3, as a multiple of a 1080p grain  |
| `dust`    | 0.5     | dust and scratch density, 0 to 1                      |
| `flicker` | 0.5     | exposure flicker depth, 0 to 1 (at most 4% luminance) |

| target             | default route                     | effect                       |
| ------------------ | --------------------------------- | ---------------------------- |
| `fx-grain-flicker` | `bass`, `smooth: 0.1`             | brightens the exposure       |
| `fx-grain-wear`    | `in:breakdown`, `window: 8`       | more dust and scratches      |

CSS: `--fx-grain-ink` (`#fff`), `--fx-grain-blend` (`overlay`), `--fx-grain-opacity` (0.35).
Elements: `.sc-fx-grain-grain`, `.sc-fx-grain-dust`, `.sc-fx-grain-scratch`,
`.sc-fx-grain-flicker`. A light-ground theme sets a dark ink and `multiply`.

## grade

Color grades as named looks, the cheapest filter and the largest mood change for its cost. The
graded picture is mixed with the original by the strength. It desaturates through a breakdown and
snaps back at the drop with a little extra contrast and color.

| key      | default  | meaning                                                         |
| -------- | -------- | --------------------------------------------------------------- |
| `amount` | 0.7      | how much of the grade                                           |
| `look`   | `bleach` | `bleach`, `cross`, `mono`, `night`, `warm` or `cold`            |
| `scope`  | `frame`  | `frame`, or `art` to grade the art and leave the theme's colors |

Looks: `bleach` is bleach bypass (thin color, hard contrast); `cross` is cross-processed slide
film (yellow-green highlights, cyan shadows); `mono` is monochrome printed in `--fx-grade-tint`;
`night` is green night vision; `warm` and `cold` shift the light.

| target           | default route                              | effect                                      |
| ---------------- | ------------------------------------------ | ------------------------------------------- |
| `fx-grade-fade`  | `in:breakdown`, `window: 4`                | desaturates, at most 75%                    |
| `fx-grade-punch` | `since:drop`, `window: 1.5`, `curve: pow2` | contrast +15% and saturation +25%, decaying |

CSS: `--fx-grade-tint` (`#e8dcc6`), the paper color of `look: mono`. The filter has no layers.

## crt

A tube screen: scanlines, an aperture grille, the curved glass's vignette and rounded corners, a
soft refresh band rolling down every 7 s, and a phosphor glow that swells with the bass. The pitch
rounds to whole pixels (3 px at 1080p by default, also in portrait, which uses the short side), far
below the 10–20 px periods that strain the eye. The grille is 1 px stripes at low contrast; it is
static, so it costs the encoder little.

| key      | default | meaning                                                    |
| -------- | ------- | ---------------------------------------------------------- |
| `amount` | 0.6     | strength                                                   |
| `lines`  | 360     | scanlines across the short side, 120 to 1080 (pitch ≥ 2 px) |
| `mask`   | `true`  | draws the red, green and blue aperture grille              |

| target        | default route         | effect                  |
| ------------- | --------------------- | ----------------------- |
| `fx-crt-glow` | `bass`, `smooth: 0.2` | a brighter phosphor glow |

CSS: `--fx-crt-line` (`#000`), `--fx-crt-scanline-opacity` (0.4), `--fx-crt-mask-opacity` (0.3),
`--fx-crt-refresh-opacity` (0.12), `--fx-crt-bezel` (`#050505`). Elements:
`.sc-fx-crt-scanlines`, `.sc-fx-crt-mask`, `.sc-fx-crt-refresh`, `.sc-fx-crt-glass`. The glow is
a frame filter (a blur added to the picture).

## haze

Club smoke over the art and under the visualizers and credits: two soft banks drifting in
different directions. They move with the music's accumulated energy (`project.travel`, the same
sums as `--travel-bass` and `--travel-high`), so the smoke surges through loud passages and idles
in quiet ones without swinging back on each kick, plus a slow drift of its own. A project with
haze reads the whole set before rendering, like a project whose CSS reads `--travel-*`. Live
output has no whole-set travel, so the smoke drifts by time; a replay of the session journal
over the master drifts with the music instead, so its smoke does not match the live output frame
for frame. The light catches it after a drop.

| key      | default | meaning                                                     |
| -------- | ------- | ----------------------------------------------------------- |
| `amount` | 0.5     | strength                                                    |
| `drift`  | 1       | how far the music carries the smoke, 0 to 3; 0 holds it still |

| target            | default route                              | effect                                |
| ----------------- | ------------------------------------------ | ------------------------------------- |
| `fx-haze-density` | `rms`, `smooth: 2`, `range: [0.6, 1]`      | thicker smoke in loud passages        |
| `fx-haze-glow`    | `since:drop`, `window: 4`, `curve: pow2`   | lit in the accent color after a drop  |

CSS: `--fx-haze-color` (`#c9d2dc`), `--fx-haze-light` (`var(--accent)`), `--fx-haze-blend`
(`screen`), `--fx-haze-opacity` (0.32). Elements: `.sc-fx-haze-air`, `.sc-fx-haze-bank`. Light-ground
themes set a grey color and `multiply`.

## glitch

Digital breakup in short bursts, never a constant state: bands of rows shifted by whole pixels,
the red and blue channels split, and in half the bursts one band posterized to a few levels. A
burst holds one pattern for its whole length; between bursts there is no filter at all, so glitch
costs nothing most of the time.

A drop starts a 0.2 s burst at once and a play entrance a 0.13 s one. Onset bursts sit on a grid
of 0.2 s slots: the `fx-glitch-trigger` route is sampled at each slot's start (`modulationAt`),
fires when it beats a seeded threshold, and starts a 0.1 s burst only after two quiet slots. The
route and the strength are evaluated with the mix as it stood at the slot's start. Every burst, whatever started it,
starts at least 0.6 s after the one before, so no second holds more than two: a drop or entrance
within 0.6 s of an earlier one starts none, and no onset burst starts within 0.6 s of either. Bursts move and split the picture; they add no light.

| key      | default                     | meaning                                         |
| -------- | --------------------------- | ----------------------------------------------- |
| `amount` | 0.6                         | how often onsets fire and how hard bursts hit   |
| `on`     | `[drop, entrance, onset]`   | what starts a burst                             |
| `seed`   | 1                           | picks the patterns and which onsets fire        |
| `scope`  | `frame`                     | `frame`, or `art` to keep the bursts off the type |

| target              | default route | effect                                                     |
| ------------------- | ------------- | ---------------------------------------------------------- |
| `fx-glitch-trigger` | `onset`       | sampled at each slot's start; a higher value fires more often |

Drops and entrances are read from the mix state directly, because no route source describes a
play entrance; `on:` turns them off. The effect has no layers and no CSS variables.

## vhs

A worn tape. The baseline is chroma bleeding to the right of the picture, a slight softness, a
torn head-switching band along the bottom edge with its noise, and thin oxide dropouts. A `rewind`
annotation rolls the picture twice through the frame, with the black blanking bar and noise
tracking bars; a breakdown lets a tracking band climb the frame while the color fades; a drop
snaps the picture clean and the wear returns over 2.5 s. Tape noise changes 12 times a second.
Rewinds and breakdowns reach their full size at strength 0.5 and shrink below it; there the
rewind's rolling picture shows as a fainter copy over the steady one, so a change of strength
never moves the picture by a jump.

| key      | default | meaning                                                  |
| -------- | ------- | -------------------------------------------------------- |
| `amount` | 0.6     | baseline wear                                            |
| `scope`  | `frame` | `frame`, or `art` to keep bleed and tearing off the type |

| target          | default route                              | effect                                     |
| --------------- | ------------------------------------------ | ------------------------------------------ |
| `fx-vhs-rewind` | `since:rewind`, `window: 1.6`              | the roll and tracking bars of a rewind     |
| `fx-vhs-drift`  | `in:breakdown`, `window: 6`                | tracking drifts, color fades               |
| `fx-vhs-clean`  | `since:drop`, `window: 2.5`, `curve: pow2` | clears the wear and drift, then lets it back |

At `scope: frame` the baseline bleed stays 1–3 px at 1080p, so credits stay readable; the roll is
a 1.6 s burst. CSS: `--fx-vhs-noise-blend` (`screen`), `--fx-vhs-dropout` (`#fff`). Elements:
`.sc-fx-vhs-head`, `.sc-fx-vhs-dropout`, `.sc-fx-vhs-tracking`.

## signal

Analog broadcast interference with one main parameter, `signal`: 1 is a clean picture and 0 is
snow. The signal weakens through a breakdown and locks at the drop, easing clean over 0.3 s; `amount` scales how much of
the weakness shows. As the signal weakens: a faint ghost of the picture to the right, a smear,
the color draining, hum bars climbing (darker with the bass), a fine herringbone moiré, torn rows,
and below 0.45 strength the picture loses vertical hold: a picture rolling at a steady 0.3 frame
heights a second fades in over the steady one, fully at 0.25, and fades out as the signal returns. Snow appears below 0.7
strength. At 0, snow veils at most 40% of the picture and hum bars darken at most a quarter, so
credits stay readable and the lock at a drop changes the picture by a bounded step. Snow and tearing change 15 times a second.

| key      | default | meaning                                                   |
| -------- | ------- | --------------------------------------------------------- |
| `amount` | 1       | how much of the weakness shows                            |
| `signal` | 0.7     | signal strength between breakdown and drop, 0 to 1        |
| `scope`  | `frame` | `frame`, or `art` to keep ghost, tearing and roll off the type |

| target           | default route               | effect                                    |
| ---------------- | --------------------------- | ----------------------------------------- |
| `fx-signal-fade` | `in:breakdown`, `window: 8` | weakens the signal by up to half          |
| `fx-signal-lock` | `since:drop`, `window: 4`   | locks it clean at the drop, easing back; the effect averages it over 0.3 s |
| `fx-signal-hum`  | `bass`, `smooth: 0.2`       | darker hum bars                           |

The herringbone's stripes are 4 px apart at 1080p with 7% contrast, below the band that strains
the eye. CSS: `--fx-signal-hum` (`rgb(0 0 0 / 0.5)`), `--fx-signal-herringbone-contrast` (0.07),
`--fx-signal-blend` (`screen`), `--fx-signal-snow-level` (0.75). Elements: `.sc-fx-signal-hum`,
`.sc-fx-signal-herringbone`, `.sc-fx-signal-snow`.

## Cost

Full-frame SVG filters are cheap in the browser exporter, unlike a full-frame `backdrop-filter`
(see AGENTS.md). Measured on an M1 Pro with the browser exporter at the default concurrency: a
10 s 1080p30 slice of the demo over its drop, sterile-tech, each effect at its default settings,
the median of three runs. The machine carried other load, so differences below about 10% are
noise.

| effects                 | render (s) | output (MB) |
| ----------------------- | ---------- | ----------- |
| none                    | 8.1        | 5.0         |
| `grain`                 | 8.8        | 9.3         |
| `grade`                 | 7.0        | 3.6         |
| `crt`                   | 9.9        | 4.1         |
| `crt`, `mask: false`    | 9.5        | 3.9         |
| `haze`                  | 8.0        | 6.5         |
| `glitch`                | 7.5        | 5.2         |
| `vhs`                   | 7.3        | 7.2         |
| `signal`                | 8.0        | 6.4         |
| `grade`, `vhs`, `grain` | 8.2        | 9.6         |

`crt` costs most, about 20%: its glow blurs the whole frame. The Remotion exporter showed the same
order (none 11.9–13.9 s, the three-effect stack 13.6–14.2 s, `crt` 14.2–15.0 s over two runs).

Grain costs bitrate, not render time: noise that changes eight times a second is what an encoder
compresses worst. At the default CRF it made the demo slice 1.86 times larger, because the demo's
flat, nearly black art compresses very well, and a slice over real art (packard-plant) 1.39 times
larger (12.2 MB to 17.0 MB). A lower `amount`, a larger `size` or a bitrate cap reduce it.

A frame filter on `.sc-fx-frame` does not become the backdrop root of the panels inside it:
sterile-tech's panels keep their `backdrop-filter` blur under every effect.
