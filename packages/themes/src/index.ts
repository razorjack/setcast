import type { Theme } from '@setcast/core';
import { afterhours } from './afterhours.ts';
import { anamorphic } from './anamorphic.ts';
import { bunker } from './bunker.ts';
import { darkroom } from './darkroom.ts';
import { escapement } from './escapement.ts';
import { interference } from './interference.ts';
import { longExposure } from './long-exposure.ts';
import { masthead } from './masthead.ts';
import { mycelium } from './mycelium.ts';
import { passePartout } from './passe-partout.ts';
import { pirate } from './pirate.ts';
import { quicksilver } from './quicksilver.ts';
import { relief } from './relief.ts';
import { spill } from './spill.ts';
import { sterileTech } from './sterile-tech.ts';

export {
  afterhours,
  anamorphic,
  bunker,
  darkroom,
  escapement,
  interference,
  longExposure,
  masthead,
  mycelium,
  passePartout,
  pirate,
  quicksilver,
  relief,
  spill,
  sterileTech,
};

/** Built-in themes by name, in the order `setcast init` offers them. */
export const themes: Record<string, Theme> = Object.fromEntries(
  [
    sterileTech,
    escapement,
    longExposure,
    quicksilver,
    bunker,
    interference,
    pirate,
    afterhours,
    passePartout,
    masthead,
    anamorphic,
    relief,
    mycelium,
    spill,
    darkroom,
  ].map((theme) => [theme.name, theme]),
);
