import type { ModRouteInput } from './modulation.ts';
import type { TracklistCountsInput } from './mix/tracklist.ts';
import type { EffectInput } from './effects.ts';
import type { VisualizerInput } from './visualizers.ts';

/** A theme is CSS plus a default modulation patch. Built-in and package themes implement this. */
export interface Theme {
  name: string;
  /** One line on how the theme looks, shown next to its name in `setcast init`. */
  description?: string;
  /** Absolute path to the theme stylesheet. Relative `url()`s inside it are inlined at load. */
  cssFile: string;
  /** The theme needs a still image as its backdrop throughout the set. */
  requiresImage?: boolean;
  modulation: ModRouteInput[];
  /**
   * What the theme draws when `setcast.yaml` has no `visualizer:` key, written the same way: one
   * block or a list. Without it the project gets a spectrum.
   */
  visualizer?: VisualizerInput | VisualizerInput[];
  /**
   * The effects the theme applies when `setcast.yaml` has no `effects:` key, written the same
   * way: one block or a list. Without it the project applies none.
   */
  effects?: EffectInput | EffectInput[];
  /**
   * Shows the tracklist when `setcast.yaml` has no `tracklist:` key, with these counts. Without
   * it the tracklist is off unless the project turns it on; `false` says so explicitly, which lets
   * a derived theme turn off its parent's default.
   */
  tracklist?: TracklistCountsInput | false;
  /** The plugin package that provides the theme, named in its errors; built-ins have none. */
  package?: string;
  /**
   * The theme this one extends. CSS composition starts from the parent's resolved CSS with its
   * class retargeted to this theme's; `extendTheme` has already merged every other key.
   */
  parent?: Theme;
}

/**
 * `child` extending `parent`: the parent's routes, then the child's; the child's `visualizer`,
 * `effects` and `tracklist` when it defines them (an empty list too), otherwise the parent's. Only
 * CSS composition follows `parent` further.
 */
export function extendTheme(parent: Theme, child: Theme): Theme {
  return {
    ...child,
    requiresImage: child.requiresImage ?? parent.requiresImage,
    modulation: [...parent.modulation, ...child.modulation],
    visualizer: child.visualizer ?? parent.visualizer,
    effects: child.effects ?? parent.effects,
    tracklist: child.tracklist ?? parent.tracklist,
    parent,
  };
}
