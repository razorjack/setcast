# Make a video from a recorded set

Start with a finished mix. Setcast plays the recording as one continuous soundtrack.
The tracklist controls credits and chapters, so you can refine a blend without touching
the audio.

The examples use a [prepared checkout](../README.md#get-started). Run them from the
repository root. Other guides abbreviate `vp exec setcast` to `setcast`.

## Create the project

```sh
vp exec setcast init my-set --yes
```

This creates `my-set/setcast.yaml` and `my-set/assets/bg.png`. Copy your recording into
`my-set/assets/` and replace `CHANGE-ME.wav` in the YAML with its relative path.
Use the actual extension. If you have no recording handy, start with
`vp exec setcast init practice --demo --yes` for a separate, playable project.

Here is a complete example for a mix longer than 1:15. Adjust the times for your recording.

```yaml
title: Night Shift
audio: assets/mix.wav
background: assets/bg.png
theme: sterile-tech
tracklist: true
plays:
  - { at: 0:00, artist: Null Vector, title: Sterile Room }
  - { at: 1:15, artist: Oxide Array, title: Rust Protocol }
output: { file: out/night-shift.mp4 }
```

Paths in the YAML resolve from the project directory. Keep media there. For common
audio formats try WAV, MP3, M4A or FLAC. If the browser cannot decode an input, convert
it to mono or stereo PCM WAV. For editor completion, [generate a schema](configuration-schemas.md).

## Bring in a tracklist

If you already have a plain text list or a `.cue` file, preview the import first.
A plain list such as `my-set/tracklist.txt` looks like this.

```text
0:00 Null Vector - Sterile Room
1:15 Oxide Array - Rust Protocol
```

```sh
vp exec setcast import my-set/tracklist.txt my-set
vp exec setcast import my-set/tracklist.txt my-set --write
```

**`import --write` replaces `plays:`.** Import before adding detailed timing by hand.
The first command only prints YAML. Use `--format plain` or `--format cue` to select a
parser explicitly. [Package importers](plugins.md#importers) can read other formats.

A warning about a missing drop means the theme’s drop reaction will stay idle until you add one.

## Credit a blend

A simple listing starts a play and keeps it audible until the next later listing or the end.
To show both credits during a transition, extend the first play. If the incoming track is
audible before its chapter, give it explicit contributions. Replace the example's `plays:`
block with the following.

```yaml
plays:
  - id: first
    at: 0:00
    until: 1:20
    artist: Null Vector
    title: Sterile Room
  - id: second
    at: 1:15
    artist: Oxide Array
    title: Rust Protocol
    contributions:
      - { from: 0:24, until: 0:29, tags: [tease] }
      - { from: 1:10, until: end, deck: B }

annotations:
  - { kind: drop, at: 1:12, participants: [first, second] }
```

This version needs a mix longer than 1:20. At 1:12 both tracks are playing. The second
has returned on deck B, and its chapter still starts at 1:15. The first leaves at 1:20.
Inspect all three decisions independently.

```sh
vp exec setcast validate my-set
vp exec setcast inspect my-set --at 1:12
vp exec setcast chapters my-set
```

With overlap, `presentation.mode: auto` chooses DJ layout for the whole set. To change
only the layout, set `presentation: { mode: playlist }` or `presentation: { mode: dj }`.
For shared recordings, unlisted loops, tails, focus pins or custom chapters, see the
[mix model](dj-mix-model.md).

## Mark the music

```sh
vp exec setcast analyze my-set
vp exec setcast analyze my-set --write
```

The first command drafts drops and breakdowns from bass energy. Review the times by ear.
The second merges the draft, skipping marks less than two seconds from an existing mix
annotation of the same kind. It adds a detected tempo if `bpm` is absent and preserves
an existing `beatOffset`. Detected times stay unsnapped. Add buildups and rewinds by hand.

A beat estimate can be several beats away from the first beat of a bar. Adjust `beatOffset`
if the theme's bar accents fall in the wrong place. See [modulation](modulation.md) for
reactions to specific moments, tempo and frequency bands.

## Check the picture

```sh
vp exec setcast play my-set
vp exec setcast preview my-set
vp exec setcast still my-set --theme all --at 0:25 --out out/look.jpg
vp exec setcast render my-set --range 0:22-0:32 --out out/blend.mp4
```

Run one command at a time. Open the printed address for [play](browser-playback.md)
or [preview](independent-preview.md) and stop the server with Ctrl+C. Play lets you
audition themes. Preview follows edits and steps through frames. The last two commands
write files under the checkout's `out/` because `--out` uses the working directory.
The still batch adds each compatible theme name to the filename.

## Export and publish

```sh
vp exec setcast render my-set --resume --bundle
vp exec setcast clip my-set --all
```

The first command writes `my-set/out/night-shift.mp4`, `night-shift.jpg` and
`night-shift.txt`. Upload them yourself. The text contains the title and chapters.
Read warnings about chapter timing or minimum count on stderr. `--bundle` requires
a full render. For a different thumbnail, run `still` with `--at`.

`clip --all` cuts one promo per drop. The default length is 45 seconds with the drop
one third of the way in when enough material is available. Use `--seconds` for length
or `--at` for a specific moment. A clip can end early at the end of the master.

For a long export, use `--resume` from the first attempt and repeat the same command
after interruption. To reuse work after success, use `--cache DIRECTORY` instead.
See [export settings and recovery](browser-renderer.md) and [transparent output](compositing-output.md).

## Portrait and other variants

Copy the complete `my-set/setcast.yaml` to `my-set/portrait.yaml`. Change the output block
in the copy. Give each version its own destination to avoid overwriting the first export.

```yaml
output: { width: 1080, height: 1920, fps: 30, file: out/night-shift-portrait.mp4 }
```

```sh
vp exec setcast validate my-set --config portrait.yaml
vp exec setcast clip my-set --config portrait.yaml --all
```

`--config` selects a complete YAML file by name within the project. It works with recorded
commands, including `import --write` and `analyze --write`, and with `schema --project`.
It cannot select `live.yaml`. To construct variants in code see [library use](library.md).

## Excerpts from longer mixes

Set `clockOffset: 14:03` to display the original time of an excerpt. A 5:31 excerpt opens
at `14:03 / 19:34`. Add `clockTotal: 56:06` to display `14:03 / 56:06`. These settings
only change the clock. Play times, annotations, tempo, chapters and render ranges still
refer to the recording in the project.

## Configuration reference

| Keys | Guide |
| --- | --- |
| `title`, `audio`, `clockOffset`, `clockTotal` | [Project setup](#create-the-project) and [excerpts](#excerpts-from-longer-mixes) |
| `version`, `recordings`, `plays`, `annotations`, `focus`, `chapters`, `presentation`, `sources`, `extensions` | [Mix and tracklist timing](dj-mix-model.md) |
| `background`, `backgroundFit`, `theme`, `css`, `panel`, `tracklist` | [Themes and credits](themes.md) |
| `visualizer`, `effects`, `plugins` | [Visualizers](visualizers.md), [effects](effects.md), [packages](plugins.md) |
| `bpm`, `beatOffset`, `modulation` | [Modulation](modulation.md) |
| `branding`, `announcements` | [Identity and messages](branding.md) |
| `performance`, `automation`, `scenes` | [Performance](live-performance.md) and [replay](live-input.md#session-journal-and-replay) |
| `renderer`, `output` | [Renderer selection](browser-first-migration.md) and [encoding](browser-renderer.md) |

Use `vp exec setcast schema project` for every input field and `vp exec setcast <command> --help`
for the exact flags supported by your checkout.
