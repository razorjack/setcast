import { withCredits } from './credits.ts';
import { packaged } from './packaged.ts';

export const passePartout = withCredits({
  name: 'passe-partout',
  description:
    'A framed print above an italic gallery caption and a typeset tracklist on ivory paper.',
  cssFile: packaged('passe-partout/theme.css'),
  modulation: [],
  visualizer: { name: 'spectrum', bars: 40, gap: 0.42, gain: 0.85, floor: 0 },
  tracklist: { before: 2, after: 2 },
});
