import { useId, useMemo, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import type { z } from 'zod';
import { effects, strengthTarget, type EffectConfig, type EffectSpec } from '../effects.ts';
import { SetcastError } from '../errors.ts';
import { effectPluginSpec } from '../effect-plugins.ts';
import type { EffectPlugin } from '../plugins.ts';
import { clamp } from '../motion.ts';
import type { RenderFrame } from './frame.tsx';
import { Crt, crtFilter } from './effects/Crt.tsx';
import { glitchFilter } from './effects/Glitch.tsx';
import { gradeFilter } from './effects/Grade.tsx';
import { Haze } from './effects/Haze.tsx';
import { Signal, signalFilter } from './effects/Signal.tsx';
import { Vhs, vhsFilter } from './effects/Vhs.tsx';
import { Grain } from './effects/Grain.tsx';
import {
  CrtConfigSchema,
  GlitchConfigSchema,
  GradeConfigSchema,
  GrainConfigSchema,
  HazeConfigSchema,
  SignalConfigSchema,
  VhsConfigSchema,
} from '../effects.ts';

export { effects };

/** What an effect draws from on one frame. */
export interface EffectFrame<C> {
  config: C;
  /** `amount` times the effect's strength target (`fx-<name>`), 0..1. */
  strength: number;
  frame: RenderFrame;
}

/** Layers of an effect; they read the rest of the frame with `useFrame()`. */
export type EffectLayers<C> = ComponentType<{ config: C; strength: number }>;

/**
 * A spec plus what it draws. `filter` returns the primitives of this frame's SVG filter, or null
 * when the effect filters nothing on this frame. `Under` draws over the art and below the
 * visualizers and credits; `Over` draws over the whole scene.
 */
export interface Effect<C = EffectConfig> extends EffectSpec {
  schema: z.ZodType<C>;
  filter?: (effect: EffectFrame<C>) => ReactNode;
  Under?: EffectLayers<C>;
  Over?: EffectLayers<C>;
}

const draws = (effect: Effect) => Boolean(effect.filter || effect.Under || effect.Over);

/** `@setcast/core` registers each name with its schema and routes; this adds what it draws. */
export function defineEffect<C>(effect: Effect<C>): Effect<C> {
  if (effects.has(effect.name) && !draws(effects.get(effect.name) as Effect)) {
    effects.replace({ ...effects.get(effect.name), ...effect } as EffectSpec);
  } else {
    effects.add(effect as EffectSpec);
  }
  return effect;
}

/** What an effect package's /setcast/browser entry exports by default. */
export type EffectDrawing<C = EffectConfig> = Pick<Effect<C>, 'filter' | 'Under' | 'Over'>;

/**
 * Registers an installed package's effect in the browser. The generated plugin entry calls it
 * before the host mounts its scene; packages never call it themselves.
 */
export function definePluginEffect(
  packageName: string,
  plugin: EffectPlugin,
  drawing: EffectDrawing | undefined,
): Effect {
  const spec = effectPluginSpec(packageName, plugin.effect);
  const { filter, Under, Over } = requireDrawing(packageName, drawing);
  if ((Under || Over) && !spec.layers)
    throw new Error(
      `Effect package "${packageName}": the drawing has ${Under ? 'Under' : 'Over'} layers, but effect.layers is not true in /setcast. Add layers: true so Node knows that a transparent output omits them.`,
    );
  return defineEffect({ ...spec, filter, Under, Over } as Effect);
}

function requireDrawing(packageName: string, drawing: unknown): EffectDrawing {
  const prefix = `Effect package "${packageName}": the default export of /setcast/browser`;
  if (typeof drawing !== 'object' || drawing === null || Array.isArray(drawing))
    throw new Error(
      `${prefix} is ${kindOf(drawing)}, not an object. Export an object with at least one of filter, Under and Over, such as { Over: Leak }.`,
    );
  const { filter, Under, Over } = drawing as Record<string, unknown>;
  if (filter !== undefined && typeof filter !== 'function')
    throw new Error(
      `${prefix} has a filter that is ${typeof filter}, not a function. Export filter as a function, or leave it out.`,
    );
  for (const [member, layer] of Object.entries({ Under, Over })) {
    if (layer !== undefined && !isComponent(layer))
      throw new Error(
        `${prefix} has an ${member} that is ${typeof layer}, not a React component. Export ${member} as a component, or leave it out.`,
      );
  }
  if (!filter && !Under && !Over)
    throw new Error(
      `${prefix} has none of filter, Under and Over. Export an object with at least one of them, such as { Over: Leak }.`,
    );
  return drawing as EffectDrawing;
}

function kindOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return typeof value;
}

/** A function component, or what `memo`, `forwardRef` and `lazy` return. */
function isComponent(layer: unknown): boolean {
  if (typeof layer === 'function') return true;
  return typeof layer === 'object' && layer !== null && '$$typeof' in layer;
}

/** One configured effect at this frame. */
export interface ActiveEffect {
  effect: Effect;
  config: EffectConfig;
  strength: number;
  /** The SVG filter's id, unique to this stage. */
  filterId: string;
}

/**
 * The drawing of an effect the loader already resolved. The config is not parsed again: the
 * loader rebases declared media paths after parsing, so a package schema that checks a path's
 * form could reject the rebased value.
 */
export function resolveEffect(config: EffectConfig): { effect: Effect; config: EffectConfig } {
  const effect = effects.get(config.name) as Effect;
  if (!draws(effect)) {
    throw new SetcastError(
      `Effect "${config.name}" draws nothing`,
      'It was registered with a schema only. Register it with `defineEffect` from @setcast/core/react.',
    );
  }
  return { effect, config };
}

/**
 * The project's effects with this frame's strengths. An effect whose strength is 0 draws nothing.
 * Filter ids are unique to the stage, because live output mounts the next scene beside the
 * current one in the same document.
 */
export function useActiveEffects(frame: RenderFrame): ActiveEffect[] {
  const configs = frame.composition.project.effects;
  const resolved = useMemo(() => configs.map((config) => resolveEffect(config)), [configs]);
  const stageId = useId().replace(/[^\w-]/g, '');
  return resolved.flatMap(({ effect, config }, index) => {
    const strength = clamp(
      config.amount * (frame.modulation[strengthTarget(config.name)] ?? 1),
      0,
      1,
    );
    if (strength === 0) return [];
    return [{ effect, config, strength, filterId: `sc-fx-${stageId}-${index}` }];
  });
}

/** One frame's SVG filter of an effect, and where it applies. */
export interface EffectFilter {
  id: string;
  scope: 'frame' | 'art';
  primitives: ReactNode;
}

export function effectFilters(active: readonly ActiveEffect[], frame: RenderFrame): EffectFilter[] {
  return active.flatMap(({ effect, config, strength, filterId }) => {
    const primitives = effect.filter?.({ config, strength, frame });
    if (primitives === undefined || primitives === null) return [];
    const scope = config.scope === 'art' ? 'art' : 'frame';
    return [{ id: filterId, scope, primitives }];
  });
}

/** The CSS `filter` that chains the filters of one scope, in the order the effects apply. */
export function filterChain(filters: readonly EffectFilter[], scope: 'frame' | 'art') {
  const chain = filters.filter((filter) => filter.scope === scope);
  if (chain.length === 0) return undefined;
  return chain.map((filter) => `url(#${filter.id})`).join(' ');
}

/**
 * `--fx-art-filter` for `.sc-bg`. While an art-scoped effect is configured the art always has a
 * filter, an identity one between bursts, so the stacking of the art's own layers never changes
 * from frame to frame.
 */
export function artFilterVar(
  configs: readonly EffectConfig[],
  filters: readonly EffectFilter[],
): CSSProperties {
  if (!configs.some((config) => config.scope === 'art')) return {};
  return { '--fx-art-filter': filterChain(filters, 'art') ?? 'brightness(1)' };
}

/**
 * The filters, inside the stage so their CSS properties (`flood-color`, for example) read the
 * theme's variables. The frame filter outside the stage refers to them by id.
 */
export function EffectFilterDefinitions({ filters }: { filters: readonly EffectFilter[] }) {
  if (filters.length === 0) return null;
  return (
    <svg className="sc-fx-filters" aria-hidden="true" width="0" height="0">
      {filters.map(({ id, primitives }) => (
        <filter
          key={id}
          id={id}
          x="0"
          y="0"
          width="1"
          height="1"
          filterUnits="objectBoundingBox"
          primitiveUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          {primitives}
        </filter>
      ))}
    </svg>
  );
}

/** Each effect's layers under its stable root class, `.sc-fx-<name>`. */
export function EffectLayersOf({
  active,
  place,
}: {
  active: readonly ActiveEffect[];
  place: 'Under' | 'Over';
}) {
  return active.map(({ effect, config, strength, filterId }) => {
    const Layers = effect[place];
    if (!Layers) return null;
    return (
      <div
        key={filterId}
        className={`sc-fx sc-fx-${config.name}`}
        data-layer={place === 'Under' ? 'under' : 'over'}
        style={{ '--fx-strength': strength.toFixed(4) }}
      >
        <Layers config={config} strength={strength} />
      </div>
    );
  });
}

defineEffect({ ...effects.get('grain'), schema: GrainConfigSchema, Over: Grain });
defineEffect({ ...effects.get('grade'), schema: GradeConfigSchema, filter: gradeFilter });
defineEffect({ ...effects.get('crt'), schema: CrtConfigSchema, filter: crtFilter, Over: Crt });
defineEffect({ ...effects.get('haze'), schema: HazeConfigSchema, Under: Haze });
defineEffect({ ...effects.get('glitch'), schema: GlitchConfigSchema, filter: glitchFilter });
defineEffect({ ...effects.get('vhs'), schema: VhsConfigSchema, filter: vhsFilter, Over: Vhs });
defineEffect({
  ...effects.get('signal'),
  schema: SignalConfigSchema,
  filter: signalFilter,
  Over: Signal,
});
