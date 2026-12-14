import { withCredits } from './credits.ts';
import { packaged } from './packaged.ts';

export const spill = withCredits({
  name: 'spill',
  description:
    'Light streams from the brightest parts of your photograph as bass and percussion hit.',
  cssFile: packaged('spill/theme.css'),
  requiresImage: true,
  modulation: [
    { source: 'bass', target: 'light', range: [0.83, 1.04], curve: 'linear', smooth: 0 },
  ],
  visualizer: { name: 'spill' },
});
