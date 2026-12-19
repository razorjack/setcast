# Visualizers

A visualizer draws one layer of the scene. Omit `visualizer:` to use the theme's selection.
Use a block for one drawing, a list for several in order or `[]` for none. This pair puts
a stereo trace inside a stationary spectrum ring.

```yaml
visualizer:
  - { name: radial, bars: 48, spin: 0 }
  - { name: vectorscope, trail: 6 }
```

Start with `setcast inspect my-set --appearance` to see your existing layers. For exact
bounds and defaults run `setcast schema visualizer`. A block without `name` selects
`spectrum`. An [overlay](visualizer-plugins.md#overlays) uses the same key.

## Spectrum, level and stereo

| Name | Drawing | Defaults |
| --- | --- | --- |
| `spectrum` | Mirrored bars with bass in the center | `style: bars`, `bars: 48`, `gain: 1`, `floor: 0.02`, `gap: 0.5`, `segments: 0`, `peak: 0`, `fill: theme` |
| `radial` | Spectrum around a ring | `style: bars`, `bars: 40`, `radius: 0.3`, `length: 0.18`, `gain: 1`, `floor: 0.03`, `spin: 2`, `fill: theme` |
| `meters` | One level meter per band | `bands: [bass, mids, highs, rms]`, `gain: 1`, `floor: 0`, `segments: 16`, `peak: 0` |
| `oscilloscope` | A waveform across the frame | `gain: 1`, `trail: 0` |
| `vectorscope` | Stereo width inside a circle | `gain: 1`, `trail: 0` |

Use `gain` to scale the response and `floor` to leave a baseline in silence.
`style: line` joins the spectrum or ring into a trace. `spin` is degrees per second.
`segments` divides a bar into cells. `peak` holds a high-water mark for up to four seconds
before it falls. Meters also accept `onset`.

Each scope draws 1/30 second of audio. `trail: 6` draws the previous six traces behind it
(up to 12). The theme supplies their strokes. A mono signal gives a vertical vectorscope
trace, as in the demo. Try stereo music before adjusting gain.

## History and the whole mix

| Name | Drawing | Defaults |
| --- | --- | --- |
| `spectrogram` | Spectrum history scrolling left, bass at the bottom | `seconds: 4`, `gain: 1`, `fill: theme` |
| `ridgeline` | Lines of spectrum history rising from the bottom | `lines: 44`, `seconds: 6`, `gain: 1`, `relief: 0.5`, `spread: 0.7`, `fill: theme` |
| `overview` | The whole set, with a playhead, listings and annotation marks | No other settings |

History extends up to eight seconds. Ridgeline raises lines over bright areas of the picture.
`relief` controls that displacement from 0 to 1. `spread` sets the fraction of the width the
spectrum occupies. The overview reads the master before rendering. Live input has no known
end, so Setcast omits it with a warning.

## Light and artwork

| Name | Drawing | Defaults |
| --- | --- | --- |
| `bloom` | Halos over lights in the picture | `bands: [bass, highs]`, `gain: 1`, `lights: 0.05`, `radius: 0.015`, `smooth: 0.1` |
| `mycelium` | Pulses along contours | `gain: 1`, `x: 0.46`, `y: 0.45`, `travel: 0.32` |
| `spill` | Beams from bright highlights | `gain: 1`, `lights: 0.052` |

Bloom looks for pixels brighter than their surroundings. The first band lights neutral
highlights and the dominant hue. An optional second band lights the second hue. Video
and missing art give Bloom nothing to light. Spill and Mycelium require a still image.

Mycelium responds to waveform attacks. `travel` sets the bass pulse's journey in seconds
(0.05 to 2). The faster treble pulse takes 55% of that time. Move the origin with `x` and
`y` from 0 to 1 across and down the visible picture. A drop annotation alone cannot trigger it.

`fill: art` reveals the image through a spectrum, radial ring or spectrogram. On a
ridgeline it colors the lines from the picture. See [theme examples](themes.md).

## WebGL 2

Choose `field` for broad flowing contours, `tunnel` for moving rings and spokes or
`constellation` for drifting points linked in depth. They share explicit seeds, CSS tint,
resolution scaling and context recovery. See [GPU controls and defaults](gpu-visualizer.md)
and the [Field](../examples/live-field), [Tunnel](../examples/live-tunnel) and
[Constellation](../examples/live-constellation) presets.

## Styling hooks

Set `--radial-size` and `--vectorscope-size` on `.setcast` to keep the two centered.
The [base stylesheet](../packages/core/css/base.css) places each drawing. The theme can
override size, placement, stroke, color, masks and blend modes.

| Root | Elements and variables |
| --- | --- |
| `.sc-spectrum` | `.sc-spectrum-bars` and `.sc-spectrum-peaks` contain rectangles. Line mode draws `.sc-spectrum-line` over `.sc-spectrum-area`. Set `--spectrum-height`. |
| `.sc-radial` | A circle and lines, or `.sc-radial-line` with `.sc-radial-area`. Art layers use `.sc-radial-art` and `.sc-spectrum-art`. |
| `.sc-meters` | Each `.sc-meter[data-band]` has `--level`, optional `--peak`, a bar, label and optional peak marker. Set `--meters-top` and `--meters-height`. |
| `.sc-oscilloscope` and `.sc-vectorscope` | Each has a `-line`, optional `-trail` paths with `--age`, and an `-axis` or `-grid`. Use `--oscilloscope-height` and `--oscilloscope-bottom`. |
| `.sc-spectrogram` | Canvas `color` sets the full-strength cell color. Give it an explicit `--spectrogram-height`. |
| `.sc-ridgeline` | Each `.sc-ridgeline-line` has `--age`, increasing toward the top. Set `--ridgeline-height`. |
| `.sc-overview` | `.sc-overview-high`, `.sc-overview-bass`, `.sc-overview-played`, `.sc-overview-mark[data-type]` and `.sc-overview-head`. Give marks a stroke. |
| `.sc-bloom` | Each `.sc-bloom-light[data-band]` carries `--level` and contains a `.sc-bloom-glow` image. |

For a custom drawing see [visualizer packages](visualizer-plugins.md) and the
[frame contract](theme-plugin-contract.md).
