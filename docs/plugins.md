# Plugin packages

Setcast loads visualizers and effects from plugin packages that a project lists in `plugins:`. A
**plugin package** (package, for short) is either a directory in or beside your project or an npm
package you installed. Each package provides one or more **plugins**: visualizers and effects that
the project then uses like built-ins. A plugin may bring a stylesheet, so it looks right without
any CSS from the project.

```yaml
plugins:
  - ./plugins/logo-pulse # a local package directory
  - setcast-fx-leak # an installed npm package
visualizer:
  name: pulse
effects:
  - name: leak
    warmth: 0.8
```

This page describes everything packages share: how Setcast finds and trusts them, their layout,
the definition and the drawings, peers, stylesheets, names, media, scenes and saved scenes,
restarts, stored work and every error the loader reports. The kind-specific contracts are in
[visualizer packages](visualizer-plugins.md) and [effect packages](effect-plugins.md); the latter
starts with a tutorial that builds a complete effect as a local package. The **host** is the
Setcast installation that runs a command, as opposed to the packages it loads.

## Entries in `plugins:`

`setcast.yaml`, `live.yaml` and a saved scene's `live.yaml` accept `plugins:`. Each entry is one
of two forms:

- An installed **package name**, such as `setcast-fx-leak` or `@scope/pulse`. Setcast resolves it
  from the directory that holds the configuration file, with Node's package resolution, so a
  package installed in the project or in a directory that contains it is found. Pin versions in
  your `package.json` and lockfile.
- A **path** to a local package directory. A path starts with `./` or `../`, uses forward slashes
  and is resolved from the directory of the configuration file that lists it. It may leave the
  project, so several projects can share `../house-plugins/leak`. Media must stay inside the
  project, because the renderer serves the project directory; plugin code is bundled rather than
  served, so it may live anywhere. The directory must not be the project directory or one of its
  ancestors, because Setcast hashes the whole package directory.

Absolute paths, `~`, backslashes, paths without a leading `./` or `../`, URLs and `name@version`
are rejected. Setcast does not search a global installation, discover packages by naming
convention, download packages or run an installer. Each package appears once in a list: two
entries that resolve to packages with the same `name`, such as `./plugins/leak` and an installed
`leak`, are an error.

Listing a package executes its code: the `./setcast` entry runs in Node when the project loads,
and the `./setcast/browser` entry runs in Chromium when Setcast renders. Treat plugins like any
other executable project dependency and list only packages you trust.

## Package layout

A local package directory and an installed package have the same layout: a `package.json` with
two ESM entry points.

```json
{
  "name": "logo-pulse",
  "type": "module",
  "exports": {
    "./setcast": "./schema.js",
    "./setcast/browser": "./browser.js"
  }
}
```

- `./setcast` is the definition: names, configuration schemas, flags and stylesheets. Node imports
  it without React, a DOM or a renderer, so it must not import any of them.
- `./setcast/browser` holds the drawings: a React component for each visualizer and an object of
  drawing functions for each effect. Setcast bundles it into the page that renders frames.
- `name` is required and follows npm's name rules. It identifies the package in errors, in the
  browser registration and in the one-version rule below. Choose a name that no installed package
  the project uses has.
- A local package's `version` is optional and reads as `0.0.0`; an installed package has one.
  `peerDependencies` are optional and ignored for a local package.

Setcast finds both entries with Node's `require.resolve` (a local package through its own name,
which is Node's package self-reference), even though the files are ES modules, so each export must
resolve without the `import` condition. Point each subpath at a file, as above, or give it a
`default` condition; an export with only an `import` condition fails as if it were missing.

Write plain JavaScript ES modules. Node does not compile TypeScript or JSX in a package, so a
package that ships `.ts` or `.jsx` sources fails to load. Compile first, or write
`React.createElement` calls as the examples do. Every file in the package must be a regular file:
Setcast hashes the package contents (see [Stored work](#stored-work)) and rejects symbolic links
outside `node_modules`.

Import only from the public entry points `@setcast/core` (isomorphic) and `@setcast/core/react`
(browser). Other paths are internal and change without notice.

Turning a local package into a published one is adding a `version` (and, for npm users,
`peerDependencies` as below) and publishing it.

## Peers come from the host

Inside a package, `@setcast/core`, `@setcast/core/*`, `react`, `react/*`, `react-dom`,
`react-dom/*`, `zod` and `zod/*` always resolve to the host's copies: in Node, for `import` and
`require` alike, and in both browser bundles (the default exporter and the optional Remotion
exporter). Consequently:

- A local package needs no `node_modules`, no install step and no links. A project directory that
  holds only `setcast.yaml`, its media and `plugins/logo-pulse/` works with a globally installed
  `setcast`.
- An installed package whose own dependency tree contains another copy of one of these packages
  still shares the host's React, the host's registries and the host's Zod classes. Setcast
  recognizes a schema only if it comes from the host's Zod, and two copies of React in one page
  break hooks; neither can happen.
- A package's declared peer range is advisory; `apiVersion` is the compatibility check. Declare
  `"@setcast/core": ">=0.1.0"`, never an exact version, together with `"react": ">=19"` and
  `"zod": ">=4 <5"` when the package imports them.
- Any other import resolves normally from the package's own location. A local package that
  imports another npm library needs that library in its own `node_modules`.

## The definition

The default export of `./setcast` is a `PackageDefinition` from `@setcast/core`: plugins listed
per kind.

```js
import { z } from 'zod';
import { effectSchema } from '@setcast/core';

export default {
  apiVersion: 1,
  visualizers: [
    {
      name: 'pulse',
      schema: z.strictObject({ name: z.literal('pulse'), image: z.string().optional() }),
      audio: true,
      assets: ['image'],
      css: './pulse.css',
    },
  ],
  effects: [{ name: 'leak', schema: effectSchema('leak', 0.5, {}), layers: true, css: './leak.css' }],
};
```

- `apiVersion` is `1`. A future incompatible contract will use a new number, so an old package
  fails with a clear error rather than misbehaving.
- `visualizers` and `effects` are optional lists, but the definition provides at least one plugin
  in total. An empty definition is an error.
- Every plugin may declare `assets`, the configuration fields that hold media paths (see
  [Media](#media)), and `css`, its [stylesheet](#stylesheets).
- The other fields of a visualizer are described in [visualizer packages](visualizer-plugins.md),
  those of an effect in [effect packages](effect-plugins.md). An unknown key in a plugin or at the
  top level is an error that lists the accepted keys.

Earlier development builds read a single `visualizer` or `effect` with `assets` beside it. A
definition that still has one of those top-level keys fails with an error that shows the same
definition rewritten in the list form.

TypeScript users can import the types `PackageDefinition`, `VisualizerDefinition` and
`EffectDefinition` from `@setcast/core`.

## The drawings

The default export of `./setcast/browser` maps each plugin's name to its drawing:

```js
export default {
  visualizers: { pulse: Pulse },
  effects: { leak: { Over: Leak, filter: leakFilter } },
};
```

- Every visualizer and effect of the definition needs its drawing, and every drawing needs its
  definition. A missing or unexpected name is an error that names the package, the kind and the
  name.
- A visualizer's drawing is a React component: a function, or what `memo`, `forwardRef` or `lazy`
  returns. An effect's drawing is an object with at least one of `filter`, `Under` and `Over`.
- Setcast registers the drawings before the page mounts. A package never calls
  `defineVisualizer`, `defineEffect` or a registry itself.

These checks run in the browser, when the drawings are registered; `setcast validate` loads only
the definition, so render a still to check the drawings.

## Stylesheets

A visualizer or an effect may name a stylesheet with `css`, a path relative to the package root:

```js
visualizers: [{ name: 'pulse', schema, css: './pulse.css' }],
```

```css
/* pulse.css */
.pulse {
  position: absolute;
  inset: auto 0 0;
  height: 12cqh;
  background: var(--accent);
}
```

- The file must be a regular `.css` file inside the package. Relative `url()` references, such as
  a font, are inlined as data URIs, as in themes.
- The stylesheet travels with the plugin's drawing in the browser bundle. It is not part of a
  scene's composed CSS, so a saved scene never stores it, and switching a theme or an effect never
  changes it.
- The stage applies the stylesheet of each plugin the current scene draws: those named in its
  `visualizer:` blocks, then those named in its `effects:`, each once. A frame's plugin CSS is
  therefore decided by what that frame draws, in a recorded render, a live recall and a replay
  alike. A package that is listed but not drawn adds no CSS. When a stylesheet declares a font,
  the frame waits for it as it waits for the theme's fonts.
- Setcast wraps each stylesheet in `@layer fallback { … }`. A normal declaration in a cascade layer
  loses to every declaration outside layers, so any rule of `base.css`, the theme or the project's
  `css:` wins over a plugin rule whatever its specificity. This is what lets a theme restyle a
  plugin. `base.css`'s structural rules for effect layers win as well (see
  [effect layers](effect-plugins.md#drawing)); a plugin that must change one of those properties
  sets it inline.
- `@import` is rejected when the project loads, because it cannot work inside the wrapped
  stylesheet.
- `!important` is rejected when the project loads, in any spelling CSS accepts (`! important`,
  `!IMPORTANT`): an important declaration in a layer would beat the theme's normal declarations.
  The check is textual after comments are removed, so the word inside a string is rejected too.

Conventions that Setcast documents but does not enforce: start every selector with the plugin's
own root class (`.sc-fx-<name>` for an effect, the component's root class for a visualizer), so
the stylesheet cannot restyle the stage; and never let CSS animation or transition carry time,
because exports render frames out of order (see [the theme contract](theme-plugin-contract.md)).
Several plugins may name the same file; the stage then applies it once per drawn plugin.

## Names

A plugin name starts with a lowercase letter and uses only lowercase letters, digits and hyphens.
It is what users write as `name:` in `visualizer:` or `effects:`, and it becomes part of CSS class
names.

Visualizers and effects are separate namespaces: an effect named `bloom` can sit beside the
built-in `bloom` visualizer. Within each kind, a name must differ from every built-in and from
every other plugin of the packages the project lists, including the other plugins of the same
package. Effects have one further rule, explained in [effect names](effect-plugins.md#names): no
effect name may be another followed by a hyphen, also between two effects of one package.

Community packages use the prefixes `setcast-viz-` for visualizers, `setcast-fx-` for effects and
`setcast-pack-` for packages of several kinds, so they are easy to find. Setcast does not require
or detect the prefix.

## Media

A plugin that draws an image or video names the configuration field in its `assets` and declares
it in its schema, for example `image: z.string().optional()` with `assets: ['image']`. The user
writes a project-relative path. For a hypothetical `flare` effect that declares `image`:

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
embedded as a data URI in its code or referenced from its stylesheet. Network requests and
undeclared files are not tracked dependencies, so resumed or cached exports cannot notice when they
change.

## Scenes and saved scenes

A recorded project and all its `scenes:` render through one browser bundle, which imports each
package once. Therefore:

- **One version per package.** The project and all its scenes must load identical contents for
  each package name, whether a list names it by path or by package name. Entries that reach the
  same package with the same contents count once, however they are spelled; the same name with
  different contents is an error.
- **A scene lists the packages it uses.** It does not inherit the root's list. One exception: when
  a viewer switches on an effect of a root package for every scene, in the player or the preview,
  each recorded scene loads that package beside its own and gains only its effects. The package's
  visualizers are not added to the scene.

Saving a scene writes its `plugins:` list with each package once, in the order it was listed. A
path entry is rewritten so that it names the same directory from the saved scene's directory; in
a project that lists `./plugins/logo-pulse`, it usually becomes `../plugins/logo-pulse`. The same
rewriting happens wherever Setcast moves a scene's configuration: recorded scenes copied into a
saved scene, journal scene snapshots, and `setcast replay`, which copies each snapshot into the
replay project and lifts the first one into the replay's `setcast.yaml`.

Local packages are not copied into a saved scene, and neither are installed packages or
`node_modules`. The saved scene's `package.json` records the exact version of each installed
package; to use the scene in another project, install the same versions there and keep local
package directories where its paths point.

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

A live session bundles its root `plugins:` list once at startup: list every package that a
recalled scene needs there, even if the first scene does not draw it. Recalling a scene whose
package is missing from the running bundle fails with an error and keeps the current scene;
`setcast validate --live` reports the same error for each scene in the root's `sequence:`.

Setcast reads a package once per process. Changing a package's files, or adding a package to
`plugins:`, requires restarting `setcast preview`, `play` or `live`. Until then, a reload that
detects the change fails and keeps the previous project, rather than pairing new configuration
with old browser code. A command that starts a fresh process, such as `setcast still`, always
reads the current files.

## Stored work

`setcast render --resume` and `--cache` reuse earlier work only when nothing that affects the
output has changed. A package's identity is a hash of every file in it (excluding `node_modules`),
plus the compiled browser bundle and the plugins' declared media. Editing any file of the package,
including a stylesheet, invalidates stored chunks of projects that list it. A project that lists
any plugin package, in its own `plugins:` or a recorded scene's, never receives the built-in
partial reuse for announcement text edits: the page imports every listed package, and a package
may read any field of the project. Stored work is not shared across machines.

## Loader errors

Every error names the package, the offending value and what to change. Errors marked _browser_
appear in the page's console and the export's error output when the drawings are registered; the
others appear when the project loads, before anything renders.

| Error | Cause | Fix |
| --- | --- | --- |
| `plugins entry "…" is neither an installed package name nor a local package path` | An absolute path, `~`, a backslash, a path without `./` or `../`, a URL or `name@version` | List a package name, or a path that starts with `./` or `../` and uses forward slashes |
| `plugins contains a repeated entry` | The same entry twice | List each package once |
| `plugins lists package "…" twice: as … and as …` | Two entries, such as a path and a name, resolve to packages with the same `name` | Keep one of the entries |
| `Cannot resolve plugin "…" from …` | An installed package that Node cannot find from the configuration file's directory, or that lacks a `./setcast` or `./setcast/browser` export | Install it in the project; add both exports |
| `Plugin "…" has no matching package.json with a version` | The resolved entry of an installed package is not inside a package with that `name` and a `version` | Give the package a `package.json` with both |
| `Plugin package … does not exist` | No directory at the path | Create the package directory, or correct the path; it is relative to the listing file's directory |
| `Plugin package … is not a directory` | The path names a file | List the directory that holds the package's `package.json` |
| `Plugin package … is the project directory or contains it` | The path is `./`, `../` or another ancestor of the configuration file's directory | Keep the package in its own directory, such as `./plugins/leak` |
| `Plugin package … has no package.json` | A local package directory without `package.json` | Add one with `name`, `type: module` and `exports` |
| `Plugin package … has no name` / `has an invalid name "…"` | `name` is missing or breaks npm's name rules | Give it an npm package name |
| `Plugin package … ("…") does not export ./setcast` / `./setcast/browser` | A local package without `exports`, or without one of the two subpaths | Add both subpaths to `exports`, each pointing at a file |
| `… is not valid JSON` | A `package.json` that does not parse | Fix its syntax |
| `Plugin package contains a symbolic link or special file` | A link or device file outside `node_modules` | Ship regular files |
| `Plugin "…" has an invalid /setcast default export: …` | Wrong field type, missing `apiVersion: 1`, a name that breaks the name rule, a schema that is not built with the host's Zod, or an unknown key in a plugin or at the top level | Match [the definition](#the-definition) |
| `Plugin "…" provides no plugins` | `visualizers` and `effects` are both missing or empty | List at least one plugin |
| `Plugin "…" uses the single-plugin definition form` | A top-level `visualizer`, `effect` or `assets` key | Rewrite as the hint shows: lists per kind, `assets` inside each plugin |
| `Plugin "…" gives … the stylesheet "…", which is outside the package` / `which is not a .css file` / `which does not exist` | A `css` path that leaves the package, names another file type or a missing file | Point `css` at a `.css` file inside the package |
| `Plugin "…" gives … the stylesheet "…", which contains @import` | `@import` in a plugin stylesheet | Copy the imported rules into the stylesheet |
| `Plugin "…" gives … the stylesheet "…", which contains !important` | `!important` in any spelling, also inside a string | Remove it; raise specificity or set the property inline |
| `Plugin "…" declares unknown asset field "…" for … "…"` | A field in `assets` that the plugin's schema lacks | Add the field to the schema |
| `Plugin "…" has an invalid schema for "…"` | A visualizer schema that is not a JSON-compatible object with `name: z.literal(name)` | See [visualizer packages](visualizer-plugins.md) |
| `Plugin "…" provides visualizer "…", which is already a visualizer` | A built-in, another plugin of the package or another listed package has the name | Rename, or list only one of the packages |
| `Plugin "…" provides effect "…", but "…" is already an effect` | A built-in, another plugin of the package or another listed package has the name | Rename, or list only one of the packages |
| `… would own fx-…, a reaction target of "…"` | One effect name is another followed by a hyphen, such as `grain-flicker` | Rename so neither name extends the other |
| `Plugin "…" has an effect schema without name: z.literal('…')` | The schema does not fix `name` to the effect's name | Use `effectSchema(name, …)` |
| `… does not parse { name: … } to an amount from 0 to 1` | A required setting without a default, or a default `amount` that is missing, not finite or outside 0..1 | Give `amount` a default from 0 to 1; give every other setting a default or make it optional |
| `… whose scope does not accept exactly frame and art` | `scope` is not an enum of exactly `frame` and `art` | Use `EffectScopeSchema`, or remove `scope` |
| `… that JSON Schema cannot represent` / `is not an object schema` | Transforms, `preprocess`, `catch`, functions or a non-object effect schema | Use JSON-compatible Zod types in an object |
| `Plugin "…" has an invalid route at <effect>.routes[i]… (got …)` | A default route that fails the route schema | Write it like a `modulation:` route |
| `Plugin "…" routes <effect>.routes[i] to "…", outside its own targets` | A route target other than `fx-<name>` or `fx-<name>-<reaction>` with a nonempty reaction | Use the effect's own targets |
| `Plugin "…" gives <effect>.routes[i] scope: play` | Effects read stage modulation only | Remove `scope` |
| `Conflicting packages provide … "…": a and b` | The project and a recorded scene use different packages for one plugin name | Use one package everywhere |
| `Plugin "…" has different contents in the project and one of its scenes` | The project and a recorded scene reach different versions or copies of one package name | Load one copy: install one version, or list the same directory |
| `… in another scene of this project` | An effect name in one scene extends one in another scene | Rename; scenes share one bundle |
| `Plugin "…" is not in the running browser bundle` | A recalled scene needs a package that preview or live did not bundle at startup | Add it to the root `plugins:` and restart |
| `… file not found` / `… is not a file inside the project` / `Plugin media must be a nonempty project-relative file path` | A declared media field points outside the project, to a directory or a link, or is empty | Use a regular file inside the project |
| `Unknown effect "…". Available: …` (or `Unknown visualizer`) | The project uses a name its `plugins:` does not provide | Add the package to `plugins:` |
| `Theme "…" has an invalid default effect: …` | A theme names a package effect the project does not list | Add the package, or set `effects:` in the project |
| `Unknown effect "…" in the address` | A player or preview URL toggles an effect the project does not load | Choose one of the listed effects |
| `Plugin "…" changed after it was loaded` | Package files changed while the command ran | Restart the command |
| _browser_ `Plugin package "…": the default export of /setcast/browser is …, not an object` / `has an unknown key "…"` / `has visualizers that is …` | A missing default export, a function or array, or a key other than `visualizers` and `effects` | Export `{ visualizers: { … }, effects: { … } }` |
| _browser_ `Plugin package "…" defines visualizer "…" in /setcast, but /setcast/browser has no visualizers.… drawing` (or `effect`) | A defined plugin without a drawing | Add its drawing to the map |
| _browser_ `Plugin package "…" draws effect "…" in /setcast/browser, but /setcast defines no effect of that name` (or `visualizer`) | A drawing without a definition | Define the plugin, or remove the drawing |
| _browser_ `Plugin package "…": visualizers.… in /setcast/browser is …, not a React component` | A visualizer drawing that is not a function, `memo`, `forwardRef` or `lazy` component | Export a component |
| _browser_ `Plugin package "…": effects.… in /setcast/browser has none of filter, Under and Over` / `is …, not an object` | An effect drawing that draws nothing or is not an object | Give it at least one of `filter`, `Under` and `Over` |
| _browser_ `Plugin package "…": effects.… in /setcast/browser has a filter that is …` / `has an Over that is …` | `filter` is not a function, or `Under`/`Over` is not a React component | Export a function or component, or leave the member out |
| _browser_ `Plugin package "…": effects.… in /setcast/browser has Over layers, but the effect's layers is not true` | Layers without the flag in `./setcast` | Add `layers: true` to the effect |
