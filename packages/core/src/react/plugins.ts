import { effectPluginSpec } from '../effect-plugins.ts';
import type { EffectDefinition, PackageDefinition, VisualizerDefinition } from '../plugins.ts';
import { defineEffect, type Effect, type EffectDrawing } from './effects.tsx';
import { defineVisualizer, type Visualizer } from './visualizers.ts';

/** The plugins of one package that a bundle registers, by kind and name, each with its stylesheet. */
export interface PluginSelection {
  visualizers: Record<string, string | null>;
  effects: Record<string, string | null>;
}

/**
 * Registers the selected plugins of a package in the browser after checking that its
 * `/setcast/browser` export draws exactly what `/setcast` defines. The generated plugin entry calls
 * it before the host mounts its scene; packages never call it themselves.
 */
export function definePlugins(
  packageName: string,
  definition: PackageDefinition,
  drawings: unknown,
  selection: PluginSelection,
) {
  const maps = requireDrawingMaps(packageName, drawings);
  const visualizers = definition.visualizers ?? [];
  const effects = definition.effects ?? [];
  requireMatchingNames(packageName, 'visualizers', visualizers, maps.visualizers);
  requireMatchingNames(packageName, 'effects', effects, maps.effects);
  const visualizerDrawings = new Map(
    visualizers.map((visualizer) => [
      visualizer.name,
      requireComponent(packageName, visualizer.name, maps.visualizers[visualizer.name]),
    ]),
  );
  const effectDrawings = new Map(
    effects.map((effect) => [
      effect.name,
      requireEffectDrawing(packageName, effect, maps.effects[effect.name]),
    ]),
  );
  for (const [name, css] of Object.entries(selection.visualizers)) {
    const visualizer = visualizers.find((entry) => entry.name === name)!;
    definePluginVisualizer(packageName, visualizer, visualizerDrawings.get(name), css ?? undefined);
  }
  for (const [name, css] of Object.entries(selection.effects)) {
    const effect = effects.find((entry) => entry.name === name)!;
    definePluginEffect(packageName, effect, effectDrawings.get(name), css ?? undefined);
  }
}

type DrawingMap = Record<string, unknown>;

function requireDrawingMaps(packageName: string, drawings: unknown) {
  const prefix = `Plugin package "${packageName}": the default export of /setcast/browser`;
  const shape =
    'Export { visualizers: { name: Component }, effects: { name: { filter, Under, Over } } }';
  if (!isObject(drawings))
    throw new Error(`${prefix} is ${kindOf(drawings)}, not an object. ${shape}.`);
  const unknown = Object.keys(drawings).find((key) => key !== 'visualizers' && key !== 'effects');
  if (unknown !== undefined)
    throw new Error(`${prefix} has an unknown key "${unknown}". ${shape}.`);
  const { visualizers = {}, effects = {} } = drawings as Record<string, unknown>;
  for (const [kind, map] of Object.entries({ visualizers, effects })) {
    if (!isObject(map))
      throw new Error(
        `${prefix} has ${kind} that is ${kindOf(map)}, not an object of drawings by name. ${shape}.`,
      );
  }
  return { visualizers: visualizers as DrawingMap, effects: effects as DrawingMap };
}

function requireMatchingNames(
  packageName: string,
  kind: 'visualizers' | 'effects',
  defined: readonly { name: string }[],
  drawn: DrawingMap,
) {
  const singular = kind === 'visualizers' ? 'visualizer' : 'effect';
  const names = defined.map((entry) => entry.name);
  const missing = names.find((name) => !Object.hasOwn(drawn, name));
  if (missing !== undefined)
    throw new Error(
      `Plugin package "${packageName}" defines ${singular} "${missing}" in /setcast, but /setcast/browser has no ${kind}.${missing} drawing. Add it to the ${kind} map of the browser entry's default export.`,
    );
  const extra = Object.keys(drawn).find((name) => !names.includes(name));
  if (extra !== undefined)
    throw new Error(
      `Plugin package "${packageName}" draws ${singular} "${extra}" in /setcast/browser, but /setcast defines no ${singular} of that name. Define it in ${kind} of /setcast, or remove the drawing. Defined: ${names.join(', ') || 'none'}.`,
    );
}

/**
 * Registers one visualizer of a package in the browser. The generated plugin entry calls it,
 * through `definePlugins`, before the host mounts its scene; packages never call it themselves.
 */
export function definePluginVisualizer(
  packageName: string,
  definition: VisualizerDefinition,
  component: unknown,
  css?: string,
): Visualizer {
  const { name, schema, wholeSet, audio } = definition;
  return defineVisualizer({
    name,
    schema,
    wholeSet,
    audio,
    component: requireComponent(packageName, name, component),
    css,
  });
}

function requireComponent(
  packageName: string,
  name: string,
  component: unknown,
): Visualizer['component'] {
  if (isComponent(component)) return component as Visualizer['component'];
  throw new Error(
    `Plugin package "${packageName}": visualizers.${name} in /setcast/browser is ${kindOf(component)}, not a React component. Export a function component, or what memo, forwardRef or lazy returns, not an element such as <Pulse />.`,
  );
}

/**
 * Registers one effect of a package in the browser. The generated plugin entry calls it, through
 * `definePlugins`, before the host mounts its scene; packages never call it themselves.
 */
export function definePluginEffect(
  packageName: string,
  definition: EffectDefinition,
  drawing: unknown,
  css?: string,
): Effect {
  const spec = effectPluginSpec(packageName, definition);
  const { filter, Under, Over } = requireEffectDrawing(packageName, definition, drawing);
  return defineEffect({ ...spec, filter, Under, Over, css } as Effect);
}

/** An effect drawing whose members have the right types and whose layers the definition declares. */
function requireEffectDrawing(
  packageName: string,
  definition: EffectDefinition,
  drawing: unknown,
): EffectDrawing {
  const checked = requireDrawing(packageName, definition.name, drawing);
  if ((checked.Under || checked.Over) && definition.layers !== true)
    throw new Error(
      `Plugin package "${packageName}": effects.${definition.name} in /setcast/browser has ${checked.Under ? 'Under' : 'Over'} layers, but the effect's layers is not true in /setcast. Add layers: true so Node knows that a transparent output omits them.`,
    );
  return checked;
}

function requireDrawing(packageName: string, name: string, drawing: unknown): EffectDrawing {
  const prefix = `Plugin package "${packageName}": effects.${name} in /setcast/browser`;
  if (typeof drawing !== 'object' || drawing === null || Array.isArray(drawing))
    throw new Error(
      `${prefix} is ${kindOf(drawing)}, not an object. Give it at least one of filter, Under and Over, such as effects: { ${name}: { Over: Layer } }.`,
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
      `${prefix} has none of filter, Under and Over. Give it at least one of them, such as { Over: Layer }.`,
    );
  return drawing as EffectDrawing;
}

function kindOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return typeof value;
}

const WRAPPED_COMPONENTS = new Set([
  Symbol.for('react.memo'),
  Symbol.for('react.forward_ref'),
  Symbol.for('react.lazy'),
]);

/** A function component, or what `memo`, `forwardRef` and `lazy` return; never an element. */
function isComponent(layer: unknown): boolean {
  if (typeof layer === 'function') return true;
  if (typeof layer !== 'object' || layer === null) return false;
  return WRAPPED_COMPONENTS.has((layer as { $$typeof?: symbol }).$$typeof!);
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
