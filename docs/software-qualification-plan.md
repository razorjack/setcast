# Investigating dropped live samples

On Fedora SwiftShader the [separate-operator run](research/linux-qualification-2026-11-01/live-qualification.md)
lost analysis samples around a scene change. A packet-delivery gap of about 875 ms exceeded
the 512 ms transport budget at 48 kHz. The following workload must pass unchanged.

```sh
node packages/renderer-browser/bench/endurance.ts --config packages/renderer-browser/bench/endurance/live-software.json --out NEW_DIRECTORY
```

Keep the full 90 minutes, zero-drop assertion, journal checks and queue bounds. Record the
actual WebGL context, rendered-update FPS, resolution scale, packet counts, heap and process
memory separately. The one-hour GPU recovery and stacked stress presets exercise different
conditions. See [endurance](endurance.md) for the workload definitions.

## What earlier tests established

The [October qualification](qualification-2026-10-23.md) includes a 75-minute stress run
that failed at 26 minutes, and a narrower run that stopped input after a stall. The
watchdog now gives queued packets 100 ms to arrive before confirming starvation.
That avoids a false shutdown but cannot recover lost samples. A 300 ms stall passed with
the bounded half-second queue. Longer stalls can still exceed it.

Profiling implicated drawing and deferred context disposal. One five-minute diagnostic
measured `getContext()` up to 132.1 ms and `loseContext()` up to 192.9 ms. It did not explain
the entire 769 ms draw task. [Faster FFT calculations](spectrum-optimization.md) reduced
routine work without demonstrating a fix for these stalls.

## Follow-up investigation

The failed stress run combines scene preparation, shader/context recreation and other local
validation work. It does not isolate the stall's cause. Before changing the production pipeline:

1. Add opt-in, bounded benchmark evidence for main-thread long tasks, packet acknowledgement
   delay/high-water mark and scene/GPU preparation time. Keep PCM and device identity out of those
   diagnostics. Record observations before the failing assertion so the final counter is sampled.
2. Repeat one change at a time: individual versus stacked visuals, ordinary scene change versus
   forced recovery, and quiet versus concurrent load. Keep dimensions, sample rate, browser and
   driver fixed. Retain failed runs and compare startup with steady-state behavior separately.
3. If shader preparation causes the stall, investigate bounded reuse of scene resources without
   changing arbitrary-seek behavior or keeping old contexts indefinitely. If main-thread delivery
   remains the limiting factor, evaluate analysis in a dedicated worker with explicit ownership,
   bounded transport and unchanged sample positions. Worker migration is a separate design,
   not an established fix for GPU/compositor stalls.
4. Preserve honest overload behavior. A larger queue cannot make frames appear on time, and a
   driver identity string alone is not enough to choose a reliable quality level. Qualify the
   operating workload before recommending it for an unattended show.
