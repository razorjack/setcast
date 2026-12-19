# Choose a theme

These are the 15 built-in themes at **0:33.7** in the [demo](../examples/demo/setcast.yaml).
Two tracks are playing just after a shared drop. Each theme uses the same audio, art and
credits. Open a still to see the lettering and layout at full size.

| | | |
| --- | --- | --- |
| [![Frosted panels, rust accents and a thin spectrum](assets/themes/demo-sterile-tech.jpg)](assets/themes/demo-sterile-tech.jpg)<br>`sterile-tech` | [![Torn spectrum and pasted type on a pink photocopy](assets/themes/demo-pirate.jpg)](assets/themes/demo-pirate.jpg)<br>`pirate` | [![Amber waveform trails over lime credits](assets/themes/demo-long-exposure.jpg)](assets/themes/demo-long-exposure.jpg)<br>`long-exposure` |
| [![Spectrum history in graphite on graph paper](assets/themes/demo-relief.jpg)](assets/themes/demo-relief.jpg)<br>`relief` | [![A cobalt orb and chrome lettering](assets/themes/demo-quicksilver.jpg)](assets/themes/demo-quicksilver.jpg)<br>`quicksilver` | [![A strip of cyan glass crossing a dial](assets/themes/demo-escapement.jpg)](assets/themes/demo-escapement.jpg)<br>`escapement` |
| [![Rose glass and warm lights that follow the bass](assets/themes/demo-afterhours.jpg)](assets/themes/demo-afterhours.jpg)<br>`afterhours` | [![Yellow stencil type, hazard stripes and three meters](assets/themes/demo-bunker.jpg)](assets/themes/demo-bunker.jpg)<br>`bunker` | [![Large serif headlines in the quiet part of the art](assets/themes/demo-masthead.jpg)](assets/themes/demo-masthead.jpg)<br>`masthead` |
| [![A framed print, italic caption and tracklist](assets/themes/demo-passe-partout.jpg)](assets/themes/demo-passe-partout.jpg)<br>`passe-partout` | [![Film titles and a tracklist in the lower matte](assets/themes/demo-anamorphic.jpg)](assets/themes/demo-anamorphic.jpg)<br>`anamorphic` | [![A spectrogram exposes the image between film edges](assets/themes/demo-darkroom.jpg)](assets/themes/demo-darkroom.jpg)<br>`darkroom` |
| [![Split traces, colored tears and offset type](assets/themes/demo-interference.jpg)](assets/themes/demo-interference.jpg)<br>`interference` | [![Pulses of gold and cyan along image contours](assets/themes/demo-mycelium.jpg)](assets/themes/demo-mycelium.jpg)<br>`mycelium` | [![Beams of light drawn from the brightest highlights](assets/themes/demo-spill.jpg)](assets/themes/demo-spill.jpg)<br>`spill` |

### See the themes in motion

[![Watch the original Setcast theme showcase on YouTube](assets/setcast-themes-video.jpg)](https://youtu.be/Sm0AdiVEKpo)

The [five-minute showcase](https://youtu.be/Sm0AdiVEKpo) follows one mix through the
original 16 themes. The gallery above shows the current selection.

## Try them on your mix

```sh
setcast still my-set --at 0:25 --theme all --out out/look.jpg
setcast play my-set --theme pirate
```

The first command writes `out/look-pirate.jpg` and one file for each other compatible theme,
including [package themes](theme-plugins.md). Use the second to see how the picture moves.
To keep a choice, put `theme: pirate` in `setcast.yaml` or `live.yaml`.

A theme supplies its own visualizers, effects, tracklist preferences and modulation routes.
Omit `visualizer` and `effects` to keep those defaults. Setting either replaces the entire
list. An empty list turns that part off. To add a layer, start from the resolved settings.

```sh
setcast inspect my-set --appearance --theme relief
```

Paste the settings you want to keep into the project and append to the relevant list.
The output includes the panel and tracklist. It leaves out the theme name and modulation,
so inherited reactions can still follow future theme changes.

## Match the background to the theme

Try Masthead for a picture with space around its subject, Passe-partout for a square sleeve,
or Afterhours for a street scene with bright lamps. Mycelium traces contours and Spill casts
light from highlights. Both require a still image, including any per-play replacements.

```yaml
theme: mycelium
background: assets/forest.jpg
backgroundFit: cover
tracklist: true
```

`backgroundFit: cover` crops to fill the frame. `contain` keeps the entire still over a blurred
copy. The default `auto` switches to contain when a crop would lose more than 30% of the image.
A play can set its own `background`. The first focused play determines which art is visible.

For motion, use a looping video such as `assets/loop.mp4`. The soundtrack still comes from
the mix. Image measurements and photo lighting need a still. For repeatable Quicksilver
exports on [Linux and Windows](rendering-and-live-roadmap.md#r2-platform-coverage), use still art.

## Choose where credits appear

By default, a playlist panel stays for 14 seconds and fades for 1.2 seconds. DJ mode keeps
a panel while the play contributes unless the tracklist can take over. Set
`panel: { dwell: 0 }` to keep credits up or `panel: false` to remove the panels.

A tracklist replaces the next-track card. Anamorphic, Escapement, Passe-partout and Darkroom
include one by default. `tracklist: false` hides it. `tracklist: true` enables it. The default window includes two listings on either side. Override
the theme's counts individually, for example `tracklist: { before: 4, after: 0 }` to keep
upcoming titles a surprise.

The list moves when a listing comes due. A row lights up whenever its play is audible,
including a tease before the listing. Several rows can light up together. Unlisted loops
have no row, so keep panels enabled if they need credit. See the [tracklist contract](theme-plugin-contract.md#tracklist).

## Make a small CSS change

Add a file beside the YAML and name it with `css`. This example makes the title glow
with energy between 40 and 90 Hz.

```yaml
css: overrides.css
modulation:
  - { source: band:40-90, target: kick, smooth: 0.05 }
```

```css
.sc-title {
  text-shadow: 0 0 calc(var(--mod-kick, 0) * 24px) var(--accent);
}
```

The project stylesheet loads last. For a subtle change, try `.setcast { --bg-correction: 0; }`
to turn off exposure correction. For a moving background, a [modulation route](modulation.md)
rises and falls with each kick, while `rotate: calc(var(--travel-bass) * 1deg)` accumulates
rotation over the mix. Travel needs whole-set analysis and applies to recorded projects.

Use `theme: ./theme.css` for a standalone stylesheet. Copy any fonts or textures its
`url()` references need. For a reusable variation, [extend a theme](theme-plugins.md).
See the [CSS reference](theme-plugin-contract.md), [visualizers](visualizers.md),
[effects](effects.md) and [branding](branding.md) for the other layers.
