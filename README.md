<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/setcast-logo-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/setcast-logo-light.png">
    <img src="docs/assets/setcast-logo-light.png" alt="Setcast logo: a ray striking a vinyl record and reflecting as a spectrum" width="420">
  </picture>
</p>

# Setcast

Setcast turns a DJ mix, a tracklist and your artwork into a video. The credits follow
each blend, the visuals react to the music, and the chapter list comes from the same
timeline. You can also feed Setcast a live signal from your mixer and put the visuals
on a projector or in OBS.

<p align="center">
  <a href="docs/themes.md"><img src="docs/assets/themes/demo-sterile-tech.jpg" width="32%" alt="Sterile Tech with frosted track panels and a thin spectrum"></a>
  <a href="docs/themes.md"><img src="docs/assets/themes/demo-pirate.jpg" width="32%" alt="Pirate with torn lettering on a pink rave flyer"></a>
  <a href="docs/themes.md"><img src="docs/assets/themes/demo-long-exposure.jpg" width="32%" alt="Long Exposure with amber waveform trails and lime credits"></a>
</p>

<p align="center">
  <a href="docs/themes.md">Browse all 15 themes</a> ·
  <a href="https://youtu.be/Sm0AdiVEKpo">Watch the original showcase (5:31)</a> ·
  <a href="docs/README.md">Documentation</a>
</p>

## Get started

Setcast is in pre-release. Run it from a checkout. You'll need Git and FFmpeg
(including `ffprobe`) on your PATH.

**macOS and Linux** also need Node [26.7.0](.node-version) and the standalone
[Vite+](https://vite.plus) executable. From a terminal, run

```sh
git clone https://github.com/razorjack/setcast
cd setcast
vp install --frozen-lockfile
vp exec setcast browser-install
vp run demo-assets
vp exec setcast doctor
```

If Chromium needs additional Linux libraries, see [development setup](docs/development.md#first-checkout).

**Windows 11 x64** has a [PowerShell launcher](docs/windows.md) that installs the pinned
toolchain, prepares the demo and runs the same diagnostics.

```powershell
git clone https://github.com/razorjack/setcast
Set-Location setcast
.\dev.cmd -Setup
```

Use `.\dev.cmd` to reopen the shell later.

### Render the demo

From the repository root, run `vp run smoke`. It renders three seconds of the
[demo mix](examples/demo/setcast.yaml) to `examples/demo/out/smoke.mp4` and checks
the picture and audio.

To hear the mix and try different themes, run `vp exec setcast play examples/demo`.
Open the address it prints in Chrome. Stop the server with Ctrl+C.

## Make your own video

Run `vp exec setcast init my-set --yes`. Copy your recording to `my-set/assets/mix.wav`
and replace `my-set/setcast.yaml` with the example below. Adjust the filename and times
to match your mix. You can keep the generated background or replace it with your own art.

```yaml
title: Night Shift
audio: assets/mix.wav
background: assets/bg.png
theme: sterile-tech
plays:
  - { at: 0:00, until: 1:20, artist: Null Vector, title: Sterile Room }
  - { at: 1:15, artist: Oxide Array, title: Rust Protocol }
annotations:
  - { at: 1:17, kind: drop }
output: { file: out/set.mp4 }
```

The second track starts at 1:15. The first stays audible until 1:20, so both
get credit during the five-second blend. The drop at 1:17 gives the theme a moment
to accent and marks a spot you can turn into a short clip.

```sh
vp exec setcast validate my-set
vp exec setcast preview my-set
```

Open the preview to check the timing while you edit. Stop it with Ctrl+C, then run

```sh
vp exec setcast render my-set --bundle --resume
```

You'll find `set.mp4`, a thumbnail and a text file with chapters in `my-set/out/`.
If the render stops early, repeat the command to reuse completed chunks.

The [recorded set guide](docs/recorded-projects.md) covers tracklist imports, automatic
drop detection, portrait video and clips. Use the [`setcast.yaml` reference](docs/recorded-projects.md#configuration-reference)
to add a [logo](docs/branding.md), change the [visualizers](docs/visualizers.md)
or style the scene with [CSS](docs/theme-plugin-contract.md).

## Play live

Run `vp exec setcast live examples/live`. Open the printed address in Chrome,
select your audio interface and click **Start input**. Press **H** to hide the controls
and **F** for fullscreen. In OBS, capture the browser window and route mixer audio separately.

[Run a live set](docs/live-performance.md) with scene changes, MIDI controls and cues.
To [replay the session](docs/live-input.md#session-journal-and-replay) as a video later,
start a journal and record the stereo master separately.

## Working on Setcast

- [Architecture](docs/architecture.md) follows a frame from the tracklist to the screen.
- [Node API](docs/library.md) and [plugins](docs/plugins.md) cover scripted exports and custom visuals.
- [Development](docs/development.md) and the [agent guide](AGENTS.md) cover local checks and conventions.
- The [roadmap](docs/rendering-and-live-roadmap.md) tracks export speed, Quicksilver video
  differences on Linux and Windows, and dropped live analysis samples on Fedora with SwiftShader.

The default [browser exporter](docs/browser-renderer.md) uses Chromium and FFmpeg.
The optional Remotion adapter and Studio use [Remotion's license terms](https://www.remotion.dev/license).

[MIT](LICENSE) © Jacek Galanciak
