import { z } from 'zod';
import { wholeNumberSetting } from '@setcast/core';

const NAMESPACED_KEY = /^[^:\s]+:[^:\s]+$/;

const catalogError = (issue) =>
  `catalog must be a namespaced extensions key such as lower-third:catalog, not ${JSON.stringify(issue.input) ?? 'nothing'}. Write the key your plays use under extensions:.`;

export default {
  apiVersion: 1,
  visualizers: [
    {
      name: 'lower-third',
      audio: false,
      css: './lower-third.css',
      schema: z.strictObject(
        {
          name: z.literal('lower-third'),
          catalog: z
            .string({ error: catalogError })
            .regex(NAMESPACED_KEY, { error: catalogError })
            .default('lower-third:catalog'),
          countdown: wholeNumberSetting('countdown', 0, 300).default(30),
        },
        {
          error: (issue) =>
            issue.code === 'unrecognized_keys'
              ? `Unknown key "${issue.keys[0]}". lower-third takes: catalog, countdown.`
              : undefined,
        },
      ),
    },
  ],
};
