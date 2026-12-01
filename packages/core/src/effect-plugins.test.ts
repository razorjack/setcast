import { expect, test } from 'vite-plus/test';
import { z } from 'zod';
import { effectNameConflict, effectPluginSpec } from './effect-plugins.ts';
import { effectSchema, EffectScopeSchema } from './effects.ts';
import { numberSetting } from './visualizers.ts';

const leakSchema = effectSchema('leak', 0.5, {
  warmth: numberSetting('warmth', 0, 1).default(0.6),
  scope: EffectScopeSchema,
});

test('a definition becomes a spec with parsed routes and filled-in flags', () => {
  const spec = effectPluginSpec('setcast-fx-leak', {
    name: 'leak',
    schema: leakSchema,
    routes: [{ source: 'highs', target: 'fx-leak-swell', smooth: 0.4 }],
  });
  expect(spec.routes).toEqual([
    expect.objectContaining({
      scope: 'mix',
      source: 'highs',
      target: 'fx-leak-swell',
      smooth: 0.4,
    }),
  ]);
  expect(spec).toMatchObject({ layers: false, travel: false });
});

test('a schema must name its effect and switch it on with the name alone', () => {
  const spec = (schema: z.ZodType) => () =>
    effectPluginSpec('setcast-fx-leak', { name: 'leak', schema });
  expect(spec(z.strictObject({ name: z.string(), amount: z.number().default(1) }))).toThrow(
    expect.objectContaining({
      message: expect.stringContaining("without name: z.literal('leak')"),
    }),
  );
  expect(spec(z.strictObject({ name: z.literal('leak'), amount: z.number() }))).toThrow(
    expect.objectContaining({
      message: expect.stringContaining('does not parse { name: leak } to an amount from 0 to 1'),
      hint: expect.stringContaining('Give amount a default from 0 to 1'),
    }),
  );
  expect(spec(effectSchema('leak', 2, {}))).toThrow('(got 2)');
  expect(
    spec(z.strictObject({ name: z.literal('leak'), amount: z.number().default(NaN) })),
  ).toThrow('does not parse { name: leak } to an amount from 0 to 1');
  const renamed = z.strictObject({
    name: z.literal('leak').transform(() => 'grain'),
    amount: z.number().default(1),
  });
  expect(spec(renamed)).toThrow('that JSON Schema cannot represent');
  const doubled = effectSchema('leak', 1, {
    gain: z.preprocess((gain) => Number(gain) * 2, z.number()).default(1),
  });
  expect(spec(doubled)).toThrow('Transforms cannot appear in an effect schema');
  expect(spec(z.string())).toThrow('not an object schema');
});

test('scope must accept exactly frame and art', () => {
  const withScope = (scope: z.ZodType) => () =>
    effectPluginSpec('setcast-fx-leak', {
      name: 'leak',
      schema: effectSchema('leak', 1, { scope }),
    });
  expect(withScope(z.string().default('frame'))).toThrow(
    expect.objectContaining({ hint: expect.stringContaining('EffectScopeSchema') }),
  );
  expect(withScope(z.enum(['frame']).default('frame'))).toThrow('exactly frame and art');
  expect(withScope(z.enum(['frame', 'art', 'credits']).default('frame'))).toThrow(
    'exactly frame and art',
  );
  expect(withScope(z.enum(['frame', 'art']).catch('art'))).toThrow(
    'catch cannot appear in an effect schema',
  );
  expect(withScope(EffectScopeSchema)).not.toThrow();
  expect(withScope(z.enum(['frame', 'art']).optional())).not.toThrow();
});

test('routes are checked under the package name and stay on the effect’s own targets', () => {
  const routes = (route: Record<string, unknown>) => () =>
    effectPluginSpec('setcast-fx-leak', {
      name: 'leak',
      schema: leakSchema,
      routes: [{ source: 'highs', target: 'fx-leak' }, route as never],
    });
  expect(routes({ source: 'treble', target: 'fx-leak' })).toThrow(
    expect.objectContaining({
      message: expect.stringMatching(
        /^Plugin "setcast-fx-leak" has an invalid route at leak\.routes\[1\]\.source \(got "treble"\): Unknown source "treble"/,
      ),
    }),
  );
  expect(routes({ source: 'band:40-90', target: 'fx-leak-kick' })).not.toThrow();
  expect(routes({ source: 'in:vj:wash', target: 'fx-leak-wash', window: 2 })).not.toThrow();
  expect(routes({ source: 'band:90-40', target: 'fx-leak' })).toThrow(
    'invalid route at leak.routes[1].source (got "band:90-40"): Source "band:90-40" has its low frequency',
  );
  expect(routes({ source: 'bass', target: 'glow' })).toThrow(
    'routes leak.routes[1] to "glow", outside its own targets',
  );
  expect(routes({ source: 'bass', target: 'fx-leaky' })).toThrow('outside its own targets');
  expect(routes({ source: 'bass', target: 'fx-leak-' })).toThrow('outside its own targets');
  expect(routes({ source: 'bass', target: 'fx-leak', range: [0, 1n] })).toThrow(
    'invalid route at leak.routes[1].range[1] (got 1n)',
  );
  expect(routes({ source: 'bass', target: 'Leak' })).toThrow(
    'invalid route at leak.routes[1].target (got "Leak"): Target must be kebab-case',
  );
  expect(routes({ source: 'bass', target: 'fx-leak-glow', scope: 'play' })).toThrow(
    expect.objectContaining({
      hint: 'Effects read stage (mix) modulation. Remove scope from the route.',
    }),
  );
});

test('names may not repeat or extend another effect with a hyphen, in either direction', () => {
  const builtIns = ['grain', 'grade', 'crt'];
  expect(effectNameConflict(builtIns, 'leak')).toBeNull();
  expect(effectNameConflict(builtIns, 'grain')).toBe('"grain" is already an effect');
  expect(effectNameConflict(builtIns, 'grain-flicker')).toBe(
    '"grain-flicker" would own fx-grain-flicker, a reaction target of "grain"',
  );
  expect(effectNameConflict(['leak-glow'], 'leak')).toBe(
    '"leak-glow" would own fx-leak-glow, a reaction target of "leak"',
  );
  expect(effectNameConflict(['grain'], 'grainy')).toBeNull();
});
