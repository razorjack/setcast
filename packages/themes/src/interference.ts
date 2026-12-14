import { withCredits } from './credits.ts';
import { packaged } from './packaged.ts';

export const interference = withCredits({
  name: 'interference',
  description:
    'Cyan image tears and a split white trace between black bands, with offset magenta and cyan type.',
  cssFile: packaged('interference/theme.css'),
  modulation: [{ source: 'bass', target: 'split', range: [0, 1], curve: 'pow2', smooth: 0.03 }],
  visualizer: { name: 'oscilloscope', gain: 0.9, trail: 3 },
});
