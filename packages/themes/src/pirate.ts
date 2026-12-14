import { withCredits } from './credits.ts';
import { packaged } from './packaged.ts';

export const pirate = withCredits({
  name: 'pirate',
  description:
    'A hot-pink photocopy with tilted strips of type, yellow tape and a torn black spectrum.',
  cssFile: packaged('pirate/theme.css'),
  modulation: [],
  visualizer: { name: 'spectrum', style: 'line', bars: 64 },
});
