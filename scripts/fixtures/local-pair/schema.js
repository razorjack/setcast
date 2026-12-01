import { z } from 'zod';
import { effectSchema } from '@setcast/core';

export default {
  apiVersion: 1,
  visualizers: [
    {
      name: 'pair-marker',
      audio: false,
      css: './pair.css',
      schema: z.strictObject({ name: z.literal('pair-marker') }),
    },
  ],
  effects: [
    {
      name: 'pair-wash',
      layers: true,
      css: './pair.css',
      schema: effectSchema('pair-wash', 1, {}),
    },
  ],
};
