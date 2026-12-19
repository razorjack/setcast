# Working on Setcast

Setcast draws DJ visuals from a recorded mix or live input. Start with the
[architecture](docs/architecture.md) for the path from YAML to a frame. The
[documentation index](docs/README.md) maps tasks to guides and reference material.

## Before editing

- Read this file and the relevant guide below. Check the current implementation and working tree.
  Preserve local work. Keep private masters, artwork, generated exports and local `demos/` out of Git.
- Use the [roadmap](docs/rendering-and-live-roadmap.md) for priorities and acceptance criteria.
  Historical reports describe specific runs. They do not assign work or change defaults.
  Browser is the pre-release default. Keep the outstanding Linux and Windows checks explicit.
- Record new constraints or non-obvious decisions in the relevant guide, close to the test or
  command that demonstrates them. Update this map if the workflow or a project-wide rule changes.
  Preserve the bytes of archived evidence under `docs/research/`.
- Keep `CLAUDE.md` as a single import of this file. No AI attribution in commits or pull requests.
  Use spaced en dashes in prose and ASCII punctuation in code.

## Find the right contract

| Change | Read first |
| --- | --- |
| Setup, CI, packaging, Windows | [Development and verification](docs/development.md) |
| Project, CLI, schemas | [Recorded projects](docs/recorded-projects.md), [configuration](docs/configuration-schemas.md), [library](docs/library.md) |
| Credits, chapters, annotations | [Mix model](docs/dj-mix-model.md), [glossary](docs/glossary.md) |
| Theme, layout, art, visualizers | [CSS contract](docs/theme-plugin-contract.md), [theme checks](docs/theme-development.md) |
| Effects, routes, shaders | [Effects](docs/effects.md), [modulation](docs/modulation.md), [GPU](docs/gpu-visualizer.md) |
| Plugin loading, bundling, scene copies | [Packages](docs/plugins.md), [implementation notes](docs/implementation.md#packages-and-scenes) |
| Player, preview, export, readiness | [Frame delivery](docs/implementation.md#frame-delivery), [exporter](docs/browser-renderer.md), [acceptance](scripts/export-acceptance/README.md) |
| Capture, controls, journal, replay | [Live input](docs/live-input.md), [performance](docs/live-performance.md), [events](docs/live-events.md), [live invariants](docs/implementation.md#live-capture) |

Use the [glossary](docs/glossary.md) in code, docs and messages. A listing sets tracklist
position. Contributions say when a play is heard. An external event can fire a live cue.
Replay maps that cue to a recorded annotation.

## Run and verify

Use Node from `.node-version` and standalone Vite+. On Windows use
[the development shell](docs/windows.md). From a fresh checkout with FFmpeg on PATH, run
`vp install --frozen-lockfile`, `vp exec setcast browser-install` and `vp run demo-assets`.
Workspace exports point to TypeScript sources. Keep development build-free.

- Iterate with `vp check && vp test`. Use the project's formatter. A global npm copy of
  `vite-plus` can split Vitest's state. Use `./node_modules/.bin/vp` to confirm.
- Before finishing or committing a feature, refactor, theme or multi-file change, run
  `vp run ready` and read the result. It runs checks, tests, dependency isolation and a real
  smoke render. Fix failures or report the failing command and output. A failed run is incomplete.
- For exporter, media or readiness changes run [both acceptance suites](docs/development.md#export-and-readiness).
  Inspect actual images for theme changes. Run installed-package checks for packaging changes
  and before release. See [focused checks](docs/development.md#focused-checks) for other changes.

## Renderer independence

1. Only `packages/renderer-remotion` may import Remotion. Keep the lint restriction and
   `vp run ban-check`. The CLI loads the selected adapter. Never silently change exporters.
   Keep FFmpeg a subprocess. Keep Remotion at the qualified pin until separately tested.
2. Setcast owns `RenderFrame`, audio features, motion and timeline queries. Components read
   Setcast hooks. Derive each picture from explicit time, including on backward seeks, independent
   workers and scene remounts. Never use CSS animation progress or prior paint as musical time.
3. Use `Img`, `Video`, `useAsset` and font readiness from `@setcast/core/react`. Hold through
   the React commit that makes the prepared asset visible. Never replace readiness with a sleep.
4. Keep appearance in CSS and behavior configurable in YAML. Expose time and modulation through
   custom properties. Prefer declarative controls before adding a plugin API.
5. Keep `@setcast/core` pure and free of React and Node imports. Use its `/react`, `/media`
   and `/node` entry points at the appropriate boundaries. Import other packages by public
   entry point. Keep live capture independent of scene readiness and operator placement.

## Code conventions

- Use the modern JS, Node, React and CSS platform before adding dependencies. TypeScript must
  remain erasable. Include source extensions on relative imports. Keep CLI orchestration thin.
- Choose precise domain names and units. Reserve single letters for short formulas and indices.
  Prefer plain functions with one responsibility. Keep helpers local until reuse warrants moving them.
- Parse and validate at boundaries. Separate pure calculations from I/O. Use guard clauses,
  named intermediate values and short callbacks. Avoid nested ternaries, conditional object
  spreads and helpers that only forward arguments. Comment only non-obvious constraints.
- Respect [lint limits](vite.config.ts). Use an options object beyond four arguments.
  Production functions normally stay within 50 lines and complexity 15. Document any local
  exception for a linear numerical algorithm that splitting would obscure. Reread changed bodies.
- Test behavior where mistakes are expensive, especially parsing, schemas, time, motion,
  modulation and resource ownership. Avoid JSX appearance snapshots. Preserve existing
  pixel, audio, failure and resource assertions.

## Errors and terminal output

- Check invalid inputs before expensive work. Name the offending value and location, explain
  the failure and give a correction. List short sets of choices. Write explicit Zod messages.
  Use `SetcastError(message, hint)` or aggregate configuration issues in `ConfigError`.
  Test messages and hints where cheap.
- For broken programmer contracts throw an ordinary `Error`, `TypeError` or `RangeError` with
  the operation, received input and expected contract. Keep the stack. Translate only known
  dependency failures at the boundary, preserve `cause` and rethrow unknown failures unchanged.
- Reject out-of-range times except where clipping is documented. Warn on stderr when a valid
  request has an unexpected consequence. Keep stdout usable for piping YAML, JSON and chapters.
  Usage/configuration failures exit 2, runtime failures exit 1. `SETCAST_DEBUG=1` prints causes.
  Keep terminal links and progress escapes within the allowlists in `packages/cli/src/terminal.ts`.
