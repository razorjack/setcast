import { withCredits } from './credits.ts';
import { packaged } from './packaged.ts';

export const longExposure = withCredits({
  name: 'long-exposure',
  description:
    'A diagonal ribbon of amber oscilloscope trails over night photography, with lime lowercase credits.',
  cssFile: packaged('long-exposure/theme.css'),
  modulation: [
    { source: 'highs', target: 'trail-glow', range: [0.7, 1.5], curve: 'sqrt', smooth: 0.1 },
  ],
  visualizer: [
    { name: 'bloom', bands: ['bass', 'highs'], gain: 1.3 },
    { name: 'oscilloscope', gain: 0.55, trail: 12 },
  ],
});
