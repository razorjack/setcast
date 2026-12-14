import { withCredits } from './credits.ts';
import { packaged } from './packaged.ts';

export const bunker = withCredits({
  name: 'bunker',
  description:
    'A stencil poster with a diagonal hazard stripe, monochrome photography and three amber meters.',
  cssFile: packaged('bunker/theme.css'),
  modulation: [],
  visualizer: { name: 'meters', bands: ['bass', 'mids', 'highs'], segments: 0 },
});
