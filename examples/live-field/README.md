# Flowing contours

Run `vp exec setcast live examples/live-field` from the repository root. Open the printed
address in Chrome, choose the mixer input and start capture. Press **H** for clean output.

[The preset](live.yaml) draws a single WebGL 2 field at half resolution and 85% brightness.
Edit `speed` and `scale` to change the movement and spacing, or change the tint in
[the stylesheet](field.css). Restart the command after editing.

[Input setup](../../docs/live-input.md) · [GPU controls](../../docs/gpu-visualizer.md#field) · [Performance controls](../../docs/live-performance.md)
