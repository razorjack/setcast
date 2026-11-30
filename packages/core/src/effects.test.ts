import { expect, test } from 'vite-plus/test';
import { effectRoutes, readsTravel, resolveEffectConfigs, selectEffects } from './effects.ts';
import type { ResolvedProject } from './project.ts';

const project = (over: Partial<ResolvedProject>) =>
  ({ css: '', effects: [], ...over }) as ResolvedProject;

test('effect routes apply once per effect, in the order the effects first appear', () => {
  const [haze, grain] = resolveEffectConfigs([{ name: 'haze' }, { name: 'grain' }]);
  const configs = [haze!, grain!, haze!];
  expect(effectRoutes(configs).map((route) => route.target)).toEqual([
    'fx-haze-density',
    'fx-haze-glow',
    'fx-grain-flicker',
    'fx-grain-wear',
  ]);
});

test('haze in the project or a recorded scene needs the whole-set travel', () => {
  const haze = resolveEffectConfigs({ name: 'haze' });
  expect(readsTravel(project({}))).toBe(false);
  expect(readsTravel(project({ css: 'a { left: var(--travel-bass) }' }))).toBe(true);
  expect(readsTravel(project({ effects: haze }))).toBe(true);
  const scene = { at: 10, scene: project({ effects: haze }) };
  expect(readsTravel(project({ scenes: [scene] as unknown as ResolvedProject['scenes'] }))).toBe(
    true,
  );
});

test('selected effects keep configured parameters and order; added ones follow in registry order', () => {
  const configured = resolveEffectConfigs([
    { name: 'vhs', amount: 0.3 },
    { name: 'grain', size: 2 },
  ]);
  const selected = selectEffects(configured, ['signal', 'grain', 'crt', 'vhs']);
  expect(selected.map((config) => config.name)).toEqual(['vhs', 'grain', 'crt', 'signal']);
  expect(selected[0]!.amount).toBe(0.3);
  expect(selected[1]!.size).toBe(2);
  expect(selected[2]).toEqual(resolveEffectConfigs({ name: 'crt' })[0]);
  expect(selectEffects(configured, [])).toEqual([]);
});

test('selecting an unknown effect names it and lists the available ones', () => {
  expect(() => selectEffects([], ['grain', 'blur'])).toThrow(
    expect.objectContaining({
      message: 'Unknown effect "blur"',
      hint: 'Available effects: grain, grade, crt, haze, glitch, vhs, signal.',
    }),
  );
});
