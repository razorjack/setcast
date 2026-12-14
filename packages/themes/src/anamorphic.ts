import { withCredits } from './credits.ts';
import { packaged } from './packaged.ts';

export const anamorphic = withCredits({
  name: 'anamorphic',
  description:
    'Cinematic titles centered over a widescreen photograph, with a moving tracklist in the lower matte.',
  cssFile: packaged('anamorphic/theme.css'),
  modulation: [],
  visualizer: [
    { name: 'bloom', bands: ['bass', 'highs'], gain: 1.1 },
    { name: 'spectrum', style: 'line', bars: 24, gain: 0.8, floor: 0 },
  ],
  tracklist: { before: 2, after: 2 },
});
