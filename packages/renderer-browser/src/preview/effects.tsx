import { useState } from 'react';
import { effects as registry } from '@setcast/core';
import {
  effectsParam,
  knownEffects,
  toggledEffects,
  withEffectsParam,
} from '../effect-selection.ts';

/**
 * The effects toggled in the preview, kept in the URL's `effects` parameter. Null until the viewer
 * toggles one, so the project's own selection applies and follows its edits.
 */
export function usePreviewEffects() {
  const [requested] = useState(requestedEffects);
  const [selection, setSelection] = useState(requested.effects);
  const [problem, setProblem] = useState(requested.problem);
  const select = (names: string[] | null) => {
    setSelection(names);
    setProblem(null);
    history.replaceState(null, '', withEffectsParam(new URL(location.href), names));
  };
  return { selection, problem, select };
}

export type PreviewEffectSelection = ReturnType<typeof usePreviewEffects>;

function requestedEffects() {
  const requested = effectsParam(new URLSearchParams(location.search));
  if (requested === null) return { effects: null, problem: null };
  const { known, problem } = knownEffects(requested);
  if (problem) history.replaceState(null, '', withEffectsParam(new URL(location.href), known));
  return { effects: known, problem };
}

export const sameEffects = (a: readonly string[] | null, b: readonly string[] | null) =>
  a?.join(',') === b?.join(',');

/** How exports describe the effects they render. */
export const effectsLabel = (selection: readonly string[] | null) => {
  if (selection === null) return "the project's own effects";
  return selection.length === 0 ? 'no effects' : selection.join(', ');
};

export function PreviewEffects({
  effects,
  configured,
}: {
  effects: PreviewEffectSelection;
  /** The effects the project applies on its own. */
  configured: string[];
}) {
  const active = effects.selection ?? configured;
  return (
    <section className="sp-effects">
      <h2>Effects</h2>
      <div role="group" aria-label="Effects">
        {registry.names().map((name) => (
          <label key={name}>
            <input
              type="checkbox"
              checked={active.includes(name)}
              onChange={() => effects.select(toggledEffects(active, name))}
            />
            {name}
          </label>
        ))}
      </div>
      {effects.selection === null ? (
        <p>The project's own effects. setcast.yaml stays unchanged.</p>
      ) : (
        <button onClick={() => effects.select(null)}>Use the project's effects</button>
      )}
    </section>
  );
}
