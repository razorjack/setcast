import { z } from 'zod';
import { ProjectConfigSchema } from '../config.ts';
import { LiveConfigSchema } from '../live/live-config.ts';
import { VenueSchema } from '../live/projection.ts';
import { TestPatternPresetSchema } from '../live/test-pattern.ts';
import { TimeSchema } from '../time-schema.ts';
import { MidiProfileSchema } from '../live/midi.ts';
import { ModSourceSchema } from '../modulation.ts';
import { GpuCanvasConfigSchema } from '../gpu.ts';
import { visualizers, type VisualizerSpec } from '../visualizers.ts';
import { effects, type EffectSpec } from '../effects.ts';
import type { Registry } from '../registry.ts';
import { SetcastError } from '../errors.ts';

export const CONFIGURATION_SCHEMA_KINDS = [
  'project',
  'live',
  'visualizer',
  'effect',
  'venue',
  'test-pattern',
  'midi',
] as const;
export type ConfigurationSchemaKind = (typeof CONFIGURATION_SCHEMA_KINDS)[number];

/** A project's catalogs; the built-ins when absent. */
export interface SchemaCatalogs {
  visualizers?: Registry<VisualizerSpec>;
  effects?: Registry<EffectSpec>;
}

/** Authoring schemas describe inputs; runtime loaders still check assets and semantic constraints. */
export function configurationSchema(kind: ConfigurationSchemaKind, catalogs: SchemaCatalogs = {}) {
  const visualizer = visualizerSchema(catalogs.visualizers ?? visualizers);
  const effect = effectSchema(catalogs.effects ?? effects);
  const schemas = {
    project: ProjectConfigSchema.extend({
      visualizer: visualizer.optional(),
      effects: effect.optional(),
    }),
    live: LiveConfigSchema.extend({
      visualizer: visualizer.optional(),
      effects: effect.optional(),
    }),
    visualizer,
    effect,
    venue: VenueSchema,
    'test-pattern': TestPatternPresetSchema,
    midi: MidiProfileSchema,
  };
  const schema = schemas[kind];
  if (!Object.hasOwn(schemas, kind))
    throw new SetcastError(
      `Unknown configuration schema "${kind}".`,
      `Choose ${CONFIGURATION_SCHEMA_KINDS.join(', ')}.`,
    );
  return {
    ...z.toJSONSchema(schema, {
      io: 'input',
      target: 'draft-2020-12',
      metadata: descriptions(visualizer, effect),
    }),
    title: `Setcast ${kind} configuration`,
    $comment:
      'Generated from installed Setcast input contracts. Runtime validation additionally checks timecodes, cross-field constraints, timeline references and local assets. Defaults are documentation, not instructions to rewrite a file.',
  };
}

function visualizerSchema(catalog: Registry<VisualizerSpec>) {
  const entries = catalog.names().map((name) => {
    const schema = catalog.get(name).schema;
    // Dispatch selects spectrum when name is omitted, regardless of other schemas' defaults.
    return name === 'spectrum'
      ? schema
      : z.intersection(schema, z.object({ name: z.literal(name) }));
  });
  const entry = z.union(entries);
  return z.union([entry, z.array(entry)]);
}

/** Every effect names itself; there is no default effect. */
function effectSchema(catalog: Registry<EffectSpec>) {
  const entry = z.union(catalog.names().map((name) => catalog.get(name).schema));
  return z.union([entry, z.array(entry)]);
}

function descriptions(visualizer: z.ZodType, effect: z.ZodType) {
  const metadata = z.registry<{ description: string; examples?: unknown[] }>();
  metadata.add(visualizer, {
    description:
      'One visualizer block or an ordered list; [] draws none. Omit visualizer to use the theme default.',
  });
  metadata.add(effect, {
    description:
      'One effect block or an ordered list applied in order; [] applies none. Omit effects to use the theme default.',
  });
  metadata.add(TimeSchema, {
    description:
      'Nonnegative seconds or MM:SS / H:MM:SS timecode. Fractions are allowed. Runtime validation checks the timecode.',
    examples: [83.5, '1:23.5', '1:02:03'],
  });
  metadata.add(ModSourceSchema, {
    description:
      'Audio feature (bass, mids, highs, rms, onset), band:<low>-<high> in Hz, since:/until: an annotation kind, in:<section> or in:<namespace>:<name>, or beat/bar. Runtime validation checks that a band has 30 <= low < high <= 16000.',
  });
  const fields = ProjectConfigSchema.shape;
  for (const [key, description] of Object.entries(PROJECT_DESCRIPTIONS))
    metadata.add(fields[key as keyof typeof fields], { description });
  metadata.add(GpuCanvasConfigSchema.shape.resolution, {
    description:
      'GPU drawing-buffer scale, independent of display pixel density. Half resolution uses one quarter of the pixels.',
  });
  metadata.add(GpuCanvasConfigSchema.shape.recoverySeconds, {
    description:
      'Maximum wall-clock wait for browser graphics restoration. Zero fails immediately; this does not change animation time.',
  });
  metadata.add(LiveConfigSchema.shape.input, {
    description:
      'Initial mixer input selection, stereo routing, gain and delay. Starting capture still requires the operator.',
  });
  metadata.add(LiveConfigSchema.shape.sequence, {
    description:
      'Saved-scene progression settings. Preset directories must exist in the live project.',
  });
  return metadata;
}

const PROJECT_DESCRIPTIONS = {
  title: 'Session title shown by themes.',
  plugins:
    'Plugin packages: installed package names, or ./ and ../ paths to local package directories relative to this file. Loading executes their schema and browser code; Setcast does not install them.',
  audio: 'Recorded master audio file inside the project directory.',
  background: 'Image or looping video inside the project directory.',
  backgroundFit:
    'Auto lets the theme choose; cover crops to fill; contain preserves the whole image.',
  theme: 'Built-in theme name or a CSS file inside the project directory.',
  css: 'Additional CSS file inside the project directory, appended after the theme.',
  renderer:
    'Offline renderer selection. Browser is the default; remotion requires the optional compatibility adapter.',
  output: 'Composition dimensions, frame rate and offline encoding settings.',
  clockOffset:
    'Displayed clock offset only. Audio, annotations and render ranges stay clip-relative.',
  clockTotal: 'Displayed total only; does not change audio or render duration.',
  bpm: 'Explicit tempo grid in beats per minute. Speculative beat estimates do not change it.',
  beatOffset:
    "Seconds into the audio of a bar's first beat for the explicit beat/bar grid. setcast analyze drafts the first detected beat, which may fall elsewhere in the bar.",
  branding:
    'Scene-owned logo, identity and rotating messages. Logo assets must stay inside the project.',
  announcements: 'Timed messages that temporarily replace rotating branding messages.',
  scenes: 'Saved live-scene directories recalled at explicit recorded timeline times.',
} as const;
