import { useEffect, useRef, useState } from 'react';
import type { ResolvedProject, SceneProject } from '@setcast/core';
import type { ThemeListing } from '../catalog.ts';
import { effectNames, errorMessage } from '@setcast/core';
import {
  effectsParam,
  effectsQuery,
  knownEffects,
  toggledEffects,
  withEffectsParam,
} from '../effect-selection.ts';
import type { Report } from './report.ts';

export async function fetchProject<Project extends SceneProject = ResolvedProject>(
  theme: string | null,
  effects: readonly string[] | null = null,
): Promise<Project> {
  const params = [theme ? `theme=${encodeURIComponent(theme)}` : '', effectsQuery(effects)];
  const query = params.filter(Boolean).join('&');
  const response = await fetch(query ? `/project.json?${query}` : '/project.json');
  if (response.ok) return (await response.json()) as Project;
  const failure = (await response.json().catch(() => null)) as {
    message?: string;
    hint?: string;
  } | null;
  if (!failure?.message)
    throw new Error('Cannot load the project. Restart Setcast and reload this page.');
  throw new Error([failure.message, failure.hint].filter(Boolean).join('. '));
}

/**
 * The project with the selected theme and effects. The URL keeps both, so a reload shows them
 * again; `effects` is null until the viewer toggles one, so the project's own selection, or the
 * theme's default, applies.
 */
export function useThemes<Project extends SceneProject>(
  initial: Project,
  report: Report,
  initialEffects: string[] | null = null,
) {
  const listings = useThemeListings(report);
  const { state, request, adopt } = useSelection(initial, initialEffects, report, listings);
  const { project, loading, pending } = state;

  const select = (theme: string) => {
    if (theme === project.theme && !loading) return;
    const effects = pending ? pending.names : state.effects;
    request(theme, effects, { loading: theme }, `Cannot switch to ${theme}`);
  };

  /** Selects the theme `offset` places away in the list and returns its name. */
  const step = (offset: number): string | null => {
    const names = listings.map((listing) => listing.name);
    if (names.length === 0) return null;
    const current = names.indexOf(loading ?? project.theme);
    const theme = names.at((current + offset) % names.length)!;
    select(theme);
    return theme;
  };

  /** Applies `names`, or the project's own selection when null. */
  const selectEffects = (names: string[] | null) =>
    request(loading ?? project.theme, names, { pending: { names } }, 'Cannot change the effects');

  return {
    project,
    listings,
    loading,
    select,
    step,
    adopt,
    effects: effectToggles(project, state, selectEffects),
  };
}

interface SelectionState<Project> {
  project: Project;
  /** The viewer's effect selection, or null while the project's own applies. */
  effects: string[] | null;
  /** The theme being loaded. */
  loading: string | null;
  /** The effect selection being loaded. */
  pending: { names: string[] | null } | null;
}

/** Loads one selection at a time; a later request replaces one still loading. */
function useSelection<Project extends SceneProject>(
  initial: Project,
  initialEffects: string[] | null,
  report: Report,
  listings: ThemeListing[],
) {
  const [state, setState] = useState<SelectionState<Project>>({
    project: initial,
    effects: initialEffects,
    loading: null,
    pending: null,
  });
  const latest = useRef(0);

  const request = (
    theme: string,
    effects: string[] | null,
    change: Partial<Pick<SelectionState<Project>, 'loading' | 'pending'>>,
    failure: string,
  ) => {
    const id = ++latest.current;
    setState((current) => ({ ...current, ...change }));
    fetchProject<Project>(theme, effects).then(
      (project) => {
        if (id !== latest.current) return;
        setState({ project, effects, loading: null, pending: null });
        rememberSelection(project.theme, effects, listings);
      },
      (error: unknown) => {
        if (id !== latest.current) return;
        setState((current) => ({ ...current, loading: null, pending: null }));
        report(`${failure}: ${errorMessage(error)}`);
      },
    );
  };

  const adopt = (project: Project) => {
    latest.current++;
    setState((current) => ({ ...current, project, loading: null, pending: null }));
  };
  return { state, request, adopt };
}

function useThemeListings(report: Report) {
  const [listings, setListings] = useState<ThemeListing[]>([]);
  useEffect(() => {
    void fetch('/themes.json')
      .then((response) => response.json() as Promise<ThemeListing[]>)
      .then(setListings, () => report('Cannot list the themes. Restart Setcast to switch.'));
  }, [report]);
  return listings;
}

/**
 * The effects menu's state. A pending selection shows before the project with it arrives. Toggles
 * wait for any request in flight: until a theme or the project's own selection has loaded, the
 * effects it applies are unknown.
 */
function effectToggles(
  project: SceneProject,
  { effects, loading, pending }: SelectionState<SceneProject>,
  apply: (names: string[] | null) => void,
) {
  const active = pending?.names ?? project.effects.map((config) => config.name);
  const available = effectNames(project);
  const busy = loading !== null || pending !== null;
  const toggle = (name: string) => {
    if (!busy) apply(toggledEffects(active, name, available));
  };
  const reset = () => {
    if (!busy) apply(null);
  };
  return { available, active, selection: effects, busy, toggle, reset };
}

export type ThemeSelection<Project extends SceneProject> = ReturnType<typeof useThemes<Project>>;

export const requestedTheme = () => new URLSearchParams(location.search).get('theme');

/**
 * The effects in the URL. Names outside `available` (the project's `effectNames`) leave the URL and
 * come back as a problem to report.
 */
export function requestedEffects(available: readonly string[]) {
  const requested = effectsParam(new URLSearchParams(location.search));
  if (requested === null) return { effects: null, problem: null };
  const { known, problem } = knownEffects(requested, available);
  if (problem) history.replaceState(null, '', withEffectsParam(new URL(location.href), known));
  return { effects: known, problem };
}

function rememberSelection(theme: string, effects: string[] | null, listings: ThemeListing[]) {
  const url = new URL(location.href);
  const own = listings.find((listing) => listing.project)?.name;
  if (theme === own) url.searchParams.delete('theme');
  else url.searchParams.set('theme', theme);
  history.replaceState(null, '', withEffectsParam(url, effects));
}
