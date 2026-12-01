import { z } from 'zod';
import { describeValue, wholeNumberSetting } from '@setcast/core';

/** The grammar of a key under `extensions:`: a namespace and a name, each without a colon. */
const EXTENSIONS_KEY = /^[^:]+:[^:]+$/;
const KEYS = ['catalog', 'countdown'];

const catalogError = (issue) =>
  `catalog must be an extensions key with exactly one colon, such as lower-third:catalog, not ${describeValue(issue.input)}. Write the key that holds the catalog number under your plays' extensions:.`;

const unknownKeysError = (issue) => {
  if (issue.code !== 'unrecognized_keys') return undefined;
  const keys = issue.keys.map((key) => `"${key}"`).join(', ');
  return `Unknown keys ${keys}. lower-third takes: ${KEYS.join(', ')}; remove or rename them.`;
};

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
            .regex(EXTENSIONS_KEY, { error: catalogError })
            .default('lower-third:catalog'),
          countdown: wholeNumberSetting('countdown', 0, 300).default(30),
        },
        { error: unknownKeysError },
      ),
    },
  ],
};
