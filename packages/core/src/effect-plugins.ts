import { z } from 'zod';
import { SetcastError, describeValue, zodIssues } from './errors.ts';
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
  const parsed = defaults.success ? (defaults.data as { name?: unknown; amount?: unknown }) : {};
  const amount = parsed.amount;
  const switchesOn =
    parsed.name === name && typeof amount === 'number' && amount >= 0 && amount <= 1;
  if (!switchesOn) {
    const received = defaults.success ? describeValue(amount) : 'a parse error';
    throw new SetcastError(
      `Plugin "${packageName}" has an effect schema that does not parse { name: ${name} } to an amount from 0 to 1 (got ${received}).`,
      'Themes and the effect toggles switch an effect on with its name alone. Give amount a default from 0 to 1, and give every other required setting a default or make it optional; effectSchema(name, defaultAmount, shape) does this for amount.',
    );
  }
  if ('scope' in properties) requireScope(packageName, name, schema, properties.scope);
}

/**
 * The schema's properties as JSON Schema. Configured effects travel as JSON to the browser and
 * are parsed there again, so the schema must describe the same JSON on both sides: the output
 * conversion rejects transforms, which would parse differently the second time.
 */
function jsonProperties(packageName: string, name: string, schema: z.ZodType) {
  let input;
  try {
    input = z.toJSONSchema(schema, { io: 'input' });
    z.toJSONSchema(schema, { io: 'output' });
    rejectValueChanges(schema, 'effect');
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

/**
 * Rejects `transform` (also inside `preprocess`), `catch` and `overwrite` checks (`trim`,
 * `toLowerCase` and `toUpperCase` among them) anywhere in a plugin's schema. JSON Schema conversion
 * accepts them in some positions, but they change a value as it parses, so a saved scene or
 * `inspect --appearance` output that writes the parsed entry back could change it again on the
 * next load, and `catch` would turn an invalid value into a valid one without an error.
 */
export function rejectValueChanges(schema: z.ZodType, kind: 'visualizer' | 'effect') {
  const seen = new Set<unknown>();
  const visit = (node: unknown) => {
    if (seen.has(node) || !isSchema(node)) return;
    seen.add(node);
    const { def } = node._zod;
    const change = valueChange(def);
    if (change)
      throw new Error(
        `${change} cannot appear in ${kind === 'effect' ? 'an effect' : 'a visualizer'} schema`,
      );
    for (const member of Object.values(def)) {
      if (Array.isArray(member)) member.forEach(visit);
      else if (isSchema(member)) visit(member);
      else if (member && typeof member === 'object') Object.values(member).forEach(visit);
    }
  };
  visit(schema);
}

function valueChange(def: { type?: string; check?: string }): string | null {
  if (def.type === 'transform') return 'Transforms';
  if (def.type === 'catch') return 'catch';
  if (def.check === 'overwrite') return 'overwrite (also trim, toLowerCase and toUpperCase)';
  return null;
}

function isSchema(node: unknown): node is { _zod: { def: { type?: string; check?: string } } } {
  return typeof node === 'object' && node !== null && '_zod' in node;
}

/** The host reads `config.scope` to place the filter, so it must mean what the built-ins mean. */
function requireScope(packageName: string, name: string, schema: z.ZodType, scope: unknown) {
  const { enum: values, default: fallback } = scope as { enum?: unknown[]; default?: unknown };
  const parsesTo = (value: string) => {
    const parsed = schema.safeParse({ name, scope: value });
    return parsed.success && (parsed.data as { scope?: unknown }).scope === value;
  };
  const exact =
    values?.length === 2 &&
    parsesTo('frame') &&
    parsesTo('art') &&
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
    const received = describeValue(valueAt(written, parsed.error.issues[0]!.path));
    throw new SetcastError(
      `Plugin "${packageName}" has an invalid route at ${name}.routes${issue.path} (got ${received}): ${issue.message}`,
      'Effect routes use the same keys as modulation: in setcast.yaml (source, target, range, curve, smooth, window, when).',
    );
  }
  for (const [index, route] of parsed.data.entries()) {
    const at = `${name}.routes[${index}]`;
    const strength = strengthTarget(name);
    const reaction = route.target.startsWith(`${strength}-`)
      ? route.target.slice(strength.length + 1)
      : null;
    if (route.target !== strength && !reaction)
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

/** A value from package code for an error message; JSON cannot represent every JavaScript value. */

function valueAt(written: unknown, path: readonly PropertyKey[]): unknown {
  let value = written;
  for (const key of path) {
    if (value === null || typeof value !== 'object') return undefined;
    value = (value as Record<PropertyKey, unknown>)[key];
  }
  return value;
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
