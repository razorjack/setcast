# Plugin packages

Setcast loads visualizers and effects from npm packages that you install yourself and list in
`plugins:`. A project names each package once, then uses what it provides like a built-in:

```yaml
plugins:
  - setcast-viz-example
  - setcast-fx-leak
visualizer:
  name: example-pulse
effects:
  - name: leak
    warmth: 0.8
```

Each package provides exactly one visualizer or one effect. This page describes what both kinds
share: how Setcast finds and trusts packages, the package layout, names, media, saved scenes,
restarts and stored work, and every error the loader reports. The kind-specific contracts are in
[visualizer packages](visualizer-plugins.md) and [effect packages](effect-plugins.md); the latter
starts with a tutorial that builds a complete effect.

## Resolution and trust

`setcast.yaml` and `live.yaml` both accept `plugins:`. Setcast resolves each name from the
directory that holds the configuration file, using Node package resolution, so a package installed
in the project or in a directory that contains it is found. Setcast does not search a global
installation, discover packages by naming convention, download packages or run an installer.

Listing a package executes its code: the `/setcast` entry runs in Node when the project loads, and
the `/setcast/browser` entry runs in Chromium when Setcast renders. Treat plugins like any other
executable project dependency and install only packages you trust.

Entries are bare package names (`setcast-fx-leak` or `@scope/name`). Paths, URLs and version
suffixes are rejected; pin versions in the project's `package.json` and lockfile instead.

## Package layout

A package supplies two ESM entry points and uses Setcast, React and Zod as peer dependencies, so
it shares the host's single copy of each:

```json
{
  "name": "setcast-fx-leak",
  "version": "0.1.0",
  "type": "module",
  "exports": {
    "./setcast": "./schema.js",
    "./setcast/browser": "./browser.js"
  },
  "peerDependencies": {
    "@setcast/core": "0.1.0",
    "react": ">=19",
    "zod": ">=4 <5"
  }
}
```

- `./setcast` is the definition: names, the configuration schema and flags. Node imports it
  without React, a DOM or a renderer, so it must not import any of them.
- `./setcast/browser` is the drawing: a React component for a visualizer, an object of drawing
  functions for an effect. Setcast bundles it into the page that renders frames.

Setcast finds both entries with Node's `require.resolve`, even though the files are ES modules, so
each export must resolve without the `import` condition. Point each subpath at a file, as above,
or give it a `default` condition; an export with only an `import` condition fails with
`Cannot resolve plugin`.

Publish plain JavaScript. Node does not compile TypeScript or JSX inside `node_modules`, so a
package that ships `.ts` or `.jsx` sources fails to load. Compile first, or write
`React.createElement` calls as the examples do. Every file in the package must be a regular file:
Setcast hashes the package contents (see [Stored work](#stored-work)) and rejects symbolic links
outside `node_modules`.

Import only from the public entry points `@setcast/core` (isomorphic) and `@setcast/core/react`
(browser). Other paths are internal and change without notice.

## The definition

The default export of `./setcast` is a `SetcastPlugin`:

```js
export default {
  apiVersion: 1,
  effect: { name: 'leak', schema /* … */ }, // or visualizer: { name, schema, … }
  assets: ['image'], // optional
};
```

- `apiVersion` is `1`. A future incompatible contract will use a new number, so an old package
  fails with a clear error rather than misbehaving.
- Exactly one of `visualizer` or `effect`. A package that exports both, or neither, is rejected;
  publish a second package for a second contribution.
- `assets` optionally lists top-level configuration fields that hold media paths (see
  [Media](#media)).

The fields inside `visualizer` and `effect` are described on the kind's own page. TypeScript
users can import the types `SetcastPlugin`, `VisualizerPlugin` and `EffectPlugin` from
`@setcast/core`.

## Names

A name starts with a lowercase letter and uses only lowercase letters, digits and hyphens. It is
what users write as `name:` in `visualizer:` or `effects:`, and it becomes part of CSS class names.

Visualizers and effects are separate namespaces: an effect named `bloom` can sit beside the
built-in `bloom` visualizer. Within each kind, a package may not reuse a built-in name or the name
of another package the same project lists. Effects have one further rule, explained in
[effect names](effect-plugins.md#names): no effect name may be another followed by a hyphen.

Community packages use the prefixes `setcast-viz-` for visualizers and `setcast-fx-` for effects,
so they are easy to find. Setcast does not require or detect the prefix.

## Media

A plugin that draws an image or video names the configuration field in `assets` and declares it
in its schema, for example `image: z.string().optional()` with `assets: ['image']`. The user
writes a project-relative path. For a hypothetical `setcast-fx-flare` package whose `flare` effect
declares `image`:

```yaml
effects:
  - name: flare
    image: assets/flare.png
```

For each declared field, Setcast checks that the file exists inside the project before rendering,
copies it when a scene is saved, adjusts the path when a scene is recalled from another
directory, and includes the file's contents in [stored-work identity](#stored-work). Omitted or
null fields are skipped. Only top-level string fields are supported; nested fields and lists of
files are not. Because the path changes after the schema has checked it, a schema should not
constrain the path's form beyond being a string.

Draw declared media with the `Img` or `Video` wrappers or `useAsset` from `@setcast/core/react`,
which hold the frame until the file is ready. Media that belongs to the package itself should be
embedded as a data URI in its code. Network requests and undeclared files are not tracked
dependencies, so resumed or cached exports cannot notice when they change.

## Saved scenes

Saving a scene writes the package names into the scene's configuration, copies declared media
into the scene directory and writes a `package.json` with the exact version of each plugin. It
does not copy packages or `node_modules`. To use a saved scene in another project, install the
same versions there; the manifest and your lockfile record them.

## Workflows and restarts

Configured plugins work in `setcast render`, `still`, `clip`, `preview`, `play` and `live`, in
recorded `scenes:` and saved scenes, and in the optional Remotion exporter. Each project loads its
own catalog: listing a package in one project does not make its names available to another
project loaded in the same process.

Check a project and print schemas that include its plugins:

```sh
setcast validate . --json
setcast validate . --live --json
setcast schema effect --project . > effects.schema.json
setcast schema visualizer --project . > visualizers.schema.json
```

`schema --project` reads the recorded project's `plugins:` and adds the packages' schemas to the
`project`, `live`, `visualizer` and `effect` schemas. Plain `setcast schema` lists only built-ins.
Neither command renders or probes media.

Each render bundles the plugins of the project and all its recorded scenes into one browser page,
so two scenes cannot use different versions of one package. A live session bundles its root
`plugins:` list once at startup: add every package that a recalled scene needs there, even if the
first scene does not use it. Recalling a scene whose package is missing from the running bundle
fails with an error and keeps the current scene; `setcast validate --live` reports the same error
for each scene in the root's `sequence:`.

Setcast reads a package once per process. Changing a package's files, or adding a package to
`plugins:`, requires restarting `setcast preview`, `play` or `live`. Until then, a reload that
detects the change fails and keeps the previous project, rather than pairing new configuration
with old browser code.

## Stored work

`setcast render --resume` and `--cache` reuse earlier work only when nothing that affects the
output has changed. A plugin's identity is a hash of every file in its package (excluding
`node_modules`), plus the compiled browser bundle and its declared media. Editing any file of the
package invalidates stored chunks of projects that list it. A project that lists any plugin
package, in its own `plugins:` or a recorded scene's, never receives the built-in partial reuse
for announcement text edits: the page imports every listed package, and a package may read any
field of the project. Stored work is not shared across machines.

## Loader errors

Every error names the package, the offending value and what to change. Errors marked _browser_
appear in the page's console and the export's error output when the drawing is registered; the
others appear when the project loads, before anything renders.

| Error | Cause | Fix |
| --- | --- | --- |
| `plugins entries must be installed npm package names` | A path, URL or `name@version` in `plugins:` | List the bare package name; pin versions in `package.json` |
| `plugins contains a repeated package` | The same name twice | List each package once |
| `Cannot resolve plugin "…" from …` | Not installed where Node can find it from the project, or no `./setcast` and `./setcast/browser` exports | Install it in the project; add both exports |
| `Plugin "…" has no matching package.json with a version` | The resolved entry is not inside a package with that `name` and a `version` | Give the package a `package.json` with both |
| `Plugin package contains a symbolic link or special file` | A link or device file outside `node_modules` | Ship regular files |
| `Plugin "…" has an invalid /setcast default export: …` | Wrong field, missing `apiVersion: 1`, a name that breaks the name rule, or a schema that is not a Zod schema | Match the definition shape on the kind's page |
| `Plugin "…" exports both visualizer and effect` / `exports neither` | Not exactly one contribution | Export one; publish a second package for the other |
| `Plugin "…" has invalid asset fields` | `assets` repeats a field or lists `name` | List each media field once, never `name` |
| `Plugin "…" declares unknown asset field "…"` | A field in `assets` that the schema lacks | Add the field to the schema |
| `Plugin "…" has an invalid schema for "…"` | A visualizer schema that is not a JSON-compatible object with `name: z.literal(name)` | See [visualizer packages](visualizer-plugins.md) |
| `Plugin "…" provides visualizer "…", which is already a visualizer` | A built-in or another listed package has the name | Rename, or list only one of the packages |
| `Plugin "…" provides effect "…", but "…" is already an effect` | A built-in or another listed package has the name | Rename, or list only one of the packages |
| `… would own fx-…, a reaction target of "…"` | One effect name is another followed by a hyphen, such as `grain-flicker` | Rename so neither name extends the other |
| `Plugin "…" has an effect schema without name: z.literal('…')` | The schema does not fix `name` to the effect's name | Use `effectSchema(name, …)` |
| `… does not parse { name: … } to an amount from 0 to 1` | A required setting without a default, or a default `amount` that is missing, not finite or outside 0..1 | Give `amount` a default from 0 to 1; give every other setting a default or make it optional |
| `… whose scope does not accept exactly frame and art` | `scope` is not an enum of exactly `frame` and `art` | Use `EffectScopeSchema`, or remove `scope` |
| `… that JSON Schema cannot represent` / `is not an object schema` | Transforms, `preprocess`, `catch`, functions or a non-object effect schema | Use JSON-compatible Zod types in an object |
| `Plugin "…" has an invalid route at effect.routes[i]… (got …)` | A default route that fails the route schema | Write it like a `modulation:` route |
| `Plugin "…" routes effect.routes[i] to "…", outside its own targets` | A route target other than `fx-<name>` or `fx-<name>-<reaction>` with a nonempty reaction | Use the effect's own targets |
| `Plugin "…" gives effect.routes[i] scope: play` | Effects read stage modulation only | Remove `scope` |
| `Conflicting packages provide … "…": a and b` | The project and a recorded scene use different packages for one name | Use one package everywhere |
| `Plugin "…" has different contents in the project and one of its scenes` | The project and a recorded scene resolve different versions or copies of one package | Install one version where the project and all its scenes resolve it |
| `… in another scene of this project` | An effect name in one scene extends one in another scene | Rename; scenes share one bundle |
| `Plugin "…" is not in the running browser bundle` | A recalled scene needs a package that preview or live did not bundle at startup | Add it to the root `plugins:` and restart |
| `… file not found` / `… is not a file inside the project` / `Plugin media must be a nonempty project-relative file path` | A declared media field points outside the project, to a directory or a link, or is empty | Use a regular file inside the project |
| `Unknown effect "…". Available: …` (or `Unknown visualizer`) | The project uses a name its `plugins:` does not provide | Add the package to `plugins:` |
| `Theme "…" has an invalid default effect: …` | A theme names a package effect the project does not list | Add the package, or set `effects:` in the project |
| `Unknown effect "…" in the address` | A player or preview URL toggles an effect the project does not load | Choose one of the listed effects |
| `Plugin "…" changed after it was loaded` | Package files changed while the command ran | Restart the command |
| _browser_ `Effect package "…": the default export of /setcast/browser has none of filter, Under and Over` | The drawing draws nothing | Export at least one of them |
| _browser_ `Effect package "…": the default export of /setcast/browser is …, not an object` | A missing default export, or a function or array instead of an object | Export an object such as `{ Over: Leak }` |
| _browser_ `Effect package "…": the default export of /setcast/browser has a filter that is …` / `has an Over that is …` | `filter` is not a function, or `Under`/`Over` is not a React component | Export a function or component, or leave the member out |
| _browser_ `Effect package "…": the drawing has Under/Over layers, but effect.layers is not true` | Layers without the flag in `./setcast` | Add `layers: true` to the definition |
