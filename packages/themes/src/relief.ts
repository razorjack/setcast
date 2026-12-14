import { withCredits } from './credits.ts';
import { packaged } from './packaged.ts';

export const relief = withCredits({
  name: 'relief',
  description:
    'A graphite ridgeline plot on gridded paper, with an orange playhead and a separate column for credits.',
  cssFile: packaged('relief/theme.css'),
  modulation: [],
  visualizer: { name: 'ridgeline', relief: 0.8 },
});
