# Choosing an exporter

Projects with no `renderer:` use the browser exporter. A project that sets
`renderer: remotion` continues to use the optional adapter. To try the other renderer
without editing the project, pass `--renderer` to `render`, `still`, `clip`, `preview`
or recorded `validate`. Setcast reports a failure if the selected adapter cannot run.

| Workflow | Browser | Remotion |
| --- | --- | --- |
| Preview | [Frame inspector](independent-preview.md) | Remotion Studio |
| Export | Pinned Playwright Chromium and system FFmpeg | Adapter's browser and packaged FFmpeg |
| Delivery | H.264/AAC, PNG, JPEG, WebP | H.264/AAC, PNG, JPEG, WebP |
| Editing and alpha | [ProRes 4444 and transparent PNG](compositing-output.md) | Use the browser exporter |
| Recovery | [Resume or persistent cache](browser-renderer.md#resume-an-interrupted-export) | Start a new export |

`play` and `live` always use the browser player. `capabilities` and `doctor` default to
browser independently of the project. See [diagnostics](renderer-diagnostics.md).

## Moving a project to browser

From the checkout, install FFmpeg with libx264 and AAC, then run the following commands.

```sh
vp exec setcast browser-install
vp exec setcast doctor
vp exec setcast validate my-set --renderer browser
vp exec setcast render my-set --renderer browser --range 0-3 --out out/browser-test.mp4
```

Remove `renderer: remotion` or set `renderer: browser` when satisfied. Browser accepts
`output.gl` values `auto`, `default` and `angle`. Remove `parallelEncoding: false` because
the browser exporter streams frames to FFmpeg. Compare a short slice with the original
output, especially text, dark gradients and video backgrounds. Chromium versions and
graphics backends can change individual pixels.

## Using Remotion or Studio

The workspace includes the optional adapter. A separate installation must put
`@setcast/renderer-remotion` alongside the CLI so the CLI can resolve it. A global CLI
cannot see an adapter installed only inside a project. Remotion has its own
[license terms](https://www.remotion.dev/license).

```sh
vp exec setcast preview my-set --renderer remotion
vp exec setcast render my-set --renderer remotion --range 0-3 --out out/remotion-test.mp4
```

For an opaque copy of a ProRes project, use a [configuration variant](recorded-projects.md#portrait-and-other-variants)
with `output.codec: h264`, `output.transparent: false` and a separate MP4 destination.
Keep the original if you need alpha. Browser cache entries and checkpoints cannot transfer
to Remotion. Studio uses its own export pipeline.

On a long software H.264 job, if Remotion selects serial encoding and at least two chunks
remain, Setcast can capture the next JPEG sequence while encoding the previous one.
At most two sequences remain on disk. Set `output.parallelEncoding: false` to disable
both this overlap and Remotion's parallel encoder when memory or temporary storage is tight.

See [installation checks](development.md#installed-packages) and [platform limits](rendering-and-live-roadmap.md#r2-platform-coverage)
for the scope of the pre-release switch.
