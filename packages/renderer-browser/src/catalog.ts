import { assertPluginSet, projectPlugins } from '@setcast/core/node';
import { effectNames, SetcastError, type SceneProject, type Theme } from '@setcast/core';

export interface ThemeChoice {
  name: string;
  description?: string;
}

/** The themes the player offers, and how to resolve the project with one of them. */
export interface ThemeCatalog {
  choices: ThemeChoice[];
  /**
   * The project with the theme `name`, or with the theme it was loaded with when absent. `effects`
   * names the effects to apply instead of the project's selection.
   */
  load: (name?: string, effects?: readonly string[]) => Promise<SceneProject>;
  /** The host's built-in themes, which a recalled scene's theme, or its package theme's parent, may name. */
  builtIns?: Record<string, Theme>;
}

export interface ThemeListing extends ThemeChoice {
  /** The theme the project was loaded with. */
  project: boolean;
}

/**
 * Serialized projects by theme, each resolved on its first request. The project's own theme is
 * listed first, so a `.css` theme the catalog does not know stays selectable.
 */
export interface ProjectCatalog {
  listings: ThemeListing[];
  /**
   * The serialized project with `theme` and, unless null, the named effects in place of its
   * selection; throws a `SetcastError` for an unlisted theme.
   */
  load: (theme: string, effects?: readonly string[] | null) => Promise<Buffer>;
  /** The theme the project was loaded with. */
  theme: string;
  /** The effects a viewer can switch on: the built-ins, then the project's effect packages. */
  effects: string[];
  /** The host's built-in themes, for loading saved and sequence scenes. */
  builtIns: Record<string, Theme>;
}

export function projectCatalog(project: SceneProject, catalog?: ThemeCatalog): ProjectCatalog {
  const others = (catalog?.choices ?? []).filter((choice) => choice.name !== project.theme);
  const own = catalog?.choices.find((choice) => choice.name === project.theme);
  const listings: ThemeListing[] = [
    { name: project.theme, description: own?.description, project: true },
    ...others.map((choice) => ({ ...choice, project: false })),
  ];
  const projects = new Map([
    [selectionKey(project.theme, null), Promise.resolve(serialize(project))],
  ]);

  const load = (theme: string, effects: readonly string[] | null = null): Promise<Buffer> => {
    const key = selectionKey(theme, effects);
    const loaded = projects.get(key);
    if (loaded) return loaded;
    if (!listings.some((listing) => listing.name === theme)) {
      throw new SetcastError(
        `Unknown theme "${theme}"`,
        `Choose one of: ${listings.map((listing) => listing.name).join(', ')}.`,
      );
    }
    if (!catalog) {
      throw new SetcastError(
        'This server shows the project only as loaded.',
        'Open the project with setcast play to try other effects.',
      );
    }
    const name = theme === project.theme ? undefined : theme;
    const loading = catalog.load(name, effects ?? undefined).then((next) => {
      assertPluginSet(projectPlugins(project), projectPlugins(next));
      return serialize(next);
    });
    projects.set(key, loading);
    loading.catch(() => projects.delete(key));
    return loading;
  };

  return {
    listings,
    load,
    theme: project.theme,
    effects: effectNames(project),
    builtIns: catalog?.builtIns ?? {},
  };
}

const serialize = (project: SceneProject) => Buffer.from(JSON.stringify(project));

const selectionKey = (theme: string, effects: readonly string[] | null) =>
  JSON.stringify([theme, effects]);
