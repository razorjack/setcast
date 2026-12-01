import { expect, test } from 'vite-plus/test';
import { createElement, forwardRef, lazy, memo } from 'react';
import { z } from 'zod';
import { effects, resolveEffect } from './effects.tsx';
import { definePluginEffect, definePluginVisualizer, definePlugins } from './plugins.ts';
import { visualizers } from './visualizers.ts';
import { effectSchema } from '../effects.ts';

const effect = (name: string, layers?: boolean) => ({
  name,
  schema: effectSchema(name, 1, {}),
  layers,
});
const visualizer = (name: string) => ({
  name,
  schema: z.strictObject({ name: z.literal(name) }),
});
const Layer = () => null;

test('a package effect drawing needs a member, and layers need layers: true', () => {
  expect(() => definePluginEffect('setcast-fx-empty', effect('empty'), {})).toThrow(
    'Plugin package "setcast-fx-empty": effects.empty in /setcast/browser has none of filter, Under and Over.',
  );
  expect(() => definePluginEffect('setcast-fx-flat', effect('flat'), { Over: Layer })).toThrow(
    "effects.flat in /setcast/browser has Over layers, but the effect's layers is not true in /setcast",
  );
  expect(() => definePluginEffect('setcast-fx-word', effect('word'), { filter: 'yes' })).toThrow(
    'effects.word in /setcast/browser has a filter that is string, not a function',
  );
  expect(() =>
    definePluginEffect(
      'setcast-fx-call',
      effect('call'),
      Object.assign(() => null, { filter: () => null }),
    ),
  ).toThrow('effects.call in /setcast/browser is function, not an object');
  definePluginEffect('setcast-fx-memo', effect('memo', true), { Over: memo(Layer) });
  definePluginEffect('setcast-fx-veil', effect('veil', true), { Under: Layer }, '@layer x {}');
  definePluginEffect('setcast-fx-tint', effect('tint'), { filter: () => null });
  expect(effects.get('veil')).toMatchObject({ layers: true, Under: Layer, css: '@layer x {}' });
  expect(effects.get('tint')).toMatchObject({ layers: false, routes: [] });
});

test('a package visualizer drawing must be a React component', () => {
  expect(() => definePluginVisualizer('setcast-viz-text', visualizer('text'), 'Pulse')).toThrow(
    'Plugin package "setcast-viz-text": visualizers.text in /setcast/browser is string, not a React component.',
  );
  expect(() => definePluginVisualizer('setcast-viz-none', visualizer('none'), undefined)).toThrow(
    'visualizers.none in /setcast/browser is undefined, not a React component',
  );
  expect(() =>
    definePluginVisualizer('setcast-viz-element', visualizer('element'), createElement(Layer)),
  ).toThrow('visualizers.element in /setcast/browser is object, not a React component');
  definePluginVisualizer('setcast-viz-memo', visualizer('memo-pulse'), memo(Layer));
  definePluginVisualizer('setcast-viz-ref', visualizer('ref-pulse'), forwardRef(Layer));
  definePluginVisualizer(
    'setcast-viz-lazy',
    visualizer('lazy-pulse'),
    lazy(async () => ({ default: Layer })),
  );
  definePluginVisualizer('setcast-viz-pulse', visualizer('styled-pulse'), Layer, '@layer y {}');
  expect(visualizers.get('styled-pulse')).toMatchObject({ component: Layer, css: '@layer y {}' });
});

test('the drawing map must draw exactly the plugins the definition defines', () => {
  const definition = {
    apiVersion: 1 as const,
    visualizers: [visualizer('pair-pulse')],
    effects: [effect('pair-tint')],
  };
  const both = {
    visualizers: { 'pair-pulse': Layer },
    effects: { 'pair-tint': { filter: () => null } },
  };
  const none = { visualizers: {}, effects: {} };
  expect(() => definePlugins('pair', definition, [], none)).toThrow(
    'Plugin package "pair": the default export of /setcast/browser is an array, not an object.',
  );
  expect(() => definePlugins('pair', definition, { ...both, themes: {} }, none)).toThrow(
    'has an unknown key "themes"',
  );
  expect(() => definePlugins('pair', definition, { ...both, '': {} }, none)).toThrow(
    'has an unknown key ""',
  );
  expect(() => definePlugins('pair', definition, { effects: both.effects }, none)).toThrow(
    'Plugin package "pair" defines visualizer "pair-pulse" in /setcast, but /setcast/browser has no visualizers.pair-pulse drawing.',
  );
  expect(() =>
    definePlugins('pair', definition, { ...both, effects: { ...both.effects, glow: {} } }, none),
  ).toThrow(
    'Plugin package "pair" draws effect "glow" in /setcast/browser, but /setcast defines no effect of that name.',
  );
  expect(() =>
    definePlugins('pair', definition, { ...both, effects: { ...both.effects, '': {} } }, none),
  ).toThrow('Plugin package "pair" draws effect "" in /setcast/browser');
  expect(() =>
    definePlugins('pair', definition, { ...both, visualizers: { 'pair-pulse': 'Pulse' } }, none),
  ).toThrow('visualizers.pair-pulse in /setcast/browser is string, not a React component');
  definePlugins('pair', definition, both, {
    visualizers: {},
    effects: { 'pair-tint': '@layer fallback {}' },
  });
  expect(effects.get('pair-tint')).toMatchObject({ css: '@layer fallback {}' });
  expect(visualizers.has('pair-pulse')).toBe(false);
});

test('the browser draws a loaded config without parsing its rebased media again', () => {
  const schema = effectSchema('flare', 1, { image: z.string().startsWith('assets/').optional() });
  definePluginEffect('setcast-fx-flare', { name: 'flare', schema }, { filter: () => null });
  const config = { name: 'flare', amount: 1, image: 'saved-scene-a/assets/flare.png' };
  expect(resolveEffect(config).config).toBe(config);
});
