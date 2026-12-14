# Render from a script

A Node script can load a project and render it through the same package entry points the CLI
uses. Use this when shell composition is not enough: a host that renders several variants in one
process, a custom tool that builds the configuration itself, or a job runner that reports its own
progress. Everything here works on a recorded project; live input stays in `setcast live`.

The complete example is [`examples/library/render.mjs`](../examples/library/render.mjs). Package
smoke runs it from freshly installed tarballs in CI.

## Prerequisites

- Node 26.7.0 or later.
- The packages the script imports:

  ```sh
  npm install @setcast/core @setcast/themes @setcast/renderer-browser
  ```

  npm and pnpm install their `react` and `react-dom` peers automatically.
- Pinned Chromium for the browser exporter. With the CLI installed, run `setcast browser-install`.
  Without it, call `installBrowser()` from `@setcast/renderer-browser/export` once.
- FFmpeg on `PATH` for video export. Stills do not need it.

Run the example in a copy of the repository:

```sh
vp install
vp run demo-assets
node examples/library/render.mjs examples/demo --range 0:30-0:35 --out examples/demo/out/library.mp4
```

From an installed project, copy `render.mjs` next to your `node_modules` and run
`node render.mjs <project-dir> [--config portrait.yaml] [--range 0:30-0:40] [--out set.mp4]`.

## The script, step by step

The example imports only package entry points:

```js
import { exportSettings, parseTime } from '@setcast/core';
import { loadProject, probeAudio, readWholeSet, readsWholeSet } from '@setcast/core/node';
import { themes } from '@setcast/themes';
import { render, withRenderSession } from '@setcast/renderer-browser/export';
```

Do not import files below these entry points or from `@setcast/cli`: the CLI is an application,
and its modules are not a public API.

### Load the project

```js
const loaded = await loadProject(projectDir, {
  themes,
  configFile: 'portrait.yaml',
  probeDuration: (audio, root) => probeAudio({ audio }, root),
});
for (const warning of loaded.warnings) console.warn(`warning: ${warning}`);
```

`loadProject` reads the configuration, loads the packages its `plugins:` lists, resolves the theme
and validates every asset and the finite timeline. It renders nothing. The options:

| Option | Meaning |
| --- | --- |
| `probeDuration` | Required. Returns the recording's duration in seconds. `probeAudio({ audio }, root)` is the CLI's probe. |
| `themes` | The built-in themes by name. Without it only `theme: ./file.css` and package themes resolve. |
| `configFile` | A YAML file in the project directory to read instead of `setcast.yaml`, by name only. |
| `config` | A configuration object to use instead of a file. See below. |
| `theme` | A theme to use instead of the configuration's `theme:`, like `--theme`. |
| `effects` | Effect names to apply instead of the configuration's selection. |
| `dependencies` | A `Set` that receives every input file, for a host that reloads on changes. |

The CLI prints `loaded.warnings` on stderr. A script decides where they go, but should not drop
them: they report configuration that loads but does not do what it says.

`loaded.configFile` is the name of the file read, or `null` for a project loaded from `config`.

### Read the whole set when the project needs it

```js
const project = readsWholeSet(loaded.project)
  ? await readWholeSet(loaded.project, loaded.dir)
  : loaded.project;
```

A whole-set visualizer such as `overview`, and CSS that reads `--travel-*`, need the energy of the
entire recording. `loadProject` leaves `envelope` and `travel` empty because reading a long set
takes seconds. The CLI fills them in after validating its flags; a script does the same before
rendering. Without this step those visualizers draw without the set's energy.

### Render

```js
const result = await withRenderSession(() =>
  render(project, {
    ...exportSettings(loaded.config.output),
    projectDir: loaded.dir,
    out: resolve(loaded.dir, loaded.config.output.file),
    range: [30, 40],
    signal: stop.signal,
    onProgress: ({ stage, progress }) => process.stderr.write(`\r${stage} ${progress}`),
  }),
);
```

`exportSettings` turns the configuration's `output:` block into encoder options. `range` is in
seconds, start inclusive and end exclusive; `render` clips its end to the recording, as
`setcast render --range` does, and rejects a start after it. `render` creates the output
directory, writes a temporary file beside the destination and renames it at the end, so an
existing file survives a failed export. It resolves `hardwareAcceleration: if-possible` itself,
with one test frame before capture. The CLI does the same steps; it only clips the range earlier
to print it.

`withRenderSession` shares one browser and bundle across every export inside it, and closes the
browser and removes temporary bundles when the callback settles, also on failure. A single
`render` call outside a session opens and closes its own. Render several variants or stills in
one session to start the browser once.

The CLI stops an export on Ctrl+C and still cleans up. A script does this by passing an
`AbortSignal`: the example aborts on `SIGINT`, and `render` closes its pages and encoder before
it rejects.

### Report errors

Errors a user can fix are `SetcastError`s with a `message`, a `hint` that says what to do and an
`exitCode`: 2 for configuration and usage, 1 for runtime failures. `ConfigError` adds `file` and
`issues`, one `{ path, message }` per problem, such as `output.fps`. The example prints the
message, each issue and the hint, and exits with that code. Any other error is a programming
error, so the example rethrows it and Node prints its stack.

## Variants of one project

Several configurations can share one project directory and its media, for example a 16:9 video
and a 9:16 vertical cut. Each is a YAML file beside `setcast.yaml`, selected by name:

```js
for (const configFile of ['setcast.yaml', 'portrait.yaml']) {
  const loaded = await loadProject(projectDir, { themes, configFile, probeDuration });
  // ... render as above
}
```

A variant's paths, `plugins:` entries and `scenes:` presets resolve from the project directory,
exactly as in `setcast.yaml`, so the file must sit in that directory: a name with a directory part
is rejected. Give each variant its own `output.file`; two variants with the same one overwrite
each other's export. Chunk reuse follows what each export renders:

- `render --cache` keys a video chunk by the resolved project, the encoding settings, the runtime
  and the content of every input. A variant that renders different frames never reuses another's
  chunks. Two variants that resolve to the same project, for example ones that differ only in
  `output.file`, render identical frames and reuse each other's chunks from a shared cache.
- `render --cache` keys the whole-set audio preparation by the recording's content and by which
  summaries the project needs (the envelope, the travel or both). Variants of one recording that
  need the same summaries share it whatever their output size.
- `render --resume` keeps checkpoints beside each destination (`<output>.setcast-resume`) and
  accepts them only for the same project identity, so variants with their own `output.file`
  never see each other's checkpoints.

## A configuration object

A host that builds the configuration itself passes it as `config`, in the same authoring form as
the YAML:

```js
const loaded = await loadProject(projectDir, {
  themes,
  probeDuration,
  config: {
    audio: 'assets/mix.wav',
    theme: 'afterhours',
    plays: [{ at: 0, title: 'First' }, { at: '3:20', title: 'Second' }],
    output: { width: 1080, height: 1920, file: 'out/portrait.mp4' },
  },
});
```

The object is validated by the same schema as a file. Its issues are reported under the label
`config` (`config has 1 problem`, then `output.fps: …`) instead of a file name. Relative paths and
plugin entries resolve from `projectDir`, and assets must stay inside it. `config` and
`configFile` are mutually exclusive; passing both throws a `TypeError`.

Some operations write back to a configuration file, so a project loaded from an object has
nothing for them to work on:

- `saveScene(root, project, selection, { configFile })` starts the saved scene from the file
  `configFile` names (default `setcast.yaml`). It never reads `config`. To save a scene of a
  project built from an object, write the object to a YAML file in the project directory and load
  that file instead.
- `mergeDraftAnnotations` merges into a file. With an object, `draftChanges(loaded.config, draft)`
  returns what to add, and `draftAnnotationEntry(annotation)` writes each new annotation in
  authoring form for you to append to your object.
- `dependencies` receives the project's media, CSS and package files, but no configuration file.
  A host that watches inputs reloads when its own object changes. `setcast preview` watches the
  selected configuration file because it always loads one.

## Annotations from your own detector

`setcast analyze --write` appends drafted drops and breakdowns to a configuration without
rewriting what is already there. A script with its own detector uses the same merge:

```js
import { toSeconds } from '@setcast/core';
import { mergeDraftAnnotations } from '@setcast/core/node';

const { file, changes } = await mergeDraftAnnotations(
  projectDir,
  {
    annotations: [{ kind: 'drop', at: 64.2, intensity: 0.9 }, { kind: 'breakdown', at: 210 }],
    bpm: 174,
    beatOffset: 0.12,
  },
  { configFile: 'setcast.yaml', durationSeconds: toSeconds(loaded.project.mix.duration) },
);
```

It skips a drafted annotation when a mix annotation of the same kind is written within 2 seconds,
sets `bpm` (rounded to 0.1) and `beatOffset` only when the file has no `bpm`, and keeps the
formatting of everything else. It validates the merged timeline against `durationSeconds` before
writing and writes nothing when nothing is new. `changes` lists what it added.
