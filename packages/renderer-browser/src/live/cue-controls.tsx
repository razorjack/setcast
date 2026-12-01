import { useState } from 'react';
import { CUE_KINDS, readCueKind } from '@setcast/core';
import type { LiveCues } from './cues.ts';

/**
 * The operator's cues: a button for each built-in kind and a field for a namespaced kind. A cue
 * changes the stage at once, during a scene transition too, and the journal records it when one
 * is recording.
 */
export function CueControls({ cues, running }: { cues: LiveCues; running: boolean }) {
  const [custom, setCustom] = useState('');
  const written = custom.trim();
  const read = written ? readCueKind(written) : null;
  const problem = read && 'problem' in read ? read.problem : null;
  return (
    <div className="sc-performance-cues" role="group" aria-label="Cues">
      {CUE_KINDS.map((kind) => (
        <button
          className="sc-button"
          key={kind}
          disabled={!running}
          onClick={() => cues.fire(kind)}
        >
          {kind.replace('_', ' ')}
        </button>
      ))}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (read && 'kind' in read) cues.fire(read.kind);
        }}
      >
        <input
          aria-label="Cue kind"
          placeholder="vj:strobe"
          value={custom}
          onChange={(event) => setCustom(event.target.value)}
        />
        <button className="sc-button" type="submit" disabled={!running || !read || !!problem}>
          Fire cue
        </button>
      </form>
      {problem && <p>{problem}</p>}
    </div>
  );
}
