import { withCredits } from './credits.ts';
import { packaged } from './packaged.ts';

export const mycelium = withCredits({
  name: 'mycelium',
  description: 'Bass and treble attacks travel through the contours of a still photograph.',
  cssFile: packaged('mycelium/theme.css'),
  requiresImage: true,
  modulation: [],
  visualizer: { name: 'mycelium' },
});
