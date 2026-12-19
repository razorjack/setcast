# Developing Setcast

Use the Node version in [`.node-version`](../.node-version), the standalone
[Vite+ executable](https://vite.plus) and FFmpeg with ffprobe on PATH. With mise, install
`github:voidzero-dev/vite-plus`. The npm package named `vite-plus` is a workspace dependency.
On Windows follow [the PowerShell setup](windows.md), which also prepares the demo and browser.

## First checkout

```sh
vp install --frozen-lockfile
vp exec setcast browser-install
vp run demo-assets
vp exec setcast doctor
vp run ready
```

Linux hosts that need Chromium system libraries can use
`vp exec --filter @setcast/renderer-browser playwright install --with-deps chromium`.
The generated WAV is deterministic and ignored by Git. Run commands from the repository root.
Pass options directly, as in `vp run theme-stills --theme relief`. An extra `--` can become
a positional project directory.

The [root Vite+ config](../vite.config.ts) defines tasks and lint limits. Node runs erasable
TypeScript directly. Package exports point to source in the workspace and compiled files
in distribution tarballs. Keep test imports out of `tsconfig.pack.json` and use public package
entry points in benchmarks. Importing CLI source from a renderer bench can emit declarations
into the CLI tree.

## Daily checks

`vp check` covers formatting, lint and types. Use `vp check --fix` for mechanical fixes and
review the diff. `vp test` runs Vitest. Before committing a larger change, run `vp run ready`.
It runs both commands, `vp run ban-check` and a three-second demo export with codec, frame,
motion and audio checks. A successful smoke test alone says little about synchronization.

If tests fail before collection with `Vitest failed to find the current suite` or
`Cannot read properties of undefined (reading 'config')`, try `./node_modules/.bin/vp test`.
A global npm installation can start a different Vitest
runner from the one loaded by `vite-plus/test`. Use standalone `vp` to delegate to the
workspace version, including for formatting. Keep the Windows launcher version and SHA-256
in sync with the [catalog](../pnpm-workspace.yaml) when updating Vite+.

Some CLI tests start several Node processes in sequence. If they time out only in the
full suite, rerun the affected files alone, then try `VITEST_MAX_WORKERS=2 vp run ready`
in a POSIX shell. This reduces contention while keeping the same assertions and timeouts.

## Export and readiness

Run both suites for exporter, media or readiness changes. The acceptance runner defaults to
Remotion even though the CLI defaults to browser. Use `--gl swangle` on headless Remotion
hosts without hardware WebGL 2.

```sh
vp run export-acceptance --adapter ./packages/renderer-browser/src/export/index.ts --out examples/demo/out/browser-acceptance
vp run export-acceptance --gl swangle
node packages/renderer-browser/bench/frames.ts
```

Read the [acceptance contract](../scripts/export-acceptance/README.md) for fixtures and
tolerances. Keep the [Quicksilver video checks](linux-renderer-qualification.md#required-follow-up-for-the-promoted-quicksilver-repair)
separate. General acceptance can pass while repeated video exports differ.

## Focused checks

Run a bench with `node packages/renderer-browser/bench/<name>.ts`. Some benches need a new
output directory or additional media. See [CI](../.github/workflows/ci.yml) for invocation
examples and [Linux qualification](linux-renderer-qualification.md) for the extended matrix.

| Area | Checks |
| --- | --- |
| Themes, tracklist, art, branding, effects | [Still review](theme-development.md), `measure`, `frames`, `worker-frames` |
| GPU | `gpu` and `node packages/renderer-remotion/bench/gpu-recovery.ts` |
| Preview, export queue | `preview` and `preview-exports --out NEW_DIRECTORY` |
| Export identity and recovery | `resume`, `cache`, `incremental` and `analysis-cache` |
| Live audio and output | `player`, `transport`, `output`, `projection`, `camera` |
| Live actions and replay | `sequence`, `energy`, `beats`, `branding`, `midi`, `cues`, `events` |
| Sustained workloads and speed | [Endurance](endurance.md), [comparison](render-comparison.md) and [quality criteria](renderer-replacement-plan.md) |

Keep the full cache-overflow test and local timeouts for slow CLI subprocess tests.
Run suites sequentially when collecting timings. For Windows links use
[the test helpers](../scripts/test-links.ts) for junctions and permission-aware symlink tests.

## Installed packages

Before release or after changing package layout, entry points or plugin resolution, run
both fresh installs. These tasks build local tarballs and install dependencies with pnpm.
They publish nothing.

```sh
vp run package-smoke --browser --report examples/demo/out/installed-browser.json
vp run package-smoke --report examples/demo/out/installed-full.json
```

The first checks that the installed CLI works without Remotion. The second includes the
optional adapter. Preserve failed reports and identify the tested revision. Avoid
`node_modules` in local plugin examples. Exclude standalone examples under `examples/*`
from the workspace in `pnpm-workspace.yaml` or frozen installation can fail on CI.
See [package resolution](implementation.md#packages-and-scenes).

## Hardware checklist

Run for one to two hours on the intended mixer, interface and OBS setup. Define an acceptable
A/V offset before the run. Record device and driver, exposed channels, sample rate, browser,
resolution, theme, output routing and operator placement.

1. Measure audio against visible output at the start and end. Record drift, rendered updates,
   dropped analysis samples and process memory over time.
2. Change scenes repeatedly, move controls, disconnect and reconnect input, then restart capture.
   Check the output fallback and journal after each interruption.
3. Check MIDI ownership, projector corners and masks, camera banding, exposure and text on the
   actual receiving equipment. Check alpha and color in each editor or OBS workflow separately.

[Browser diagnostics](live-input.md#diagnostics-and-qualification) measure delivered updates.
Physical presentation and speaker latency need independent measurements.
