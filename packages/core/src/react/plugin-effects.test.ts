import { expect, test } from 'vite-plus/test';
import { memo } from 'react';
import { z } from 'zod';
import { definePluginEffect, effects, resolveEffect } from './effects.tsx';
import { effectSchema } from '../effects.ts';

const plugin = (name: string, layers?: boolean) => ({
  apiVersion: 1 as const,
  effect: { name, schema: effectSchema(name, 1, {}), layers },
});
const Layer = () => null;

test('a package drawing needs a member, and layers need layers: true', () => {
  expect(() => definePluginEffect('setcast-fx-empty', plugin('empty'), {})).toThrow(
    'Effect package "setcast-fx-empty": the default export of /setcast/browser has none of filter, Under and Over.',
  );
  expect(() => definePluginEffect('setcast-fx-flat', plugin('flat'), { Over: Layer })).toThrow(
    'the drawing has Over layers, but effect.layers is not true in /setcast',
  );
  expect(() =>
    definePluginEffect('setcast-fx-word', plugin('word'), { filter: 'yes' } as never),
  ).toThrow('the default export of /setcast/browser has a filter that is string, not a function');
  expect(() =>
    definePluginEffect(
      'setcast-fx-call',
      plugin('call'),
      Object.assign(() => null, { filter: () => null }) as never,
    ),
  ).toThrow('the default export of /setcast/browser is function, not an object');
  definePluginEffect('setcast-fx-memo', plugin('memo', true), { Over: memo(Layer) });
  definePluginEffect('setcast-fx-veil', plugin('veil', true), { Under: Layer });
  definePluginEffect('setcast-fx-tint', plugin('tint'), { filter: () => null });
  expect(effects.get('veil')).toMatchObject({ layers: true, Under: Layer });
  expect(effects.get('tint')).toMatchObject({ layers: false, routes: [] });
});

test('the browser draws a loaded config without parsing its rebased media again', () => {
  const schema = effectSchema('flare', 1, { image: z.string().startsWith('assets/').optional() });
  definePluginEffect(
    'setcast-fx-flare',
    { apiVersion: 1, effect: { name: 'flare', schema } },
    {
      filter: () => null,
    },
  );
  const config = { name: 'flare', amount: 1, image: 'saved-scene-a/assets/flare.png' };
  expect(resolveEffect(config).config).toBe(config);
});
