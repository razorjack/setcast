import { z } from 'zod';
import { ConfigError } from './errors.ts';
import { ModPatchSchema, type ModRoute, type ModRouteInput } from './modulation.ts';
import type { ResolvedProject, SceneProject } from './project.ts';
import { Registry } from './registry.ts';
import { numberSetting, parseBlock, wholeNumberSetting } from './visualizers.ts';

/**
 * An effect's block. `amount` is its strength; an unknown key is reported with the keys the effect
 * does take.
 */
function effectSchema<Name extends string, Shape extends z.ZodRawShape>(
  name: Name,
  amount: number,
  shape: Shape,
) {
  const takes = `${name} takes: ${['amount', ...Object.keys(shape)].join(', ')}.`;
  return z.strictObject(
    {
      name: z.literal(name),
      amount: numberSetting('amount', 0, 1).default(amount),
      ...shape,
    },
    {
      error: (issue) => {
        if (issue.code !== 'unrecognized_keys') return undefined;
        return `Unknown key "${issue.keys[0]}". ${takes}`;
      },
    },
  );
}

/** Where a filter effect applies: the whole frame, or only the background art. */
const ScopeSchema = z
  .enum(['frame', 'art'], { error: 'scope must be frame or art.' })
  .default('frame');

export const GrainConfigSchema = effectSchema('grain', 0.5, {
  /** Grain size as a multiple of the default, which suits a 1080p frame. */
  size: numberSetting('size', 0.5, 3).default(1),
  /** How much dust and how many scratches the film carries. */
  dust: numberSetting('dust', 0, 1).default(0.5),
  /** How far the exposure flickers with the bass. */
  flicker: numberSetting('flicker', 0, 1).default(0.5),
});
export type GrainConfig = z.infer<typeof GrainConfigSchema>;

export const GRADE_LOOKS = ['bleach', 'cross', 'mono', 'night', 'warm', 'cold'] as const;
export type GradeLook = (typeof GRADE_LOOKS)[number];

export const GradeConfigSchema = effectSchema('grade', 0.7, {
  look: z
    .enum(GRADE_LOOKS, { error: `look must be one of ${GRADE_LOOKS.join(', ')}.` })
    .default('bleach'),
  scope: ScopeSchema,
});
export type GradeConfig = z.infer<typeof GradeConfigSchema>;

export const CrtConfigSchema = effectSchema('crt', 0.6, {
  /** Scanlines across the frame's short side; the pitch rounds to whole pixels. */
  lines: wholeNumberSetting('lines', 120, 1080).default(360),
  /** Draws the aperture grille, the fine vertical stripes of red, green and blue phosphor. */
  mask: z.boolean({ error: 'mask must be true or false.' }).default(true),
});
export type CrtConfig = z.infer<typeof CrtConfigSchema>;

export const HazeConfigSchema = effectSchema('haze', 0.5, {
  /** How far the music carries the smoke, as a multiple of the default. 0 holds it still. */
  drift: numberSetting('drift', 0, 3).default(1),
});
export type HazeConfig = z.infer<typeof HazeConfigSchema>;

export const GLITCH_TRIGGERS = ['drop', 'entrance', 'onset'] as const;
export type GlitchTrigger = (typeof GLITCH_TRIGGERS)[number];
const triggersError = `on must be a list of ${GLITCH_TRIGGERS.join(', ')}.`;

export const GlitchConfigSchema = effectSchema('glitch', 0.6, {
  /** What starts a burst. */
  on: z
    .array(z.enum(GLITCH_TRIGGERS, { error: triggersError }), { error: triggersError })
    .default([...GLITCH_TRIGGERS]),
  seed: wholeNumberSetting('seed', 0, 4294967295).default(1),
  scope: ScopeSchema,
});
export type GlitchConfig = z.infer<typeof GlitchConfigSchema>;

export const VhsConfigSchema = effectSchema('vhs', 0.6, { scope: ScopeSchema });
export type VhsConfig = z.infer<typeof VhsConfigSchema>;

export const SignalConfigSchema = effectSchema('signal', 1, {
  /** Signal strength: 1 is a clean picture, 0 is snow. */
  signal: numberSetting('signal', 0, 1).default(0.7),
  scope: ScopeSchema,
});
export type SignalConfig = z.infer<typeof SignalConfigSchema>;

/** An `effects:` entry after its own schema filled in the defaults. */
export type EffectConfig = { name: string; amount: number } & Record<string, unknown>;

/** An `effects:` entry as written, where every key but `name` may be left to its default. */
export type EffectInput = { name: string } & Record<string, unknown>;

/**
 * An effect as the isomorphic entry knows it. `@setcast/core/react` adds the drawing to the same
 * registry, so the CLI validates a project without loading React.
 */
export interface EffectSpec {
  name: string;
  schema: z.ZodType;
  /**
   * The effect's reactions to the music and the mix, as routes on its documented targets. They
   * follow the theme's patch and precede the project's, so `modulation:` can re-route them.
   */
  routes: ModRoute[];
  /** Draws layers over the scene, which a transparent output omits. */
  layers?: boolean;
  /** Moves with `project.travel`, which commands that render then read first. */
  travel?: boolean;
}

export const effects = new Registry<EffectSpec>('effect');

const routes = (patch: ModRouteInput[]): ModRoute[] => ModPatchSchema.parse(patch);

effects.add({
  name: 'grain',
  schema: GrainConfigSchema,
  layers: true,
  routes: routes([
    { source: 'bass', target: 'fx-grain-flicker', smooth: 0.1 },
    { source: 'in:breakdown', target: 'fx-grain-wear', window: 8 },
  ]),
});
effects.add({
  name: 'grade',
  schema: GradeConfigSchema,
  routes: routes([
    { source: 'in:breakdown', target: 'fx-grade-fade', window: 4 },
    { source: 'since:drop', target: 'fx-grade-punch', window: 1.5, curve: 'pow2' },
  ]),
});
effects.add({
  name: 'crt',
  schema: CrtConfigSchema,
  layers: true,
  routes: routes([{ source: 'bass', target: 'fx-crt-glow', smooth: 0.2 }]),
});
effects.add({
  name: 'haze',
  schema: HazeConfigSchema,
  layers: true,
  travel: true,
  routes: routes([
    { source: 'rms', target: 'fx-haze-density', smooth: 2, range: [0.6, 1] },
    { source: 'since:drop', target: 'fx-haze-glow', window: 4, curve: 'pow2' },
  ]),
});
effects.add({
  name: 'glitch',
  schema: GlitchConfigSchema,
  routes: routes([{ source: 'onset', target: 'fx-glitch-trigger' }]),
});
effects.add({
  name: 'vhs',
  schema: VhsConfigSchema,
  layers: true,
  routes: routes([
    { source: 'since:rewind', target: 'fx-vhs-rewind', window: 1.6 },
    { source: 'in:breakdown', target: 'fx-vhs-drift', window: 6 },
    { source: 'since:drop', target: 'fx-vhs-clean', window: 2.5, curve: 'pow2' },
  ]),
});
effects.add({
  name: 'signal',
  schema: SignalConfigSchema,
  layers: true,
  routes: routes([
    { source: 'in:breakdown', target: 'fx-signal-fade', window: 8 },
    { source: 'since:drop', target: 'fx-signal-lock', window: 4 },
    { source: 'bass', target: 'fx-signal-hum', smooth: 0.2 },
  ]),
});

const EffectEntrySchema = z
  .object(
    {
      name: z.string({
        error: `Each effect needs a name, e.g. { name: grain }. Available: ${effects.names().join(', ')}.`,
      }),
    },
    { error: 'Each effect must be a mapping such as { name: grain, amount: 0.5 }.' },
  )
  .loose();

/**
 * The `effects:` key as written: one block, or a list applied in order (`[]` applies none). Each
 * entry is checked against its own effect's schema, so an error points at the entry.
 */
export function resolveEffectConfigs(written: unknown, catalog = effects): EffectConfig[] {
  if (!Array.isArray(written)) return [resolveEffectConfig(written, 'effects', catalog)];
  return written.map((entry, index) => resolveEffectConfig(entry, `effects[${index}]`, catalog));
}

export function resolveEffectConfig(
  written: unknown,
  path = 'effects',
  catalog = effects,
): EffectConfig {
  const entry = parseBlock(EffectEntrySchema, written, path);
  if (!catalog.has(entry.name)) {
    throw new ConfigError('setcast.yaml', [
      {
        path: `${path}.name`,
        message: `Unknown effect "${entry.name}". Available: ${catalog.names().join(', ')}.`,
      },
    ]);
  }
  return parseBlock(catalog.get(entry.name).schema, entry, path) as EffectConfig;
}

/** The default routes of each effect in `configs`, once per effect, in the order they apply. */
export function effectRoutes(configs: readonly EffectConfig[], catalog = effects): ModRoute[] {
  const names = new Set(configs.map((config) => config.name));
  return [...names].flatMap((name) => catalog.get(name).routes);
}

/**
 * Whether the project needs `project.travel`, read from the whole set before rendering: its CSS
 * reads `--travel-*`, or an effect of the project or one of its scenes moves with it.
 */
export const readsTravel = (project: ResolvedProject): boolean =>
  /var\(\s*--travel-/.test(project.css) ||
  [project, ...(project.scenes ?? []).map(({ scene }) => scene)].some((scene: SceneProject) =>
    scene.effects.some((config) => effects.get(config.name).travel === true),
  );

/** The modulation target that scales an effect's strength, `--mod-fx-<name>` in CSS. */
export const strengthTarget = (name: string) => `fx-${name}`;
