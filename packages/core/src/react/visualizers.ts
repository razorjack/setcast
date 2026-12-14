import type { ComponentType } from 'react';
import type { z } from 'zod';
import { SetcastError } from '../errors.ts';
import {
  resolveVisualizerConfig,
  visualizers,
  type VisualizerConfig,
  type VisualizerSpec,
} from '../visualizers.ts';
import { Mycelium, MyceliumConfigSchema } from './components/Mycelium.tsx';
import { Spill, SpillConfigSchema } from './components/Spill.tsx';
import { Bloom, BloomConfigSchema } from './components/Bloom.tsx';
import { Constellation, ConstellationConfigSchema } from './components/Constellation.tsx';
import { Field, FieldConfigSchema } from './components/Field.tsx';
import { Meters, MetersConfigSchema } from './components/Meters.tsx';
import { Oscilloscope, OscilloscopeConfigSchema } from './components/Oscilloscope.tsx';
import { Overview, OverviewConfigSchema } from './components/Overview.tsx';
import { Radial, RadialConfigSchema } from './components/Radial.tsx';
import { Ridgeline, RidgelineConfigSchema } from './components/Ridgeline.tsx';
import { Spectrogram, SpectrogramConfigSchema } from './components/Spectrogram.tsx';
import { Spectrum, SpectrumConfigSchema } from './components/Spectrum.tsx';
import { Tunnel, TunnelConfigSchema } from './components/Tunnel.tsx';
import { Vectorscope, VectorscopeConfigSchema } from './components/Vectorscope.tsx';

export { visualizers };

/** A spec plus the component that draws it. Registering one completes a schema-only entry. */
export interface Visualizer<C = unknown> extends VisualizerSpec {
  schema: z.ZodType<C>;
  component: ComponentType<{ config: C }>;
  /** A package visualizer's stylesheet, already inside `@layer fallback`; applied while a scene draws it. */
  css?: string;
}

export function defineVisualizer<C>(visualizer: Visualizer<C>): Visualizer<C> {
  if (completesSchemaOnlyEntry(visualizer.name)) {
    visualizers.replace({ ...visualizers.get(visualizer.name), ...visualizer });
  } else {
    visualizers.add(visualizer);
  }
  return visualizer;
}

/** `@setcast/core` registers a name with its schema alone; this entry fills in the component. */
function completesSchemaOnlyEntry(name: string): boolean {
  if (!visualizers.has(name)) return false;
  return !(visualizers.get(name) as Visualizer).component;
}

export function resolveVisualizer(config: VisualizerConfig) {
  const resolved = resolveVisualizerConfig(config);
  const { component } = visualizers.get(resolved.name) as Visualizer;
  if (!component) {
    throw new SetcastError(
      `Visualizer "${resolved.name}" has no component`,
      'It was registered with a schema only. Register it with `defineVisualizer` from @setcast/core/react.',
    );
  }
  return { Component: component, config: resolved };
}

defineVisualizer({ name: 'spectrum', schema: SpectrumConfigSchema, component: Spectrum });
defineVisualizer({ name: 'radial', schema: RadialConfigSchema, component: Radial });
defineVisualizer({ name: 'meters', schema: MetersConfigSchema, component: Meters });
defineVisualizer({
  name: 'oscilloscope',
  schema: OscilloscopeConfigSchema,
  component: Oscilloscope,
});
defineVisualizer({ name: 'vectorscope', schema: VectorscopeConfigSchema, component: Vectorscope });
defineVisualizer({ name: 'spectrogram', schema: SpectrogramConfigSchema, component: Spectrogram });
defineVisualizer({ name: 'ridgeline', schema: RidgelineConfigSchema, component: Ridgeline });
defineVisualizer({ name: 'overview', schema: OverviewConfigSchema, component: Overview });
defineVisualizer({ name: 'bloom', schema: BloomConfigSchema, component: Bloom });
defineVisualizer({ name: 'mycelium', schema: MyceliumConfigSchema, component: Mycelium });
defineVisualizer({ name: 'spill', schema: SpillConfigSchema, component: Spill });
defineVisualizer({ name: 'field', schema: FieldConfigSchema, component: Field });
defineVisualizer({ name: 'tunnel', schema: TunnelConfigSchema, component: Tunnel });
defineVisualizer({
  name: 'constellation',
  schema: ConstellationConfigSchema,
  component: Constellation,
});
