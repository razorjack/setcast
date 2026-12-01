import { z } from 'zod';

export default {
  apiVersion: 1,
  visualizers: [
    {
      name: 'foundry-embers',
      audio: false,
      css: './embers.css',
      schema: z.strictObject({ name: z.literal('foundry-embers') }),
    },
  ],
  themes: [
    {
      name: 'foundry',
      description:
        'sterile-tech cast in iron and lit by sodium lamps; a hot rule glows with the bass',
      css: './theme.css',
      extends: 'sterile-tech',
      modulation: [{ source: 'bass', target: 'heat', range: [0.25, 1], smooth: 0.12 }],
      visualizer: [
        { name: 'foundry-embers' },
        { name: 'spectrum', bars: 48, gap: 0.7, gain: 0.85, floor: 0.04 },
      ],
    },
  ],
};
