# First installed visualizer checks

The [3 November 2026 report](research/visualizer-plugins-2026-11-03/README.md) records
the original macOS installation tests. It links here for the implementation context.
For new work use the [current package contract](plugins.md) and
[visualizer tutorial](visualizer-plugins.md). Packages can now provide several plugins.

The first installed checks caught issues that workspace imports missed. The generated
browser entry needed an absolute synthetic path. The preview fixture had to resolve
Playwright from the installed renderer. The Remotion entry had to call `registerRoot`
explicitly, so the adapter owns that entry and core only generates plugin registrations.

The final fixtures checked declared assets and marker pixels, worker equality, portrait
output, cache and resume, mixed render sessions, preview seeks, playback, synthetic live
input and saved scenes. The browser-only installation contained no Remotion packages.
The optional installation also rendered the plugin through Remotion. See
[installed packages](development.md#installed-packages) to repeat the checks.
