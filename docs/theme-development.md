# Building and reviewing themes

A built-in theme pairs a stylesheet and assets in [`packages/themes`](../packages/themes)
with a definition in [`src`](../packages/themes/src). The definition supplies the default
visualizers, effects, tracklist and modulation. For a variation outside the repository,
start with a [derived theme](theme-plugins.md). Use the [CSS reference](theme-plugin-contract.md)
for stable selectors and the [gallery](themes.md) to compare designs.

## Layout and typography

- Design both playlist and DJ layouts. Let focus change emphasis without resizing credits.
  Limit small tracked capitals to one line, keep tracking around 0.3em or less and give
  titles breathing room. Hide empty panel heads. Keep returning plays identifiable.
- `.setcast` is the size container. Its own container query can style descendants and
  pseudo-elements, never the root itself. Redeclare dependent custom properties where their
  inputs change. Avoid stage-owned names such as `--bar` and `--beat`.
- Chrome can leave composited text a pixel away from its expected position after fractional
  movement. Keep DJ slots in block flow and move them in whole pixels. A `clip-path`
  ancestor can also empty a panel's backdrop blur. Keep blur local to small elements.
- Base tracklist rules use `@layer fallback`. Reset unwanted inherited layout, gap, opacity
  and hidden fields explicitly. Scale padding and borders with `--row-presence` to avoid a
  jump on the last frame. Keep rows out of flex sizing when relying on `calc-size()`.
  Use `overflow: clip` with an appropriate clip margin for accents such as Ż and glows.
- Absolutely positioned SVGs need `justify-self: stretch` to span opposing insets at automatic
  width. Give canvas elements an explicit height. Prefer low-contrast or irregular texture
  to a dense, regular full-frame screen. Avoid a full-frame `backdrop-filter`.

## Test more than the demo art

The demo is dark and nearly flat. Try a bright sky, a busy midtone pattern, a square sleeve,
portrait art, video and no art where the theme permits them. Check both orientations.

1. Choose between `.sc-bg-img` (fitted to the frame) and `.sc-art` (the original shape).
   For the latter, size with `--bg-aspect`. Keep `var(--fx-art-filter,)` when overriding
   the background filter. Rotations can misalign art-filled visualizers.
2. Use `data-background` to distinguish image, video and none. For stills, start exposure
   correction with `brightness(pow(var(--bg-exposure, 1), var(--bg-correction, 0.2)))`.
   Adjust the fallback strength and check again at `--bg-correction: 0`. Derive accents from
   `--bg-color-1` and `--bg-color-2` at the theme's own lightness and chroma.
3. Scale shadows or plates using `--bg-luma-behind` and `--bg-detail-behind` on each measured
   element. Account for the theme's exposure gain. Never use these readings to change the box
   being measured. See [Sterile Tech](../packages/themes/sterile-tech/theme.css). Plugins can
   mark their elements with `data-sc-measure`.
4. Use `data-bg-calm` for a quiet text area and `--bg-focus-x` / `--bg-focus-y` to keep a
   subject in frame. The analysis uses the fitted image before CSS filters. Mycelium and
   Spill require stills and keep the photograph stationary while light moves over it.

## Review a change

```sh
vp run theme-stills --at 1:50.4 --theme sterile-tech
vp run tracklist-stills --theme sterile-tech
vp run branding-stills --theme sterile-tech
vp run mix-stills
vp run effect-stills --effect grain --theme sterile-tech
```

Inspect the generated images before committing. Check blends, overflow, unlisted plays,
the tracklist glide, disabled panels, branding and portrait. Run `vp run theme-stills` for
a contact sheet. Use `setcast still --theme all` on a second project with real art.
Keep local test images in ignored `demos/backgrounds/`. A still cannot reveal jumps across
workers. Compare a moving slice at one and automatic workers and run the [focused checks](development.md#focused-checks).

To refresh the gallery, copy the demo YAML and generated assets into an ignored project,
set its output to 800×450 and run `vp exec setcast still PROJECT --at 0:33.7 --theme all --out docs/assets/themes/demo.jpg`
from the repository root. Check the catalog order and captions.

Edit SVG sources for procedural textures and the scaffold background, then run
`vp run rasterize-assets` with librsvg's `rsvg-convert`. Keep sharp geometric art as SVG.
Preserve fragment IDs when embedding filters. Check [font licenses](../packages/themes/fonts/OFL.txt)
before changing subsets or names. Keep the two README logo variants the same size.
