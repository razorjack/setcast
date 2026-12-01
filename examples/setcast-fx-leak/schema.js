import { EffectScopeSchema, effectSchema, numberSetting } from '@setcast/core';

export default {
  apiVersion: 1,
  effects: [
    {
      name: 'leak',
      schema: effectSchema('leak', 0.5, {
        warmth: numberSetting('warmth', 0, 1).default(0.6),
        scope: EffectScopeSchema,
      }),
      routes: [{ source: 'highs', target: 'fx-leak-swell', smooth: 0.4 }],
      layers: true,
      css: './leak.css',
    },
  ],
};
