import { z } from 'zod';
import { EffectScopeSchema, effectSchema } from '@setcast/core';

export default {
  apiVersion: 1,
  effects: [
    {
      name: 'fixture-wash',
      layers: true,
      schema: effectSchema('fixture-wash', 1, {
        scope: EffectScopeSchema,
        image: z.string().optional(),
      }),
      routes: [{ source: 'rms', target: 'fx-fixture-wash-level', range: [1, 1] }],
      assets: ['image'],
    },
  ],
};
