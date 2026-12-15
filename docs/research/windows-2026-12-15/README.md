# Windows 11 x64 development and export checks, 15 December 2026

[Windows setup](../../windows.md) works on this host. Both exporters pass general
acceptance. **Quicksilver with a video background fails repeatability** in both
orientations. Use still art with Quicksilver or video with Sterile Tech when repeatable
pixels matter.

## Environment and scope

Windows 11 Pro build 26200, x64, local NTFS, 32 logical processors, 64 GB RAM, RTX 3070 Ti
(driver 616.64). Windows PowerShell 5.1, standalone Vite+ 0.2.9, Node 26.7.0, pnpm 11.22.0
and Gyan FFmpeg 9.1 full. The pinned Chromium 156.0.8078.4 reported ANGLE SwiftShader
for WebGL 2 with default browser settings. NVENC tests used the NVIDIA encoder separately.
The optional Remotion adapter remains at 4.0.513.

The run started at `654409b`. The last runtime change was `2d9c700`, followed by a CLI test
timeout adjustment, the development shell (`22ad721`) and Windows source CI (`a80e49e`).
Checks below ran locally as fixes landed. The new hosted job has not run.

## Results

- A second local clone with spaces and Git automatic CRLF conversion passed frozen
  installation and `vp run ready`. Repeated setup from the ordinary Windows PATH and
  `ready` also passed in the main checkout. All 139 test files passed, with 907 passing
  tests and five skips. Windows denied file symlink creation in four tests. The other
  skip checks Unix file modes. Directory junction coverage ran. The baseline also passed
  formatting, lint, types, dependency isolation and a 90-frame 1080p H.264/AAC smoke
  render with motion and non-silent audio. A separate demo project in `Set muzyczny Łódź`
  passed validation and produced 90 video frames and AAC audio.
- The full demo rendered with four automatic workers in 3 minutes 21 seconds. FFmpeg
  decoded all 4,635 frames of 1080p30 H.264 and the stereo 48 kHz AAC track without
  errors. Both streams measured 154.5 seconds. This was a functional test with
  synthetic audio. Other checks ran concurrently for part of the render.
- [Browser-only](installed-browser.json) and [optional Remotion](installed-full.json)
  fresh tarball installations passed. These checks cover all theme stills, preview,
  playback, bundled exports, cache, resume, ProRes and installed plugin workflows.
  The optional installation also decoded a Remotion export and checked plugin pixels.
- Browser and Remotion (`--gl swangle`) general acceptance passed after the font fix.
  Audio pulses aligned within 5 ms. Delayed fonts, art transitions, video loops, GPU
  visuals, cancellation, failure cleanup and subsequent jobs passed. The browser
  frame and measurement checks passed after moving the font hold to the component
  measuring art behind the title. Before that change a backward seek changed 366
  title pixels by up to two channel levels.
- Preview passed frame comparison, audio, pause, seek, watch, reload and shutdown.
  The Windows bench invokes the CLI's interrupt handler via test-only IPC and checks
  the exit code and closed port. Physical console key delivery was not tested.
  All-theme lossless WebP, GPU, output, sequence, MIDI, cue, external event and decoded
  export verification benches passed. The [30-second synthetic player](player.json)
  reported zero dropped samples and no errors. Live example validation passed.
- Required hardware acceptance reported 19 chunks encoded with `h264_nvenc`.
  [Software](resume.json) and [NVENC](resume-nvenc.json) resume tests reused 30 frames
  after cancellation, captured the remaining 45, then reused all 75 on a complete
  checkpoint. Changed inputs, missing chunks and corruption forced recapture.

Run these from the development shell, one suite at a time. Concurrent full test runs
caused CLI subprocess timeouts during the investigation.

```powershell
vp run ready
vp exec setcast render examples/demo --out out/windows-demo.mp4
ffmpeg -v error -xerror -i out/windows-demo.mp4 -map 0:v -map 0:a -f null NUL
vp run package-smoke --browser --report examples/demo/out/installed-browser.json
vp run package-smoke --report examples/demo/out/installed-full.json
vp run export-acceptance --adapter ./packages/renderer-browser/src/export/index.ts --out examples/demo/out/browser-acceptance
vp run export-acceptance --gl swangle
foreach ($bench in 'frames','measure','preview','webp','player','gpu','output','sequence','midi','cues','events','export-verification','resume') {
    node "packages/renderer-browser/bench/$bench.ts"
    if ($LASTEXITCODE) { throw "$bench failed" }
}
# For a host with NVENC
node packages/renderer-browser/bench/hardware.ts
node packages/renderer-browser/bench/resume.ts --hardware
```

## Quicksilver video failure

Each row represents 18 browser exports with 45 frames apiece. Each of three rounds
compared 1, 2 and 4 workers at 640×360 and 360×640, then checked against the first
round. The reports preserve the bench's revision and dirty flag, decoded hashes,
common runtime settings and a summary of any follow-up source comparisons.

| Theme and background | Groups passing | Source diagnostics |
| --- | ---: | --- |
| [Quicksilver with video](quicksilver-video.json) | 0/6 | 7 of 810 comparisons failed, maximum channel difference 55 |
| [Quicksilver with still art](quicksilver-still.json) | 6/6 | Exact decoded matches |
| [Sterile Tech with video](sterile-tech-video.json) | 6/6 | Exact decoded matches |

The video failure persisted after the font fix. Three of the six follow-up source
checks passed every comparison. The decoded video failures still count. Reproduce
with new output directories. The first command is expected to exit nonzero here.

```powershell
node packages/renderer-browser/bench/worker-frames.ts --video --theme quicksilver --repeat 3 --size 640x360 --out examples/demo/out/win-video
node packages/renderer-browser/bench/worker-frames.ts --theme quicksilver --repeat 3 --size 640x360 --out examples/demo/out/win-still
node packages/renderer-browser/bench/worker-frames.ts --video --theme sterile-tech --repeat 3 --size 640x360 --out examples/demo/out/win-control
```

Keep the [clipping candidate](../quicksilver-clipping-2026-11-05/README.md) isolated
pending appearance, CSS and macOS checks. Include Windows in the
[shared repair suite](../../linux-renderer-qualification.md#required-follow-up-for-the-promoted-quicksilver-repair)
with HD, source switches and focused Remotion checks. Full-length real-master resource
measurements, other drivers, Windows ARM64, network shares, physical audio and MIDI
devices and sustained live operation remain untested here.
