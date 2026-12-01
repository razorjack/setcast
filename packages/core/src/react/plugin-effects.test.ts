import { expect, test } from 'vite-plus/test';
import { definePluginEffect, effects } from './effects.tsx';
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
  ).toThrow('filter in the default export of /setcast/browser is string, not a function');
  definePluginEffect('setcast-fx-veil', plugin('veil', true), { Under: Layer });
  definePluginEffect('setcast-fx-tint', plugin('tint'), { filter: () => null });
  expect(effects.get('veil')).toMatchObject({ layers: true, Under: Layer });
  expect(effects.get('tint')).toMatchObject({ layers: false, routes: [] });
});
