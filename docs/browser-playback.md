# Play a recorded mix

Use `play` to listen through a mix and try different looks. For frame stepping, automatic
reload or export, open [preview](independent-preview.md). For a mixer or audio interface,
start [live input](live-input.md).

```sh
vp exec setcast play examples/demo
```

Open the printed localhost address in Chrome. Move the pointer to reveal the dock. Use
the scrubber to jump to a chapter or drop, adjust the volume or enter fullscreen. **H**
hides the dock until the pointer reaches the bottom edge. **?** lists the shortcuts.
Restart the command after editing project files. Ctrl+C stops the server.

## Try a different look

Switch themes, choose panels or a tracklist, and drop an image or video onto the page.
The new art replaces the project and per-play backgrounds for this session. Use **Save scene**
to write a separate `saved-scene-*` project with the selected appearance and copied media.
Open that directory with `play` or `render`. The original YAML stays unchanged. Keep any
[plugin dependencies](plugins.md) available to the saved project.

The Effects menu starts with the project's selection, including theme defaults. A configured
effect keeps its parameters when toggled. Other effects start with their defaults.
Setcast resolves each change through the project loader so default reactions and whole-set
analysis stay consistent.

- Until you toggle an effect, switching themes loads the new theme's defaults.
- After a toggle the address records the selection, for example `?effects=vhs,grain` or
  `?effects=` for none. The selection survives theme changes. **Use the project's effects**
  restores the original behavior.
- For recorded scene changes, the selection applies across the project. Each scene keeps its
  own parameters for effects it configured. The menu starts from the root selection even
  if another scene is visible.

## Timing and buffering

Audio is the clock. Slow drawing can skip visual frames. Playback pauses for missing fonts,
images or audio analysis, then resumes if you still want it to play. Seeking into uncached
compressed audio can take several seconds. Keep the tab visible to avoid browser throttling.

The player prepares ten-second analysis windows with history and FFT lookahead. It prefetches
five seconds ahead, retains two windows and runs one decoder at a time. A new seek supersedes
obsolete work. Codec padding can shift the native audio endpoint slightly.

Looping video follows the audio clock with drift correction above 120 ms and seeks when
paused. For exact video frames use the [offline exporter](browser-renderer.md).
Playback does not broadcast a stream or measure physical display latency.
