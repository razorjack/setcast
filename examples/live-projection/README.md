# Mixer-driven projection

Run `vp exec setcast live examples/live-projection` from the repository root.
Select the mixer input, put output fullscreen on the projector, and open **Operator window**.
Large spokes follow the spectrum, bass expands the ring, and the center trace shows stereo motion.
There is no automatic flashing. Scene progression starts only when you run a curated sequence.

Use the intensity and brightness controls, save variations to the scene bank, and set tempo or
tap a downbeat for transitions on bar boundaries. MIDI defaults use channel 1: CC 1 intensity,
CC 7 brightness, notes 36–43 scene slots and note 44 blackout. Learn MIDI replaces mappings.

Open **Projector setup** to align four corners, crop the source and mask fixed output areas.
Use the calibration pattern before the show, then save and export a named venue profile.
See [one-projector setup](../../docs/projector-setup.md). Multi-projector output remains future work.

The logo and name sit bottom left. For an ident between sets, set `position: center` and
`size: 3` in Branding controls, save the scene, and recall it from a scene pad or MIDI note.
Announcements typed in the operator controls appear bottom right.

[Input setup](../../docs/live-input.md) · [Performance controls](../../docs/live-performance.md) · [Projection](../../docs/projector-setup.md)
