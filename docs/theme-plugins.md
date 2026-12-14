# Theme packages

A plugin package can provide themes. A project then names a package theme exactly like a built-in
one: `theme: foundry` in `setcast.yaml`, `live.yaml` or a saved scene, and `--theme foundry` on
the command line. The stage root gets the class `theme-foundry`. A package theme brings what a
built-in theme brings: its stylesheet with fonts and textures, a default modulation patch, default
visualizers and effects, and default tracklist counts.

A package theme can also **extend** another theme, a built-in or a theme of any listed package. It
then starts from its parent's look and changes only what it declares, so a variation of
`sterile-tech` is a few lines of CSS rather than a copy of its stylesheet and fonts.

This page covers packaging a theme, `extends`, what a derived theme inherits, the retargeting rule
for the parent's class, and how to check a theme over real art. Everything packages share (entries
in `plugins:`, layout, peers, names, scenes and the loader's errors) is in
[plugin packages](plugins.md); the CSS a theme styles is the [theme contract](theme-plugin-contract.md).

## A complete local package

This package provides one theme, `foundry`, that extends the built-in `sterile-tech`. Create it in
a project directory:

```
my-set/
  setcast.yaml
  mix.wav
  plugins/foundry/
    package.json
    schema.js
    theme.css
```

`plugins/foundry/package.json`:

```json
{
  "name": "foundry",
  "type": "module",
  "exports": { "./setcast": "./schema.js" }
}
```

A package that provides only themes and importers has no `./setcast/browser` entry: nothing of it
runs in the browser.

`plugins/foundry/schema.js`:

```js
export default {
  apiVersion: 1,
  themes: [
    {
      name: 'foundry',
      description: 'sterile-tech cast in iron and lit by sodium lamps',
      css: './theme.css',
      extends: 'sterile-tech',
    },
  ],
};
```

`plugins/foundry/theme.css`:

```css
.theme-foundry {
  --fg: #f4e8dc;
  --fg-dim: #b49c88;
  --accent: #ff8a1e;
  --accent-2: #ffd27a;
  --deck-a: var(--accent);
  --deck-b: var(--accent-2);
  --panel-bg: rgb(26 15 8 / 0.5);
  --panel-border: rgb(255 190 130 / 0.2);
}
```

`setcast.yaml`:

```yaml
audio: mix.wav
theme: foundry
plugins: [./plugins/foundry]
plays:
  - { at: 0:00, artist: Noisia, title: Stigma }
```

Check it and grab a frame beside its parent:

```sh
setcast validate .
setcast still . --at 0:30 --out foundry.jpg
setcast still . --at 0:30 --theme sterile-tech --out sterile-tech.jpg
```

`scripts/fixtures/local-theme` in the Setcast repository is the same theme with a visualizer of its
own that its defaults draw, and `scripts/fixtures/local-theme-only` extends it from another package.

## The definition

`themes` in the package's definition is a list. Each theme takes these keys; any other key is an
error that lists them.

| Key | Required | Meaning |
| --- | --- | --- |
| `name` | yes | The name projects write as `theme:`. It follows the plugin name rule: a lowercase letter, then lowercase letters, digits and hyphens |
| `css` | yes | The theme's stylesheet, relative to the package root, such as `./theme.css` (see [the stylesheet](#the-stylesheet)) |
| `description` | no | One line on how the theme looks, shown beside its name in the player's theme menu |
| `extends` | no | The name of the parent theme: a built-in, or a theme of any package the project lists (see [`extends`](#extends)) |
| `modulation` | no | Default routes, written like `modulation:` in `setcast.yaml`. A project's `modulation:` follows them, so a project route with the same scope and target overrides a theme route |
| `visualizer` | no | What the theme draws when the project has no `visualizer:` key: one block or a list, written like `visualizer:`. `[]` draws nothing |
| `effects` | no | The effects the theme applies when the project has no `effects:` key: one block or a list, written like `effects:`. `[]` applies none |
| `tracklist` | no | Tracklist counts such as `{ before: 1, after: 3 }`, which show the tracklist when the project has no `tracklist:` key; `false` shows none, also when the parent has a default |

A theme without `visualizer` and without a parent draws a spectrum, as a built-in theme does.

TypeScript users can import `ThemeDefinition` from `@setcast/core`.

## Names

A theme name must differ from every built-in theme and from every other theme of the packages the
project lists. `all` is reserved, because `setcast still --theme all` selects every theme. Themes,
visualizers, effects and importers are separate namespaces, so a theme and a visualizer may share
a name, as `foundry` and a `foundry` visualizer could.

Package themes appear wherever the built-in list appears for a loaded project: the theme menu of
`setcast play` and `setcast live`, `setcast still --theme all` (one still per built-in theme, then
one per package theme), and the hint of the `Unknown theme` error. `setcast init` offers built-in
themes only, because it has no project yet. Like every plugin, a package theme exists for the
project that lists its package: a recorded scene or a saved scene names a package theme only if
its own `plugins:` lists the package.

## The stylesheet

`css` names the theme's stylesheet. It is the theme's own CSS: Setcast composes `base.css`, then
the theme's stylesheet (a derived theme's starting with its parent's, see below), then the
project's `css:` file, into the one stylesheet a scene uses.

- The file must be a regular `.css` file inside the package, outside its `node_modules`.
- Relative `url()` references, such as fonts and textures, are inlined as data URIs, so renders
  never touch the network. Each must name a regular file inside the package.
- `@import` is rejected, because the theme's rules sit after `base.css` in one stylesheet, where
  an `@import` cannot load.
- `!important` is rejected in any spelling CSS accepts, also inside a string or written with CSS
  escapes. A project's `css:` file must win over its theme, and an important theme declaration
  would beat it.

Unlike a [plugin stylesheet](plugins.md#stylesheets), a theme's stylesheet is not wrapped in a
cascade layer: it is the theme.

Start every rule with `.theme-<name>`, the class the stage root gets, and keep time out of CSS
animation and transition: the [theme contract](theme-plugin-contract.md) lists the classes, data
attributes and custom properties a theme styles, and "Themes and the user's art" in `AGENTS.md`
describes the tools that keep a theme legible over any art (`data-background`, exposure correction
with `--bg-correction`, the art's hues, `--bg-luma-behind` and `--bg-detail-behind`).

## `extends`

`extends` names one parent theme. The parent can be a built-in theme or a theme of any package the
project lists, whatever the order of `plugins:`. The parent can extend another theme in turn, so
chains are allowed. A theme that leads back to itself (`a` extends `b`, `b` extends `a`) and a
parent that is not a theme are errors that list the available themes. Both are reported when a
configuration names the theme, before any CSS is composed. A theme that nobody names is not
resolved, so a package can provide a theme whose parent comes from a package the project does not
list, and the package's other plugins still load.

A derived theme resolves as follows:

| Part | Result |
| --- | --- |
| CSS | The parent's resolved CSS with `.theme-<parent>` [retargeted](#retargeting) to `.theme-<child>`, followed by the child's stylesheet. The stage root carries only the child's class |
| `modulation` | The parent's routes, then the child's. A later route with the same scope and target overrides an earlier one, as between a theme and a project |
| `visualizer`, `effects`, `tracklist` | The child's value when it defines the key, including `[]` and `false`; otherwise the parent's |
| `description` | The child's |

A child of `mycelium` or `spill` inherits the requirement for a still image background.
This applies even when the child changes the default visualizer.

A child's rules come after its parent's with the same selector, so they win: the example's
`--accent` replaces `sterile-tech`'s. A derived theme does not have to repeat the parent's fonts;
they arrive with the parent's CSS.

A theme's default `visualizer` and `effects` may name plugins of its own package or of another
listed package. A default that names a visualizer or effect that no listed package provides fails
with `Theme "<name>" from <package> has an invalid default visualizer: … Unknown visualizer "…"`
(or `default effect`). A plugin name does not identify a package, so Setcast cannot name the
package to add; the hint asks you to list the package that provides the plugin, or to set
`visualizer:` or `effects:` in the project. A derived theme that inherits such a default needs that
package listed too. The error names the theme that declares the default, so when `foundry` inherits
an invalid default or route from its parent, the message starts with the parent's name and package.

### Retargeting

Retargeting is textual. After the parent's `url()`s are inlined, every occurrence of
`.theme-<parent>` that no name character (a letter, digit, `_` or `-`) follows is replaced by
`.theme-<child>`, including an occurrence inside a string. `.theme-steel-dark` is therefore left
alone when `steel` is retargeted, so a child may be called `steel-dark`.

The supported way for a theme to name its own class is that plain class selector, and every
built-in theme uses only it. Before retargeting, Setcast looks in the parent's stylesheet for the
bare token `theme-<parent>` without the dot, such as `[class~='theme-steel']` or
`content: "theme-steel"`, and refuses it with
`Theme "<child>" extends "<parent>", whose stylesheet names its class as "…"`, naming the form it
found. Rewrite such a rule with `.theme-<parent>`. A class name written with CSS escapes, such as
`.th\65 me-steel`, is not supported and not detected: it keeps matching only the parent.

Project CSS written against `.theme-<parent>` does not apply under the derived theme, because the
stage root has only the child's class. Write overrides for a derived theme against
`.theme-<child>`, or against `.setcast` to cover every theme.

## Saved scenes and theme-only packages

A saved scene stores its composed CSS as `<theme>.css` and names that file as its theme, so a scene
saved under `foundry` contains `theme: ./foundry.css` and a stylesheet whose selectors already say
`.theme-foundry`. It loads with the same stage class, and it loads without the theme's package
when the package provided only the theme. The saved scene's `plugins:` lists only the packages
whose visualizers or effects reach the browser; a package that provides only themes and importers
is never listed there, is never bundled, and is exempt from the rule that a project and its scenes
load one version of each package. A scene directory copied with its authored `live.yaml` keeps its
own `plugins:` entries, with paths rewritten.

Output depends on a package theme only through the composed CSS and the resolved defaults, which
already enter the identity of `render --resume` and `--cache`. Editing the theme's files changes
that identity.

## Seeing a theme's defaults

`visualizer:` and `effects:` in a project replace the theme's default lists wholesale. A project's
`tracklist:` counts win key by key over the theme's default counts, so `tracklist: { after: 3 }`
keeps the theme's `before`; `tracklist: false` turns the theme's default off. To keep a theme's
visualizers and add one, print what the project resolves now and paste it:

```sh
setcast inspect . --appearance
setcast inspect . --appearance --theme foundry   # as if the project named another theme
```

```yaml
visualizer:
  - name: spectrum
    style: bars
    bars: 48
    # …
effects: []
tracklist: false
panel:
  dwell: 14
  fade: 1.2
```

Pasting the output into `setcast.yaml` changes nothing the project draws; append a block to the
`visualizer:` list to draw one more. `theme` and `modulation` are not printed: the theme may be a
file path, and the resolved routes include the theme's and the effects' defaults, which pasting
would turn into authored routes that survive a later theme change or effect toggle.

## Checking a theme over real art

Users replace the demo art with their own: dark drum and bass sleeves, bright or busy images, any
size and shape. Check a theme over that kind of art before sharing it:

- `setcast still . --theme all --at 1:30 --out thumb.jpg` on a project with real art renders the
  same moment in every built-in theme and every package theme, named after each
  (`thumb-foundry.jpg`), so a derived theme sits beside its parent.
- Repeat with `.setcast { --bg-correction: 0; }` in the project's `css:` file, because users can
  turn the exposure correction off.
- Render a portrait frame with `output: { width: 1080, height: 1920 }`; portrait overrides go in
  `@container (aspect-ratio < 1)` blocks (see the theme contract).
- In `setcast play`, the theme menu switches between all themes while the music plays.

## Errors

The loader's errors for themes are in the [loader error table](plugins.md#loader-errors), with
those every package shares. The theme-specific ones:

| Error | Fix |
| --- | --- |
| `Plugin "…" has an invalid /setcast default export: themes[i].css: css must be the path of the theme's stylesheet …` | Add `css` with a path relative to the package root |
| `Plugin "…" gives theme … the stylesheet "…", which is outside the package` (or `which contains !important`, `which contains @import`, …) | Fix the stylesheet as the message says |
| `Plugin "…" provides theme "all", a name Setcast reserves` | Rename the theme |
| `Plugin "…" provides theme "…", which is already a built-in theme` (or `a theme of "…"`) | Rename the theme, or list only one of the packages |
| `Theme "…" from … extends "…", which is not a theme` | Name a built-in theme or a theme of a listed package |
| `Theme "…" from … extends "…", which leads back to it: a extends b extends a` | Remove one `extends` |
| `Theme "…" extends "…", whose stylesheet names its class as "…"` | Write the parent's class as `.theme-<parent>` |
| `Theme "…" from … has an invalid default visualizer: …` (or `default effect`, `default tracklist`, `modulation route`) | List the package that provides the plugin, or fix the default |
| `Unknown theme "…"` | Name a theme from the hint's list; a package theme needs its package in `plugins:` |

## For library hosts

`extendTheme(parent, child)` from `@setcast/core` returns the derived `Theme`: modulation,
visualizers, effects and tracklist merged as above, and `parent` set so that `composeCss(theme,
userCssFile)` from `@setcast/core/node` composes the retargeted CSS. Built-in themes do not use
it. Pass derived themes to `loadProject` in the `themes` table like any other theme.
