# Extensibility design

Status: accepted after two review passes; all eight phases are implemented (see the table below). Written 1 December 2026 against `907322d`.

Setcast should be a framework that a programming-capable user, often working through an AI agent,
can extend without forking it. Visualizers and effects can already come from installed packages
(`docs/plugins.md`). This document designs the remaining extension points and the order in which
they are built. It follows the research report of 1 December 2026, whose findings are summarized
under each phase.

Each phase is implemented by one worker thread. A worker reads `AGENTS.md`, this document in
full, then the code its phase names.

## How to work from this document

- Implement only your phase. Later phases depend on the contracts of earlier ones, so do not
  change a contract of another phase; report the conflict in your handoff.
- Sections named **Contract** are binding: names, shapes, grammar and observable behavior. Sections
  named **Implementation notes** describe the intended mechanism and the code that changes. If the
  code makes a note wrong, keep the contract, choose the simplest mechanism that satisfies it and
  state the departure in the handoff.
- Every item marked **Verify** was not executed by the designer. Check it first; if it fails, stop
  and report before inventing a different contract.
- Each phase ends by updating the status table below with its commit range, moving its decisions
  into `AGENTS.md` (Decisions, glossary, plugin registry list) and updating the roadmap lines the
  phase changes (see [Records this design changes](#records-this-design-changes)).
- The binding code values and error rules of `AGENTS.md` apply. Every invalid state listed here
  gets a written three-part error. Tests cover schemas, parsers, resolution rules and pure math,
  with message assertions; nothing tests JSX appearance.

| Phase | Subject | Status |
| --- | --- | --- |
| 1 | Plugin packages: several plugins, local directories, host peers, stylesheets | done (`3da1ffe`..`8b6f088`) |
| 2 | Theme plugins, `extends`, importer plugins, printed appearance | done (`9179cd5`..`73b489c`) |
| 3 | Route sources: custom annotation kinds and frequency bands | done (`3a9b323`..`da60606`) |
| 4 | Live controls as route sources | done (`30342e5`..`2fd4cc4`) |
| 5 | Configuration variants and library use | done (`26974f1`..`eed91ae`) |
| 6 | Overlays | done (`f1eb79c`..`5ff3fc6`) |
| 7 | Live cues on stage | done (`211a782`..`21d06cf`) |
| 8 | External events | done (`b638dfa`..`527d509`) |

## Goals

1. A user can add a visualizer, effect, theme, overlay or importer for one project, or share it as
   a package, without editing Setcast's source.
2. YAML and CSS reach more of what code can already reach: custom annotation kinds, a chosen
   frequency band, a live knob.
3. A script can drive the pipeline through documented entry points.
4. The existing contracts hold: CSS owns appearance, time is explicit, plugins never import a
   renderer, every frame renders on its own, and one browser bundle serves a project and its scenes.

## Non-goals

These stay closed. The reason is recorded so the question is not reopened without new evidence.

- **Renderers and encoders as plugins.** An exporter must implement readiness, plugin bundling,
  resume and cache identity, and each needs platform qualification. A host can call its own
  `Exporter` through the library. Other codecs are a transcode of the ProRes or H.264 output.
- **CLI commands and hooks from packages.** Shell composition and library use (phase 5) cover them.
- **Controls in the player, preview or operator panel from packages.** If plugin parameters ever
  need live controls, they are generated from the plugin's schema, not supplied as UI code.
- **Replacing built-in stage components.** Their DOM is the CSS contract of sixteen themes. A user
  hides them (`panel: false`, `tracklist: false`, CSS) and adds an overlay (phase 6).
- **Configuration as code.** YAML keeps `analyze --write`, `import --write`, Save scene, JSON
  Schemas and validation paths working. Logic belongs in a script that writes YAML, or in a
  library host that passes a configuration object (phase 5).
- **Top-level configuration keys from packages.** Package settings live in their own
  `visualizer:` or `effects:` block. Free-form data uses the existing namespaced `extensions:`.
- **Custom modulation curves and plugin-defined route sources.** CSS math on `--mod-*` and the
  sources of phases 3 and 4 cover the requests found. A plugin-defined source would make the route
  schema depend on the project's catalog everywhere it is used statically.
- **Generative backgrounds as a kind.** A full-frame visualizer already is one.
- **Reloading a changed package without a restart**, and **TypeScript or JSX inside packages.**
  Both are real friction for a person iterating in the player. An agent that checks with
  `setcast still` starts a fresh process each time and is unaffected. They can follow once the
  contracts below have users.

## Terms

`AGENTS.md` already uses **contribution** for the mix model and `extensions:` for namespaced data,
so neither names anything here. Add these to the glossary in phase 1:

- **plugin package**: what one `plugins:` entry names, either an installed npm package or a local
  directory. Short form: package.
- **plugin**: one visualizer, effect, theme or importer that a package provides. Not
  "contribution" or "extension".
- **host**: the Setcast installation that runs a command, as opposed to the packages it loads.

---

## Phase 1: plugin packages

Findings addressed: every one-off plugin must be packaged and linked into `node_modules` by hand
(gap 1); a package draws nothing until the user writes CSS (gap 3); a look made of a visualizer and
an effect is two packages (gap 5); the example pins the `@setcast/core` peer to one exact version.

### Contract

#### The definition

The default export of a package's `./setcast` entry becomes a list of plugins per kind. This
replaces the singular `visualizer` / `effect` form. `apiVersion` stays `1`: no release has shipped
the earlier form, and the docs, example and fixtures change with it.

```js
export default {
  apiVersion: 1,
  visualizers: [{ name: 'pulse', schema, audio: true, wholeSet: false, assets: ['image'], css: './pulse.css' }],
  effects: [{ name: 'leak', schema, routes, layers: true, travel: false, assets: [], css: './leak.css' }],
  // phase 2 adds: themes, importers
};
```

- At least one plugin in total. Every list is optional. An empty definition is an error.
- `assets` moves from the definition's top level to each visualizer and effect, with its present
  meaning and checks.
- Each plugin's fields are otherwise unchanged from `docs/visualizer-plugins.md` and
  `docs/effect-plugins.md`.
- Names are unique per kind across the built-ins and every package the project lists, as today.
  The effect rule that no name may be another followed by a hyphen also applies between effects of
  one package.
- A definition that still has a top-level `visualizer`, `effect` or `assets` key fails with an
  error that shows the same definition rewritten in the list form.

The default export of `./setcast/browser` becomes a map of drawings by name:

```js
export default {
  visualizers: { pulse: Pulse },
  effects: { leak: { Over: Leak, filter: leakFilter } },
};
```

- The entry is required when the package has a visualizer or an effect, and is not resolved
  otherwise (theme-only and importer-only packages have none).
- Every visualizer and effect in the definition needs its drawing, and every drawing needs its
  definition. A missing or unexpected name is a browser registration error that names the package,
  the kind and the name. The existing drawing checks for effects stay; a visualizer drawing must be
  a React component (function, `memo`, `forwardRef` or `lazy`), with the same style of error.

#### Entries in `plugins:`

An entry is an installed package name, as today, or a **path** to a local package directory.

- A path starts with `./` or `../`, uses forward slashes and is resolved from the directory of the
  configuration file that lists it (`setcast.yaml`, `live.yaml`, a saved scene's `live.yaml`).
- A path may leave the project directory, so several projects can share `../house-plugins/leak`.
  Media must stay inside the project because the renderer serves the project directory; plugin
  code is bundled, not served, so that restriction does not apply to it.
- Absolute paths, `~`, backslashes, URLs and `name@version` are rejected with an error that says
  which forms are accepted.
- The directory must not be the project directory or one of its ancestors: the loader hashes the
  whole package directory, and a project is not a package.

A local package directory has the same layout as an installed package:

```json
{
  "name": "logo-pulse",
  "type": "module",
  "exports": { "./setcast": "./schema.js", "./setcast/browser": "./browser.js" }
}
```

- `name` is required and follows npm's name rules. It identifies the package in errors, in
  registration and in the one-version rule. `version` is optional and reads as `0.0.0`.
- `peerDependencies` are optional and ignored for a local package.
- The same file rules apply: plain JavaScript ES modules, regular files only.
- Turning a local package into a published one is adding a version and publishing it.

Two entries of one project that resolve to packages with the same `name` are an error.

#### Package identity across a project and its scenes

- The one-version rule is keyed by package name and applies to every package that provides a
  visualizer or an effect: the project and all its scenes must load identical contents (digest)
  for that name, whether it came from a path or from `node_modules`, because one browser bundle
  imports each such package once.
- A package that provides only themes or importers never reaches the browser. It is exempt from
  the one-version rule and is not recorded in `ResolvedProject.plugins`. A flattened appearance
  (a saved scene's own configuration, a journal snapshot, a replay root) does not list it, because
  the stored CSS and explicit blocks already contain everything its theme supplied. A scene
  directory that is copied with its authored YAML keeps its own entries, with paths rewritten.
- A scene lists the packages it uses, as today; it does not inherit the root's list. The one
  existing exception stays and is narrowed: when a viewer switches on an effect of a root package
  for every scene, each recorded scene loads that package beside its own (`effectPackages`) and
  gains **only its effects**: their catalog entries and records. The package's visualizers and
  themes are not added to the scene. The preview's revision comparison, which sets aside the
  root's effect records, then keeps working for a package that provides several plugins.
- Entries that resolve to the same package name with the same contents count once, whichever
  configuration listed them and however they were spelled. The same name with different contents
  is the one-version error.
- Wherever a package list is written (`plugins:` in a saved scene, a replay project), each package
  appears once, in the order it was listed, even when it provides several plugins.

#### Peers come from the host

Inside a package, `@setcast/core`, `@setcast/core/*`, `react`, `react/*`, `react-dom`,
`react-dom/*`, `zod` and `zod/*` always resolve to the host's copies, in Node and in both browser
bundles. This is already true of the Vite bundle (`resolve.dedupe`). It becomes true in Node and in
the Remotion bundle.

Consequences that are part of the contract:

- A local package needs no `node_modules`, no install step and no links. A project directory that
  holds only `setcast.yaml`, media and `plugins/logo-pulse/` works with a globally installed CLI.
- An installed package whose own dependency tree contains another copy of a peer still shares the
  host's schema classes and registries.
- A package's declared peer range is advisory. `apiVersion` is the compatibility check. The docs,
  example and fixtures declare `"@setcast/core": ">=0.1.0"`, never an exact version.
- Imports of anything else resolve normally from the package's own location.

#### Plugin stylesheets

A visualizer or effect may name a stylesheet: `css: './pulse.css'`, relative to the package root.

- The file must be a regular `.css` file inside the package. Relative `url()` references are
  inlined as data URIs, as in themes.
- A plugin's stylesheet travels with its drawing in the browser bundle. It is not part of a
  scene's composed CSS (`SceneAppearance.css`), so it is never stored in a saved scene and never
  changes when a viewer switches a theme or an effect.
- The stage applies the stylesheet of each plugin the current scene draws: the plugins named in
  its `visualizer:` blocks, then those in its `effects:`, each once. A frame's plugin CSS is
  therefore decided by what that frame draws, in a recorded render, a live recall and a replay
  alike. A package that is listed but not drawn contributes no CSS.
- Setcast wraps each stylesheet in `@layer fallback { … }`. A normal declaration in a layer loses
  to every unlayered one, so any rule of `base.css`, the theme or the project wins over it
  whatever its specificity, as with the tracklist's fallback look. `base.css`'s structural rules
  for `.sc-fx` win as well; a plugin that must change one of those properties sets it inline.
- `@import` is rejected at load, since it cannot work inside the wrapped stylesheet.
- `!important` is rejected at load, in any spelling CSS accepts (`! important`, `!IMPORTANT`): an
  important declaration in a layer beats a normal unlayered one, which would break the promise
  that theme and project rules win. The check is textual, after comments are removed, so the word
  inside a string is rejected too.
- Documented, not enforced: selectors start with the plugin's own root class (`.sc-fx-<name>` for
  an effect, the component's root class for a visualizer); the theme contract's rule that CSS
  animation and transition never carry time applies.

#### Saved scenes

- A saved scene's `plugins:` lists each package by its entry. A path entry is rewritten so that it
  resolves from the scene's directory to the same package directory (it usually becomes
  `../plugins/logo-pulse`).
- Local packages are not copied into the scene, as installed packages are not. The scene's
  `package.json` records installed packages only.
- Invariant: wherever Setcast writes or copies a scene's YAML to another directory, or loads a
  package list from another directory, each path entry is rewritten to keep naming the same
  directory. Known sites: `appearanceConfig`, `copyScenes` and `rewriteScene` in `save-scene.ts`;
  journal scene snapshots; the selected effect packages passed to `loadScenes`; `resolveFrom` in
  `rebaseScene`; and `setcast replay`, which copies each snapshot into `replay-*/scenes/<index>`
  and then lifts the first scene's appearance into the replay root, moving the reference twice
  (`packages/cli/src/commands/replay.ts`).

### Errors

Add to the loader error table in `docs/plugins.md`, each with package, offending value and fix:

- an entry that is neither a package name nor a `./` or `../` path;
- a path that does not exist, is not a directory, or is the project directory or an ancestor;
- a local package without `package.json`, without `name`, or without the needed `exports`;
- two entries that resolve to the same package name;
- an empty definition; the singular form; an unknown key in a plugin;
- `css` that leaves the package, is missing, is not `.css`, or contains `@import` or `!important`;
- a drawing map that lacks a defined plugin or names an undefined one (browser);
- a visualizer drawing that is not a component (browser).

### Implementation notes

- `packages/core/src/plugins.ts`: `PluginsSchema` accepts both entry forms. Keep one
  `ResolvedPlugin` record **per plugin** (`kind`, `name`, traits, `assets`) with the shared package
  fields; add `entry`, the string as listed. `findPlugin`, `pluginAssets` and the catalogs keep
  working by kind and name. Only visualizer and effect plugins are recorded in
  `ResolvedProject.plugins`, because only they reach the browser. Rename `SetcastPlugin` to
  `PackageDefinition`; export the per-kind definition types.
- `packages/core/src/node/plugins.ts`: `loadPlugins(root, entries, dependencies)` returns the
  catalogs and the plugin records, and checks each stylesheet. A local package resolves through Node's package
  self-reference: `createRequire(join(directory, 'package.json')).resolve('<name>/setcast')`. The
  designer checked this on Node 26.7.0. `pluginRegistration` groups records by package, imports
  each package's two entries once and registers each plugin; add a checked
  `definePluginVisualizer` beside `definePluginEffect`, whose signature takes one effect
  definition.
- Host peers in Node: one `module.registerHooks` resolve hook, installed by the loader on first
  use, active only when the importing file's real path is inside a loaded package root and the
  specifier is a peer. On Node 26.7.0 the hook sees both `import` and `require`. Rewriting the
  hook's `parentURL` redirects ESM resolution but not CommonJS `require` (checked in review: the
  `require` still fails from the original caller). The hook therefore resolves the peer itself
  against a host anchor, with the host's ESM resolver for an `import` and
  `createRequire(hostAnchor).resolve` for a `require`, keeping subpaths and export conditions, and
  returns that URL with `shortCircuit: true`. **Verify** in an installed fixture whose package
  carries its own conflicting copy of a peer that the package receives the host's module instance
  in each module system, and that the test runner tolerates the process-wide hook.
- Scene loading: `effectPackages` stays. A package loaded into a scene only through it adds its
  effects alone to the scene's catalog and records. The preview's effect-variant comparison
  (`packages/renderer-browser/src/preview/effect-variant.ts`) and its check for a real concurrent
  edit of CSS or configuration stay as they are.
- Stylesheets: `pluginRegistration` reads each plugin's stylesheet (`loadCss`, then the layer
  wrapper) and passes the text to the plugin's registration, so the browser registries hold it
  beside the drawing. `Stage` renders one `<style>` per drawn plugin before the scene's own, and
  passes the same text to `useFontsReady`, so a font a plugin declares holds the frame. The
  browser bundle's hash and the package digest already enter resume and cache identity.
- Host peers in Remotion: **Verify** how the adapter's webpack bundle resolves `react` for a file
  outside every `node_modules` tree, and add the resolution rule (for example aliases through the
  bundler's override) so the contract holds there.
- The announcement-only cache reuse rule stays keyed on `ResolvedProject.plugins`.
- `setcast schema --project` and `validate` keep their mechanics.
- Rewrite `examples/setcast-fx-leak` and both fixtures in the new form. Move the leak's inline
  layout styles that a theme might restyle into `leak.css`, as the worked example of `css`.

### Docs

Rewrite `docs/plugins.md` (entries, local packages, host peers, stylesheets, several plugins, the
error table), and update `docs/effect-plugins.md` and `docs/visualizer-plugins.md`. The effect
tutorial's install step becomes: create a directory in the project, list `./plugins/leak`, run
`setcast still`. Remove the symlink instructions.

### Verification

- Unit tests: entry schema, local package resolution, name conflicts, definition checks, the old
  form's error, the stylesheet checks (`@import`, the spellings of `!important`), path rewriting
  for saved scenes, a saved package with two plugins written once, and the same package reached
  through two spellings counted once.
- A local package that provides one visualizer and one effect, carried through a journal scene
  snapshot, `setcast replay` and a load from the replay root.
- Preview: with that package listed by the root and a recorded scene that does not list it, switch
  its effect on and off; the variant must load, the scene must draw the effect with its
  stylesheet, and the scene must not gain the package's visualizer.
- Two saved scenes that draw different packages, recalled live and replayed: the later scene's
  plugin CSS is the same in both, and holds nothing from the first scene's package.
- A plugin stylesheet that declares a font: the first frame waits for it.
- `vp run package-smoke`: an installed CLI renders a project in a temporary directory that has no
  `node_modules` and lists a local package; a package with one visualizer and one effect; a plugin
  stylesheet that a theme rule overrides. Run it with `--browser` and with the Remotion adapter.
- `packages/renderer-browser/bench/worker-frames.ts` for the leak and the fixtures at 1, 2 and 4
  workers, as in the effect package work.
- `vp run ready`, `vp run export-acceptance` for both adapters.

---

## Phase 2: theme plugins, `extends`, importer plugins, printed appearance

Findings addressed: a theme from a package works only as a bare `.css` path, which drops its
patch, default visualizers, effects and tracklist counts and names the stage class `theme-theme`
(gap 2); a derived theme means copying `theme.css` and its fonts; `visualizer:` and `effects:`
replace a theme's defaults wholesale and no command prints those defaults; a package cannot add a
tracklist importer (gap 11).

### Contract

#### Theme plugins

```js
export default {
  apiVersion: 1,
  themes: [
    {
      name: 'foundry',
      description: 'Cast iron and sodium light',
      css: './theme.css',
      extends: 'sterile-tech', // optional
      modulation: [/* routes, as in a Theme */],
      visualizer: [/* blocks, as visualizer: */],
      effects: [/* blocks, as effects: */],
      tracklist: { before: 1, after: 3 },
    },
  ],
};
```

- A project uses it as `theme: foundry` and `--theme foundry`, in `setcast.yaml`, `live.yaml` and
  saved scenes, exactly like a built-in theme. The stage root gets `theme-foundry`.
- A theme name follows the plugin name rule and must differ from every built-in theme and every
  other listed theme. `all` is reserved, because `setcast still --theme all` selects every theme;
  the error says so.
- `css` is required, relative to the package root, with the checks of a plugin stylesheet except
  that it is not layered: it is the theme's stylesheet and takes the theme's place in the
  composed CSS. Its fonts and textures are inlined from relative `url()`s.
- The theme's defaults may name visualizers and effects of its own package or of another listed
  package. A default that names a visualizer or effect no listed package provides fails with the
  existing "invalid default" error, which then names the missing kind and name, the theme and the
  package that defines the theme, and says to list the package that provides the plugin. Setcast
  cannot name that package: a plugin name does not identify one.
- Package themes appear wherever the built-in list appears for a loaded project: the player's and
  preview's theme menus, `setcast still --theme all`, and the "Unknown theme" error. `setcast
  init` offers built-ins only, since it has no project yet.
- A theme-only package has no `./setcast/browser` entry and does not appear in
  `ResolvedProject.plugins`. Its effect on output is the composed CSS and the resolved defaults,
  which already enter cache and resume identity.

#### `extends`

`extends` names one parent theme: a built-in, or a theme of any listed package. Chains are
allowed; a cycle or an unknown parent is an error that lists the available themes.

A derived theme resolves as follows:

- **CSS**: the parent's resolved CSS with `.theme-<parent>` retargeted to `.theme-<child>`,
  followed by the child's stylesheet. The stage root has only the child's class. A saved scene,
  which stores composed CSS and one theme name, therefore keeps working.
- Retargeting is textual: every occurrence of `.theme-<parent>` that is not followed by a name
  character is replaced, after `url()`s are inlined, including an occurrence inside a string.
- The supported way for a theme to name its own class is that plain class selector; every
  built-in theme uses only it. Before retargeting, the loader looks in the parent's stylesheet for
  the bare token `theme-<parent>` that is neither preceded by a dot or a name character nor
  followed by a name character, such as `[class~='theme-<parent>']`, and fails with an error that
  names the theme and the form it found. CSS escapes inside the class name (`.th\65 me-…`) are
  unsupported and not detected; the docs say so.
- **Modulation**: the parent's routes, then the child's. A later route with the same scope and
  target overrides, as between a theme and a project.
- **`visualizer`, `effects`, `tracklist`**: the child's value when it defines the key, including
  an empty list; otherwise the parent's.
- **`description`**: the child's.

Project CSS written against `.theme-<parent>` does not apply under the derived theme; the docs
say so.

`@setcast/core` exports `extendTheme(parent, child): Theme` for hosts, and the `Theme` interface
gains the optional resolved parent that CSS composition follows. Built-in themes do not use it.

#### Importer plugins

```js
export default {
  apiVersion: 1,
  importers: [
    {
      name: 'rekordbox-history',
      description: 'Rekordbox history export (.txt)',
      test: (source) => source.text.startsWith('#\tArtwork'),
      parse: (source) => [{ at: 0, title: 'Stigma', artist: 'Noisia' }],
    },
  ],
};
```

- `source` is `{ path, bytes, text }`: the path as given, the file's bytes as a `Uint8Array`, and
  its UTF-8 text. The built-in importers move to the same `Importer` interface and read
  `source.text`.
- Setcast validates what `parse` returns before it prints or writes anything: a list of rows, each
  with a finite `at` of at least 0, a nonempty `title` and optional string `artist` and `label`,
  and no other keys. A violation is an error that names the importer, its package, the row index
  and the field.
- `test` and `parse` are pure functions of `source`. They live in the isomorphic entry, so they
  must not import `node:*`.
- `parse` returns `ImportedPlay[]` as today (`at`, `title`, `artist`, `label`). Widening that type
  waits for a concrete history importer in core that needs it.
- `setcast import <file> [dir]` reads `plugins:` from `dir`'s `setcast.yaml` when the file exists
  and offers the packages' importers. `--format <name>` selects one. Without `--format`, package
  importers are tested before the built-ins, in `plugins:` order.
- A name must differ from the built-in importers and from other listed importers.
- An error thrown by a package importer that is not a `SetcastError` is reported as
  `Importer "<name>" from <package> failed on <file>: <message>`, with the original as `cause`.

#### Printed appearance

`setcast inspect [dir] --appearance [--theme name]` prints, as YAML on stdout, four appearance
keys as the project resolves them now: `visualizer`, `effects`, `tracklist` and `panel`. A
project's `visualizer` or `effects` replaces the theme's default wholesale. Its `tracklist` counts
merge key by key over the theme's default, and the printed value holds both counts. `panel` has no
theme default. A disabled tracklist or panel prints as `false`.
The output can be pasted into `setcast.yaml` without changing what the project draws. A user who
wants a theme's visualizers plus one more copies the printed list and appends to it, without
reading Setcast's source.

It does not print `theme`, which the project already states and which may be a file path, or
`modulation`: the resolved routes include the theme's and the effects' defaults, and pasting them
would turn those defaults into authored routes that survive a later theme change or effect toggle.

### Implementation notes

- `loadPlugins` also returns the package themes and importers. `loadProject` and
  `loadLiveProject` resolve `theme:` from the caller's table plus the package themes, and return
  the package themes (`name`, `description`) on `LoadedProject` and `LoadedLiveProject` so the CLI
  can list them. Call sites that pass `themes` today: `packages/cli/src/project.ts`,
  `commands/live.ts`, `play.ts`, `still.ts`, `validate.ts`, `replay.ts`.
- `extendTheme` flattens modulation, visualizers, effects and tracklist when the theme is built.
  Only CSS composition follows the parent (`composeCss`), so the rest of loading sees an ordinary
  `Theme`.
- Retarget after `loadCss` has inlined `url()`s as base64, with
  `/\.theme-<parent>(?![\w-])/g`. Add a test that every built-in theme's stylesheet contains no
  `theme-<name>` token outside that form, so every built-in can be extended.
- `inspect --appearance` prints from the resolved project (`visualizers`, `effects`, `tracklist`,
  `panel`). `appearanceConfig` in `save-scene.ts` is not the right source: it omits `tracklist`
  and `panel` and writes resolved modulation.
- `scripts/fixtures`: a theme package that extends a built-in and ships a visualizer its defaults
  use; an importer package.

### Docs

A new `docs/theme-plugins.md` (packaging a theme, `extends`, what a derived theme inherits, the
retargeting rule, verifying over real art with the existing tools) linked from
`docs/theme-plugin-contract.md` and `docs/plugins.md`; an importer section in `docs/plugins.md`;
`inspect --appearance` in the README's theme section.

### Verification

- Unit tests: theme resolution, `extends` chains, cycles, inheritance per key, retargeting (a class
  selector and a string in one file, an attribute spelling that is refused, and a child whose name
  starts with its parent's, such as `parent-dark`), the reserved name `all`, name conflicts,
  importer selection order, returned-row validation and error wrapping.
- `inspect --appearance`: paste the output into the project, reload, and compare the resolved
  project before and after; then toggle an effect and confirm no pasted route remains.
- `vp run package-smoke`: the fixture theme through `still`, the player bundle's theme listing,
  Save scene with the derived theme followed by a load of the saved scene, and `import` with the
  fixture importer.
- Stills of the derived fixture theme beside its parent, read before committing.

---

## Phase 3: route sources for custom annotation kinds and frequency bands

Findings addressed: the mix accepts namespaced annotation kinds and the timeline indexes them, but
a route's `source` is a closed enum, so neither YAML nor CSS can react to a user's own kind (gap
4); a route cannot follow a chosen frequency band (gap 12).

### Contract

`source` accepts, beside today's values:

| Source | Value, 0..1 |
| --- | --- |
| `since:<ns>:<name>` | 1 at the latest annotation of that kind, falling to 0 over `window` |
| `until:<ns>:<name>` | climbs to 1 over `window` before the next one, 0 once it lands |
| `in:<ns>:<name>` | while an annotation of that kind with `until` is active: rises to 1 over `window` after its `at` and holds; 0 otherwise |
| `band:<low>-<high>` | level of the band between two frequencies in Hz, for example `band:40-90` |

Custom kinds:

- `<ns>:<name>` matches the mix schema's namespaced kind exactly (two nonempty parts, one colon).
- Scope follows the built-in timeline sources: a `scope: mix` route reads mix annotations, a
  `scope: play` route reads annotations scoped to that play and resets with the play's run.
- When several spans of one kind are active, `in:` follows the one that started first.
- `when:` is unchanged and takes only section kinds.
- The stage's `--since-*` and `--until-*` variables stay limited to the built-in kinds. A custom
  kind reaches CSS through a route's `--mod-<target>`.
- Loading warns when a route names a custom kind that no annotation in the project has, and when
  an `in:` route names a kind whose annotations have no `until`. Both say that the route rests at
  `range[0]`.
- Live scenes have no annotations until phase 7; the existing live warning covers these routes.

Bands:

- `low` and `high` are numbers with `30 <= low < high <= 16000`, the range of the 64 log bins.
- The value is the mean of `AudioFeatures.bins` over the band, each bin weighted by how much of
  its span, in log frequency, lies inside the band. It is therefore calibrated like the spectrum
  visualizer's bars, works in recorded and live scenes, and scales with performance intensity.
- `smooth` applies, as to the other audio sources. `window` does not, with the existing warning.

Theme patches and effect packages' default routes use the same schema and gain the same sources.

### Implementation notes

- `packages/core/src/modulation.ts`: replace the string tests (`source.includes(':')`) with one
  `parseSource(source)` that returns a discriminated description (`feature`, `tempo`, `timeline`,
  `band`, and `control` in phase 4). Evaluation, the warnings in `node/project.ts` and
  `node/live.ts`, and anything else that classifies a source use it. The schema is a union of the
  existing enum and written patterns, each with its own error text that lists the grammar.
- `packages/core/src/audio/audio.ts`: export the bins' frequency range as constants shared by
  `logBins` and a new pure `bandLevel(bins, lowHz, highHz)`.
- `in:` for custom kinds reads `MixState.activeAnnotations`, filtered by kind and scope.
- The Remotion adapter enables audio analysis for a route only when its source equals one of the
  five feature names (`needsAudioAnalysis` in `packages/renderer-remotion/src/composition.tsx`).
  A band route can be the only consumer of analysis, in the project or in a recorded scene, and
  would then read silence. Use the shared classifier there.
- JSON Schema output: the route source becomes `anyOf` of the enum and the patterns. Check
  `setcast schema` output and the Ajv tests.

### Docs

`docs/theme-plugin-contract.md` (modulation section), `docs/effect-plugins.md` (routes), the
README's modulation section, and one worked example: a `vj:strobe` annotation that flashes a theme
through `since:vj:strobe`.

### Verification

Unit tests for the grammar and its errors, each source's value at chosen times in both scopes,
`bandLevel` on synthetic bins, and the warnings. A still of the demo with a custom-kind route and
a band route, to confirm the variables reach the stage. For the band, also render a frame of a
non-silent master with `visualizer: []` and a band route as the only audio consumer, in both
adapters, and confirm a nonzero `--mod-*` value. `vp run ready`.

---

## Phase 4: live controls as route sources

Findings addressed: the MIDI action list is closed, so a VJ cannot map a knob to an effect or a
theme parameter (gap 7); the roadmap's deferred "MIDI mappings for effects".

### Contract

- Performance state gains `controls`: up to eight numbers from 0 to 1. Control 1 is the first.
  A missing control is 0. It sits beside `intensity` and `brightness` in `performance:`,
  `automation:` ramps and journal `performance` events, and ramps interpolate each control.
- `source: control:<n>`, with `n` from 1 to 8, reads that control. A route can therefore drive any
  `--mod-*` target with it, including an effect's `fx-<name>` strength and reaction targets.
- Performance intensity does not scale controls.
- MIDI actions `control-1` to `control-8` are level actions, like `intensity`: a control change
  sets the value through the existing continuous-control path. A note-on toggles the control
  between 0 and 1, because note-off is ignored. The dispatcher receives only an action and a value
  today, so it must also receive the message kind for these actions. They have no default mapping.
  The MIDI profile version stays 1.
- The operator panel shows a slider for each control that a route of the current scene reads,
  labelled with its number and the targets it drives. When no route reads a control, it shows one
  line that says how to add one.
- Controls belong to the performance, like intensity: a scene recall keeps them.
- Journal and replay: controls are recorded in `performance` events and replay into
  `automation:`, so a regenerated video matches the live output. Journals without controls read
  as before.
- A recorded project may set `performance.controls` and ramp them in `automation:` by hand.
  Loading warns when a route reads a control that nothing sets.
- A route sampled at an earlier moment (glitch, signal) reads the controls of the frame being
  drawn, live and recorded alike, as audio lookback already uses the frame's intensity. A live
  session keeps no history of controls, and this rule keeps the replay equal to the live output.
- `scope: play` routes read controls too; each panel builds its own modulation context and must
  receive them.

### Implementation notes

`packages/core/src/live/performance.ts` (schema, `rampAt`), `modulation.ts` (`ModContext.controls`,
the `control` source), `react/resolve-frame.ts`, `effects/routes.ts`, `live/midi.ts` (actions and
the mapping error text), `live/midi-buffer.ts` and `packages/renderer-browser/src/live/midi.ts`
(the message kind), `live/journal.ts` (through the shared schema), `react/components/
NowPlaying.tsx` (play-scoped context), `packages/renderer-browser/src/live/show.ts`,
`performance.ts` and `performance-controls.tsx`, the MIDI learn list, `replay`. Keep the journal
append path and its bounded buffers unchanged.

### Docs

`docs/midi-controls.md`, `docs/live-performance.md`, `docs/effects.md` (driving an effect from a
knob), the modulation reference.

### Verification

Unit tests for the schema, ramps with controls, the source in mix and play scope, a note and a
control change at full value reaching the same action with different results, and replay of a
journal with controls. Extend `packages/renderer-browser/bench/midi.ts` and the
journal replay check so a control change produces the same `--mod-*` value live and in the replay.
`vp run ready`.

---

## Phase 5: configuration variants and library use

Findings addressed: rendering 16:9 and 9:16 from one project needs a second directory (gap 8);
no document shows a render from a script, and loading only reads `setcast.yaml` from disk (gap 6);
`setcast schema --project` ignores `live.yaml` (gap 14); a custom detector script loses the merge
that `analyze --write` performs (gap 13).

### Contract

- `--config <file>` on every command that loads a recorded project (`render`, `still`, `clip`,
  `preview`, `play`, `validate`, `inspect`, `chapters`, `analyze`, `import`, `schema --project`):
  a YAML file name inside the project directory, used instead of `setcast.yaml`. Paths in it are
  relative to the project directory, as before. A value with a directory part is an error.
  `setcast replay` creates its project and takes no `--config`.
- Messages, validation reports, the preview watcher and the `--write` commands use the selected
  file. `analyze --write` and `import --write` write to it.
- Save scene reads the selected file as its source and always writes the saved scene's own
  configuration as `setcast.yaml`, so the saved directory opens without a flag.
- `--config` applies to recorded configuration only. Combining it with `--live`, in `validate` or
  `schema --project`, is a usage error.
- `loadProject` gains `configFile` (the same file name) and `config` (a configuration object in
  authoring form, validated by the same schema and reported under the label `config`). They are
  mutually exclusive.
- `setcast schema <kind> --project <dir> --live` reads `live.yaml`.
- `@setcast/core/node` exports the function that merges drafted annotations into a configuration
  file, with the behavior `analyze --write` has today.
- `docs/library.md` documents the supported script path with one complete example that renders a
  project, and the example runs in CI. It uses only package entry points; an entry point it needs
  that is missing is added, not deep-imported.

`setcast live` keeps reading `live.yaml`; a live `--config` can follow on request.

### Implementation notes

`CONFIG_FILE` in `packages/core/src/node/project.ts` is used in messages, `brandingWarnings`,
`requireFile`, `save-scene.ts` and the CLI's write-back commands; thread the selected name through
them. The example lives in `examples/library/` and is exercised by `vp run package-smoke` or a
task `vp run ready` includes, whichever keeps `ready` near a minute.

### Docs

`docs/library.md`, linked from `docs/platform.md` and the README; `--config` in each command's
help and the README.

### Verification

Unit tests for the option checks; CLI tests for `--config` in `validate` and one write-back
command; Save scene from a variant in a directory that holds both configurations, then a load of
the saved scene; the library example in CI. `vp run ready`, `vp run export-acceptance`.

---

## Phase 6: overlays

Finding addressed: `Stage` renders a fixed list of children, so a user cannot add a lower third or
a countdown (gap 9). A visualizer is already an arbitrary React component mounted in the stage
with the mix hooks, and `audio: false` skips analysis. What is missing is art measurement for its
elements, a stylesheet (phase 1) and documentation under a name users look for.

### Contract

- An **overlay** is a visualizer plugin that draws information instead of audio. It is not a new
  kind: same definition, same `visualizer:` block, same catalog.
- Any element inside the stage with the attribute `data-sc-measure` is measured like the built-in
  measured elements: it receives `--bg-luma-behind` and `--bg-detail-behind` while the stage shows
  measured image art, and has neither property otherwise (no art, video art, transparent output,
  or a box outside the frame). Overlay CSS therefore reads them with fallbacks. Each measured
  element adds one layout read per frame; the docs state the cost.
- `examples/setcast-viz-lower-third`: a complete local package with a stylesheet, which shows the
  focused play's label and a catalog number from the play's `extensions`, and a countdown to the
  next drop. It uses `data-sc-measure` for a legibility plate.

### Implementation notes

`MEASURED_ELEMENTS` in `packages/core/src/react/Stage.tsx`. Confirm that every hook and helper the
example needs is exported from `@setcast/core/react` or `@setcast/core`, and export what is
missing.

### Docs

An "Overlays" section in `docs/visualizer-plugins.md` with the example as a tutorial: hide the
built-in panel with `panel: false`, list the overlay, style it from a theme. Mention `extensions:`
as the place for per-play data.

### Verification

The example in `vp run package-smoke`; stills over dark and bright art, read before committing; a
frame without art rendered after a measured frame in one session, to show that no stale value
remains; `vp run ready`.

---

## Phase 7: live cues on stage

Finding addressed: a live cue is journaled for replay and triggers nothing on screen. After this
phase a cue from the operator or a MIDI pad drives the live stage, and the replay of the journal
shows the same reaction.

### Contract

#### Cue state

- A live session keeps the cues of the session as session state on the capture clock, like
  announcements: each has a capture sample, a kind and, for a namespaced kind, optional data. A
  cue changes the stage whether or not a journal is recording; it is journaled when one is. The
  operator's existing cue buttons go through the same state.
- Cue state is cleared when capture restarts, because the capture clock restarts, and when a
  journal starts. A journal records a performance from its start; a section that began before it
  would be visible live and missing from the replay. The docs tell the operator to start the
  journal before the set.

#### What a live frame derives from cues

- A pure `liveMixState(time, cues)` in core derives the mix state of a live frame from the cues at
  or before `time`: the latest annotation of each kind in mix scope, and the current mix section
  under the timeline's rules (`drop`, `breakdown` and `buildup` start a section, `section_end`
  clears it). A live `drop` has intensity 1 and no participants. It fabricates no plays, listings
  or duration.
- Before anything is derived, a section cue that is followed by another section cue at the same
  time is discarded. The discarded cue therefore changes neither the section nor the annotation
  history: with a `drop` and then a `breakdown` at one sample, the section is `breakdown` and
  `since:drop` still measures from the previous surviving drop. Replay discards the same cues and
  writes only the survivors, because mix validation rejects two section writes at one time.
- The cues reach the frame through `RenderFrame.composition`, beside the announcements. An effect
  that samples a route at an earlier moment evaluates `liveMixState` at that moment, where it uses
  an empty mix state today (`packages/core/src/react/effects/routes.ts`).
- Live frames therefore react to cues as a replay will: `--since-*`, `--drop-intensity`,
  `data-section`, `since:<kind>` and `in:<section>` routes. `until:` sources rest, because a live
  session does not know the future.

#### Retention and limits

- `liveMixState` is exact for every moment from `HISTORY_SECONDS` (8 s) before the current frame
  onward, which covers the lookback the renderer guarantees.
- The session keeps every cue of the last 68 seconds (the 60 second cap of the `since` values plus
  that lookback) and, from before that window, the latest cue of each kind and the section cue in
  force when the window begins.
- A session accepts at most 256 distinct cue kinds and holds at most 4096 cues at once. A cue
  beyond either limit is refused with an operator notice that names the limit.

#### Journal and replay

- A journal `cue` accepts the five kinds it has and any namespaced kind. `data` is optional JSON,
  allowed for namespaced kinds only. Replay writes a namespaced cue as an annotation of that kind
  with its `data`, or `data: null` when the cue had none, which the annotation schema requires.
- A replay reproduces the stage's reaction to every cue inside the master. A cue that maps before
  the master's start is not replayed, as today; a section that began before it is absent from the
  replay until the next section cue. The docs state this limit beside `--offset`.

#### MIDI

- Actions `cue:<kind>` for the five built-in cue kinds and any namespaced kind, for example
  `cue:vj:strobe`. They are trigger actions like `blackout`: a note-on fires, and a control change
  fires on the rising edge the MIDI buffer already uses for triggers. Together with phase 3 this
  is a pad that flashes a theme: `note:1:40: cue:vj:strobe` and a route on `since:vj:strobe`.
- They have no default mapping. The MIDI profile version stays 1.

### Implementation notes

Cue state follows the announcement pattern in `resolveLiveFrame` and `composition`. The journal's
`cue` schema, `replayEvents` and the MIDI mapping schema change in core;
`packages/renderer-browser/src/live/journal.tsx`, `show.ts` and the MIDI learn list change in the
browser. Keep the journal's ordering rule, append path and bounded buffers.

### Docs

`docs/live-performance.md` (cues on stage, the rule that starting a journal clears cue state),
`docs/live-input.md` (journal format, the replay limit), `docs/midi-controls.md`, and a worked
example of the strobe pad.

### Verification

Unit tests for `liveMixState` (sections, a query before a cue, same-time section cues with both
the section and `since:` checked, a long-held section followed by a cue of the same kind and a
query just before it, retention at the window's start), the journal schema, the MIDI mapping
schema, and replay: a pad cue without data and two section cues at one sample must produce a
project that loads and whose section and `since:` values equal the live ones.

A browser bench beside the existing live benches:

- a cue from the operator panel and one from a MIDI pad drive a `since:` route in the live frame,
  appear in the journal with a capture sample and replay to the same annotation;
- an effect that samples its route at an earlier moment sees a cue inside its lookback;
- a journal started after a section cue begins with no section, live and in the replay;
- a cue beyond the kind limit is refused with the notice.

`vp run ready`.

---

## Phase 8: external events

Finding addressed: no external process can send an event to a live session (gap 10). This phase
does not complete the roadmap's P2: it adds no hardware transport and makes no claim about the
timing of one. It gives such an adapter a place to send credits and cues.

### Contract

#### Request

- `POST /events` on the live server accepts one JSON event from a local process:
  `{ "type": "cue", "kind": "drop" }`, `{ "type": "cue", "kind": "vj:strobe", "data": {…} }` or
  `{ "type": "credit", "title": "…", "artist": "…" }`, with an optional `id`, a string that
  identifies the event for retries.
- A cue event's `kind` and `data` follow the rules phase 7 built (`cueProblem` in core, the
  journal's rules): the five built-in kinds or a namespaced kind of at most 100 characters whose
  namespace is not a built-in annotation kind, and `data` for namespaced kinds only, JSON of at
  most 1024 bytes without an own `__proto__` key. An event that breaks them is a 400 whose message
  names the field.
- The header `X-Setcast-Token` must carry the token `setcast live` prints at startup. A request
  with an `Origin` header other than the player's is refused. The server listens on loopback only,
  as today.
- Events are stamped when the output window receives them. Setcast does not reconstruct when an
  event happened at its source, so the journal records what the audience saw and the replay
  reproduces it. Source timing belongs to the adapter work of the roadmap's P2.

#### Delivery

- One output window receives events: the first that subscribes to the server's same-origin event
  stream. A window that subscribes while another is connected is refused, shows an operator
  notice, and takes over when the first disconnects.
- The server forwards each event with a delivery number. The window applies it and reports the
  outcome through a same-origin write route. The server waits at most 2 seconds for that answer.
- The window stamps the event with the capture sample of its arrival and handles it like the
  operator's manual cue or credit (phase 7's cue state, the existing journal path). A cue goes
  through `LiveCues.fire(kind, data?)`, the one entry point phase 7 built, so an event's cue
  obeys every rule of a panel or MIDI cue: it is accepted during a scene transition, and it is
  cleared with the others when capture restarts or a journal starts.
- A cue is accepted while capture runs and changes the session's cue state at once. The stage
  shows it on the first frame that reaches its sample, after the analysis lookahead and the
  operator's visual delay, so the response can arrive before the cue is visible. A credit's only
  destination is the journal, so a credit is accepted only while a journal records; a credit that
  arrives while the journal is still opening is refused like one without a journal.
- `journaled` means the journal confirmed the append. The journal recorder accepts an entry into a
  bounded queue and writes it later, and reports each entry's outcome (`JournalOutcome`, since
  phase 7); the window answers after it knows that outcome. A cue fired while the journal opens
  waits for it, so its answer can exceed the server's 2 seconds; the retry rules cover that case.
  A cue whose append is refused or fails stays on the stage and is answered with
  `journaled: false` and the reason. A credit whose append is refused or fails is not accepted.
- Two samples describe an applied event. `sample` is the capture sample of its arrival, counted
  from the start of capture; it exists with or without a journal and is what `LiveCues.fire`
  returns. A journal line stores the sample relative to the journal's `originSample`, so a
  journaled event's response also carries `journalSample`, the number in its journal line:
  `sample` equals `journalSample` plus the journal header's `originSample`.

#### Responses

| Status | Body | Meaning |
| --- | --- | --- |
| 200 | `{ "accepted": true, "sample": n, "journaled": true, "journalSample": m }` | the output window applied the event and the journal confirmed its line; `sample` is its capture sample, `journalSample` the sample in the journal line |
| 200 | `{ "accepted": true, "sample": n, "journaled": false }`, with `"reason"` when a journal refused or failed the append | the output window applied a cue that no journal recorded: none records, or the append was refused or failed (`queue-full`, `opening-full`, `capture-changed`, `failed`) |
| 200 | `{ "accepted": true, "duplicate": true }` | an event with this `id` was already applied |
| 400 | message | the event is invalid; the message names the field |
| 403 | message | the token is missing or wrong, or the request has a foreign `Origin` |
| 409 | `{ "reason": …, "message": … }` | not applied: no output window is connected, capture is not running (`not-running`), a credit arrived while no journal records, the journal refused or failed a credit (the `JournalOutcome` reason), or a cue limit of phase 7 was reached (`kind-limit`, `cue-limit`). A reason that phase 7 already names keeps that name |
| 409 | `{ "reason": "unknown-outcome" }` | a retry of an event whose first delivery went unanswered, after another output window took over |
| 504 | message | the output window did not answer within 2 seconds or disconnected first; the event may have been applied |

#### Retries

- Deduplication is guaranteed within the lifetime of one output window. The window remembers the
  `id`s it applied for ten minutes and answers a repeat as a duplicate without applying it.
- The server remembers each `id`'s outcome for ten minutes. An applied `id` is answered as a
  duplicate without forwarding. A request whose `id` is still being delivered receives the
  response of the first request.
- After a 504 the outcome is unknown. A retry with the same `id` is forwarded again while the same
  output window is connected, and that window's memory prevents a second application. If another
  window has taken over, the server answers `unknown-outcome` and does not forward, because the
  new window cannot know whether the first applied the event. A caller that wants the event
  applied regardless sends it with a new `id`.
- Credits are journaled for replay. Showing credits on the live stage is not part of this phase.

### Implementation notes

The browser owns the journal and the capture clock (`packages/renderer-browser/src/live/
journal.tsx`), and the server has no channel to the page today. Add the event stream and the
answer route beside the existing write routes (`packages/renderer-browser/src/writes.ts`), with
their origin check. Phase 7 already gave `JournalRecorder.event()` and `cue()` a per-entry
`JournalOutcome` promise without changing the queue bound or ordering, and `LiveCues.fire` returns
`{ accepted, reason, message }` or `{ accepted, sample, journal }`; map those results onto the
response table instead of adding a second path.

### Docs

A new `docs/live-events.md`: the event format, the token, the response table, the retry rules, a
`curl` example and a script of about thirty lines that forwards lines from standard input, as the
starting point of an adapter. Link it from `docs/live-input.md`.

### Verification

Unit tests for the event schema and the server's `id` memory.

A browser bench beside the existing live benches:

- an event posted to the server appears in the journal at the `journalSample` the response
  reports, and the response's `sample` equals it plus the journal header's `originSample`,
  including when the journal started after capture sample zero;
- with capture running and no journal, a cue is accepted with `journaled: false` and a credit
  returns 409;
- a full journal queue and a failed append each produce the documented answer for a cue and for a
  credit;
- a repeated `id` is answered as a duplicate and applied once; a request without the token is
  refused;
- with two output windows, only the first receives events;
- an output window closed before it applies an event, and one closed after applying and before
  answering: both yield 504, and the retry yields `unknown-outcome` once another window has taken
  over.

`vp run ready`.

---

## Records this design changes

Each phase updates the records its work makes stale:

- `docs/rendering-and-live-roadmap.md`, deferred scope: "plugin kinds beyond explicit visualizers
  and effects need concrete consumers" (phases 1, 2); "effect packs … are not planned" (phase 1
  makes a package of several effects possible; a scaffolding command stays unplanned); "MIDI
  mappings for effects" (phase 4); "live annotation presentation" (phase 7); the metadata-adapter
  candidate P2 gains an event endpoint but stays open (phase 8). Completed work moves
  to the delivery history with its commit range.
- `AGENTS.md`: the plugin decision (one plugin per package, package names only), the plugin
  registry list, "Not yet decided: broader plugin kinds", the modulation section's source list,
  the live decisions on MIDI actions, journal cues, the journal recorder and empty live mix state, and the glossary.
- `README.md` line 42 says per-track backgrounds crossfade; the code changes them immediately.
  Phase 2 corrects the sentence while it edits the README's theme section.
