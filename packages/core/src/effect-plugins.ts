import { z } from 'zod';
import { SetcastError, zodIssues } from './errors.ts';
import { strengthTarget, type EffectSpec } from './effects.ts';
import { ModPatchSchema, type ModRoute, type ModRouteInput } from './modulation.ts';
import type { EffectDefinition } from './plugins.ts';

/**
 * A package's effect definition as an `EffectSpec`: its schema checked, its routes parsed and its
 * flags filled in. The Node loader and the generated browser entry both call it, so the two sides
 * agree on what a package provides.
 */
export function effectPluginSpec(packageName: string, definition: EffectDefinition): EffectSpec {
  const { name, schema } = definition;
  requireEffectSchema(packageName, name, schema);
  return {
    name,
    schema,
    routes: effectPluginRoutes(packageName, name, definition.routes ?? []),
    layers: definition.layers === true,
    travel: definition.travel === true,
  };
}

function requireEffectSchema(packageName: string, name: string, schema: z.ZodType) {
  const properties = jsonProperties(packageName, name, schema);
  const literal = properties.name;
  if (!literal || typeof literal !== 'object' || !('const' in literal) || literal.const !== name)
    throw new SetcastError(
      `Plugin "${packageName}" has an effect schema without name: z.literal('${name}').`,
      `Build the schema with effectSchema('${name}', defaultAmount, { ... }) from @setcast/core, or add name: z.literal('${name}').`,
    );
  const defaults = schema.safeParse({ name });
  const amount = defaults.success ? (defaults.data as { amount?: unknown }).amount : undefined;
  if (typeof amount !== 'number' || amount < 0 || amount > 1)
    throw new SetcastError(
      `Plugin "${packageName}" has an effect schema that does not parse { name: ${name} } to an amount from 0 to 1 (got ${defaults.success ? JSON.stringify(amount) : 'a parse error'}).`,
      'Themes and the effect toggles switch an effect on with its name alone. Give amount and every other setting a default; effectSchema(name, defaultAmount, shape) does this for amount.',
    );
  if ('scope' in properties) requireScope(packageName, name, schema, defaults.data);
}

function jsonProperties(packageName: string, name: string, schema: z.ZodType) {
  let input;
  try {
    input = z.toJSONSchema(schema, { io: 'input' });
  } catch (cause) {
    throw new SetcastError(
      `Plugin "${packageName}" has an effect schema for "${name}" that JSON Schema cannot represent: ${(cause as Error).message}`,
      'Use JSON-compatible Zod types (objects, numbers, strings, booleans, enums, arrays) without transforms.',
      { cause },
    );
  }
  if (input.type !== 'object' || !input.properties)
    throw new SetcastError(
      `Plugin "${packageName}" has an effect schema for "${name}" that is not an object schema.`,
      `Use effectSchema('${name}', defaultAmount, { ... }) from @setcast/core, or z.strictObject({ name: z.literal('${name}'), ... }).`,
    );
  return input.properties;
}

/** The host reads `config.scope` to place the filter, so it must mean what the built-ins mean. */
function requireScope(packageName: string, name: string, schema: z.ZodType, defaults: unknown) {
  const parsedScope = (scope: string) => {
    const parsed = schema.safeParse({ name, scope });
    return parsed.success ? (parsed.data as { scope?: unknown }).scope : undefined;
  };
  const fallback = (defaults as { scope?: unknown }).scope;
  const exact =
    parsedScope('frame') === 'frame' &&
    parsedScope('art') === 'art' &&
    !schema.safeParse({ name, scope: 'stage' }).success &&
    (fallback === undefined || fallback === 'frame' || fallback === 'art');
  if (!exact)
    throw new SetcastError(
      `Plugin "${packageName}" has an effect "${name}" whose scope does not accept exactly frame and art.`,
      'Use scope: EffectScopeSchema from @setcast/core, or remove scope if the effect has no filter to place.',
    );
}

function effectPluginRoutes(
  packageName: string,
  name: string,
  written: readonly ModRouteInput[],
): ModRoute[] {
  const parsed = ModPatchSchema.safeParse(written);
  if (!parsed.success) {
    const issue = zodIssues(parsed.error)[0]!;
    throw new SetcastError(
      `Plugin "${packageName}" has an invalid route at effect.routes${issue.path}: ${issue.message}`,
      'Effect routes use the same keys as modulation: in setcast.yaml (source, target, range, curve, smooth, window, when).',
    );
  }
  for (const [index, route] of parsed.data.entries()) {
    const at = `effect.routes[${index}]`;
    const strength = strengthTarget(name);
    if (route.target !== strength && !route.target.startsWith(`${strength}-`))
      throw new SetcastError(
        `Plugin "${packageName}" routes ${at} to "${route.target}", outside its own targets.`,
        `Route to ${strength} or ${strength}-<reaction>, so the package cannot change a theme's or another effect's targets.`,
      );
    if (route.scope !== 'mix')
      throw new SetcastError(
        `Plugin "${packageName}" gives ${at} scope: ${route.scope}, which an effect cannot read.`,
        'Effects read stage (mix) modulation. Remove scope from the route.',
      );
  }
  return parsed.data;
}

/**
 * Why `name` cannot join `existing` effect names, or null when it can. Every effect owns the target
 * `fx-<name>` and the targets under `fx-<name>-`, so one name may not be a hyphen-delimited prefix
 * of another: `grain-flicker` would own grain's reaction target `fx-grain-flicker`.
 */
export function effectNameConflict(existing: readonly string[], name: string): string | null {
  if (existing.includes(name)) return `"${name}" is already an effect`;
  const clash = existing.find(
    (other) => name.startsWith(`${other}-`) || other.startsWith(`${name}-`),
  );
  if (!clash) return null;
  const [shorter, longer] = clash.length < name.length ? [clash, name] : [name, clash];
  return `"${longer}" would own fx-${longer}, a reaction target of "${shorter}"`;
}
