# Modulation

A route connects a signal to a visual property. For example, the first route below
maps bass energy to a zoom factor between 1 and 1.06 during a drop. The theme reads
`var(--mod-bg-zoom)`. For your own target, [add a CSS rule](themes.md#make-a-small-css-change)
that uses it.

```yaml
modulation:
  - { source: bass, target: bg-zoom, range: [1, 1.06], curve: pow2, smooth: 0.08, when: drop }
  - { source: since:drop, target: flash, window: 0.8, curve: pow2 }
  - { source: band:40-90, target: kick }
  - { source: since:vj:strobe, target: strobe, window: 0.5 }
  - { source: control:1, target: glow }
```

Every source is a number from 0 to 1. The route shapes it with `curve`, maps it onto `range` and
writes the result to `--mod-<target>`. The theme ships a default patch; the project's `modulation:`
list follows it, and a later route on the same scope and target replaces an earlier one. Effects
add their default routes between the two (see [effects](effects.md)).

## Route keys

| Key      | Default  | Meaning                                                                                  |
| -------- | -------- | ---------------------------------------------------------------------------------------- |
| `source` | required | What the route reads; see [Sources](#sources).                                           |
| `target` | required | Kebab-case name; the route writes `--mod-<target>`.                                      |
| `range`  | `[0, 1]` | The output when the source is 0 and when it is 1.                                        |
| `curve`  | `linear` | `linear`, `sqrt`, `pow2`, `pow3` or `smooth`, applied to the source before `range`.      |
| `smooth` | `0`      | Seconds of recency-weighted averaging, 0 to 2. Audio sources only: features and bands.   |
| `window` | `1`      | Seconds a timeline source ramps over, more than 0 and at most 60. Timeline sources only. |
| `when`   | none     | `drop`, `breakdown` or `buildup`: the route applies during that section and rests at `range[0]` otherwise. |
| `scope`  | `mix`    | `mix` writes stage variables; `play` evaluates the route for each panel. See [Scope](#scope). |

## Sources

### Audio

| Source                | Value                                                              |
| --------------------- | ------------------------------------------------------------------ |
| `bass`                | Energy from about 20 to 150 Hz                                     |
| `mids`                | Energy from about 150 to 2000 Hz                                   |
| `highs`               | Energy above about 2000 Hz                                         |
| `rms`                 | Overall loudness                                                   |
| `onset`               | Transient strength: how much louder now is than a moment ago       |
| `band:<low>-<high>`   | The level of the spectrum between two frequencies in Hz            |

A band reads the 64 log-spaced spectrum bins that the spectrum visualizer draws, from 30 to
16000 Hz. Its value is the mean of the bins over the band, each bin weighted by how much of its
span, in log frequency, lies inside the band. A band wholly inside one bin reads that bin. So a
band is calibrated like the spectrum's bars, works in recorded and live scenes, and scales with
the live intensity fader like the other audio sources.

The grammar of a band is one rule: `band:` followed by two frequencies in Hz joined by `-`. Each
frequency is digits with an optional decimal part (`40`, `62.5`), with no sign, exponent or unit,
and `30 <= low < high <= 16000`.

### Timeline

| Source                  | Value                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| `since:<kind>`          | 1 at the latest annotation of that kind, falling to 0 over `window` seconds               |
| `until:<kind>`          | Climbs to 1 over `window` seconds before the next annotation of that kind; 0 once it lands |
| `in:<section>`          | `drop`, `breakdown` or `buildup`: rises to 1 over `window` after the section starts and holds until another section begins |
| `in:<namespace>:<name>` | While an annotation of that namespaced kind with `until` is active: rises to 1 over `window` after its `at` and holds; 0 otherwise |

`<kind>` is a built-in annotation kind (`drop`, `breakdown`, `buildup`, `section_end`, `rewind`,
`technique`, `note`) or a namespaced kind, `<namespace>:<name>` with two nonempty parts and one
colon, exactly as the mix accepts it in `annotations:` (`vj:strobe`, `lights:blackout`). A
namespaced annotation needs `data`; write `data: {}` when it has none.

The two `in:` rules differ because the annotations differ. A section kind is a moment: a
breakdown has no `until` and lasts until the next section annotation or a `section_end`, so
`in:breakdown` holds the section. A namespaced annotation may carry its own `until`, and several
can be active at once, so `in:vj:wash` follows the spans as written. When spans of one kind
overlap, it follows the one that started first. A namespaced annotation without `until` is a
moment and is never active, so read it with `since:` or `until:`.

`until:` is 0 on the moment an annotation lands. When the next annotation of the kind follows
within `window`, the route then climbs toward it at once, so two strobes a second apart with
`window: 2` give 0 at each hit and 0.5 right after the first.

`when:` is unchanged: it takes only the section kinds.

The stage's `--since-*` and `--until-*` variables cover only the built-in kinds. A namespaced
kind reaches CSS through a route's `--mod-<target>`.

In `setcast live`, [cues](live-performance.md#cues) take the place of annotations, in mix scope.
`since:<kind>` follows the latest cue of its kind, built-in or namespaced (no cue is a `note` or
a `technique`, so those rest); section cues set the
section that `in:<section>` and `when:` read. A live session does not know the next cue, so
`until:` sources rest, and a cue is a moment without `until`, so `in:<namespace>:<name>` rests too.
The replay of a journal turns each cue into an annotation, so it draws the same values.

### Tempo

| Source | Value                                                                      |
| ------ | -------------------------------------------------------------------------- |
| `beat` | 1 on each beat, falling to 0 just before the next; 0 without `bpm:`         |
| `bar`  | 1 on each bar's downbeat, falling to 0 just before the next; 0 without `bpm:` |

### Live controls

| Source        | Value                                                    |
| ------------- | -------------------------------------------------------- |
| `control:<n>` | The level of live control `n`, from 1 to 8; 0 when unset |

A control is a level from 0 to 1 that the operator sets in `setcast live`, from a slider in the
operator panel or a MIDI knob or pad mapped to `control-<n>` (see
[live performance](live-performance.md#live-controls)). A route on it drives any target, including
an effect's strength `fx-<name>` and its reactions; [effects](effects.md#driving-an-effect-from-a-knob)
works through an example. The source is the control's level as it is, so the intensity fader does
not scale it, and neither `smooth` nor `window` applies. `n` is a whole number from 1 to 8 without
leading zeros.

A control belongs to the performance, like intensity and brightness: `performance.controls` lists
the levels, control 1 first, and a control without an entry is 0. A live session starts from the
levels in `live.yaml`, and a scene recall keeps the current levels. The journal records each
change, and `setcast replay` writes them into `automation:`, so the replay draws the same values.
A recorded project can also set the levels and ramp them by hand:

```yaml
performance: { controls: [0] }
automation:
  - { at: 90, from: { controls: [0] }, to: { controls: [1] }, duration: 8 }
modulation:
  - { source: control:1, target: glow }
```

`glow` rests at 0 until 1:30 and climbs to 1 over eight seconds. An `automation:` entry's `from`
and `to` are whole performance states, so an omitted `intensity` or `brightness` is 1, and its
`at` is in seconds. A ramp interpolates each control, with a missing entry counting as 0. An effect
that samples a route at an earlier moment, such as glitch, reads the controls of the frame being
drawn, because a live session keeps no history of them.

## Scope

A `scope: mix` route reads mix annotations and the mix's section, and writes a stage variable. A
`scope: play` route is evaluated for each current panel and writes the variable on that panel. It
reads annotations scoped to that play (`scope: {plays: [...]}`, and mix drops that name it among
`participants`) and the play's own section. It resets with the play's run: an annotation before
the run started does not count after the play returns. This holds for built-in and namespaced
kinds alike. Audio and tempo sources read the master on a panel too, and a control source reads
the same control on every panel.

```yaml
annotations:
  - { kind: vj:spotlight, at: 2:10, scope: { plays: [second] }, data: {} }
modulation:
  - { source: since:vj:spotlight, scope: play, target: spotlight, window: 3 }
```

`.sc-panel { outline: calc(var(--mod-spotlight, 0) * 4px) solid var(--accent); }` then outlines
only the panel of `second` for three seconds. Use one of your own play IDs and a time while that
play is heard, so its panel is on screen; at a time when the play is silent, nothing shows.

## Errors

A source that does not fit the grammar fails loading with a message that names the problem and
how to write the source. These near misses each get their own message:

| Written        | Problem                                                                  |
| -------------- | ------------------------------------------------------------------------ |
| `since:vj`     | No annotation kind of that name; a namespaced kind has two parts         |
| `since:a:b:c`  | A namespaced kind has exactly two nonempty parts                         |
| `in:rewind`    | `in:` takes a section (`drop`, `breakdown`, `buildup`) or a namespaced kind |
| `band:40`      | A band needs two frequencies                                             |
| `band:40-90hz` | Frequencies are plain numbers in Hz, without a unit                      |
| `band:90-40`   | The low frequency comes first                                            |
| `band:10-90`   | Bands lie within 30 to 16000 Hz                                          |
| `control:0`, `control:9`, `control:`, `control:1.5`, `control:x` | A control is a whole number from 1 to 8 |

The same schema checks theme patches and the default routes of [effect packages](effect-plugins.md),
whose errors name the package and the route.

## Warnings

Loading warns, and continues, when a route cannot move:

- A route on a namespaced kind that no annotation in its scope has: a `scope: mix` route needs a
  mix annotation of that kind, a `scope: play` route one scoped to plays. The route rests at
  `range[0]`, and the warning shows an annotation to add.
- An `in:` route on a namespaced kind whose annotations in its scope have no `until`. The route
  rests at `range[0]`.
- A route on `control:<n>` in a recorded project where neither `performance.controls` nor an
  `automation:` entry gives control `n` a level. The route rests at `range[0]`.
- `beat` or `bar` without `bpm:`, `smooth` on a source that is not audio, `window` on an audio or
  control source, and `when: drop` in a set without drops.

In a project with recorded `scenes:`, each scene's routes are checked against the project's mix,
and a warning several scenes share names them all once. A live scene warns about the routes in
`live.yaml` that cannot move live and names their sources: `scope: play` routes, `until:` sources,
and `in:<namespace>:<name>`. A `since:` route on a kind that no cue can have gets a warning of its
own that says why: `since:note` and `since:technique`, a namespace that is an annotation kind
(`since:drop:x`), and a kind longer than 100 characters. The warnings do not cover the defaults of
a theme or an effect.
Audio, tempo and control routes, `since:` on a cue kind and `in:<section>` react live, with or
without `when:`. A route on a valid namespaced kind gets no warning even when nothing in `live.yaml` fires
it, because the operator can fire the cue from the panel or from a MIDI mapping kept in the
browser's profile. The `smooth` and `window` warnings are given for recorded
projects only, and `window: 1` is never reported because it is the default.

## Example: a strobe cue

A VJ marks two strobe hits in the mix and flashes the whole frame on each. Add the annotations to
`annotations:` and the route to `modulation:` in `setcast.yaml`, and name a CSS file:

```yaml
annotations:
  - { kind: vj:strobe, at: 0:45, data: {} }
  - { kind: vj:strobe, at: 0:47, data: {} }

modulation:
  - { source: since:vj:strobe, target: strobe, window: 0.5, curve: pow2 }

css: strobe.css
```

`strobe.css`, next to `setcast.yaml`:

```css
.setcast {
  filter: brightness(calc(1 + 1.5 * var(--mod-strobe, 0)));
}
```

`--mod-strobe` is 1 at each hit and falls to 0 half a second later, so the frame flashes to 2.5
times its brightness and settles. Check two moments:

```sh
setcast still --at 0:45 --out out/strobe-hit.png
setcast still --at 0:46 --out out/strobe-rest.png
```

To try it in this repository, run `vp run demo-assets`, add the lines above to the existing
`annotations:` and `modulation:` lists of `examples/demo/setcast.yaml`, add the `css:` key, save
`strobe.css` in `examples/demo`, and run the two commands from that directory with
`node ../../packages/cli/bin/setcast.js` in place of `setcast`.

The same route reacts live to a pad: [live performance](live-performance.md#example-a-strobe-pad)
maps one to `cue:vj:strobe`.

## Example: a kick band

`bass` spans 20 to 150 Hz, which includes the upper bass that a reese bassline fills between the
kicks. A band around the kick's fundamental leaves most of that out and follows the kick more
closely. Many themes, and base.css,
scale the art by `--mod-bg-zoom`, so a route on that target makes the art thump with the kick:

```yaml
modulation:
  - { source: band:40-90, target: bg-zoom, range: [1, 1.04], curve: pow2, smooth: 0.05 }
```

The route replaces the theme's own route on `bg-zoom`, because the project's routes come later.
Without `when:` it reacts everywhere, not only in drops. Tune the band against your own mix:
pick a moment on a kick and one between two kicks (at 174 BPM the beats are 0.34 s apart), for
example by scrubbing in `setcast play`, and render both:

```sh
setcast still --at 0:34.00 --out out/kick-on.png
setcast still --at 0:34.17 --out out/kick-off.png
```

Replace the two times with your own. The art is slightly larger on the kick; if the two stills
look the same, move the band or widen `range`.
