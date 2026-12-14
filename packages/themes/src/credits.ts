import { extendTheme, type Theme } from '@setcast/core';
import { packaged } from './packaged.ts';

const credits: Theme = {
  name: 'credits',
  cssFile: packaged('credits/theme.css'),
  modulation: [],
};

/** Share the credit layout without adding an entry to the theme picker. */
export function withCredits(theme: Theme): Theme {
  return extendTheme(credits, theme);
}
