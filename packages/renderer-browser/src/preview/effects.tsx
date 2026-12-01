import { useEffect, useState } from 'react';
import {
  effectsParam,
  knownEffects,
  toggledEffects,
  withEffectsParam,
} from '../effect-selection.ts';

/**
 * The effects toggled in the preview, kept in the URL's `effects` parameter. Null until the viewer
 * toggles one, so the project's own selection applies and follows its edits. A preview whose
 * server cannot resolve selections (`available` false) shows the project's own. The URL's names
 * are checked against `names`, the project's effects, once the project has loaded.
 */
export function usePreviewEffects(available: boolean | undefined, names: readonly string[] | null) {
  const [requested] = useState(() => effectsParam(new URLSearchParams(location.search)));
  const [chosen, setChosen] = useState<{ names: string[] | null } | null>(null);
  const fromUrl = requested && names ? knownEffects(requested, names) : null;
  const problem = chosen ? null : (fromUrl?.problem ?? null);
  useEffect(() => {
    if (problem && fromUrl)
      history.replaceState(null, '', withEffectsParam(new URL(location.href), fromUrl.known));
  }, [problem, fromUrl]);
  const select = (next: string[] | null) => {
    setChosen({ names: next });
    history.replaceState(null, '', withEffectsParam(new URL(location.href), next));
  };
  const selection = chosen ? chosen.names : (fromUrl?.known ?? requested);
  if (available === false && selection !== null) {
    const unavailable =
      "This preview shows only the project's own effects. Open the project with setcast preview to switch them.";
    return { available: false, selection: null, problem: unavailable, select };
  }
  return { available: available !== false, selection, problem, select };
}

export type PreviewEffectSelection = ReturnType<typeof usePreviewEffects>;

export const sameEffects = (a: readonly string[] | null, b: readonly string[] | null) =>
  a?.join(',') === b?.join(',');

/** How exports describe the effects they render. */
export const effectsLabel = (selection: readonly string[] | null) => {
  if (selection === null) return "the project's own effects";
  return selection.length === 0 ? 'no effects' : selection.join(', ');
};

export function PreviewEffects({
  effects,
  available,
  configured,
}: {
  effects: PreviewEffectSelection;
  /** The effects the project can apply, in menu order. */
  available: string[];
  /** The effects the project applies on its own. */
  configured: string[];
}) {
  if (!effects.available) return null;
  const active = effects.selection ?? configured;
  return (
    <section className="sp-effects">
      <h2>Effects</h2>
      <div role="group" aria-label="Effects">
        {available.map((name) => (
          <label key={name}>
            <input
              type="checkbox"
              checked={active.includes(name)}
              onChange={() => effects.select(toggledEffects(active, name, available))}
            />
            {name}
          </label>
        ))}
      </div>
      {effects.selection === null ? (
        <p>The project's own effects. The configuration file stays unchanged.</p>
      ) : (
        <button onClick={() => effects.select(null)}>Use the project's effects</button>
      )}
    </section>
  );
}
