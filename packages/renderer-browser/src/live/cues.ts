import { useEffect, useState } from 'react';
import {
  cueProblem,
  retainCues,
  withCue,
  type CueData,
  type CueKind,
  type CueRefusal,
  type LiveCue,
} from '@setcast/core';
import type { LiveInput } from './input.ts';
import type { JournalOutcome, JournalRecorder } from './journal.tsx';
import type { Report } from '../player/report.ts';

/**
 * What became of a cue. An accepted cue changes the stage at once; `sample` is its capture sample,
 * and `journal` settles when the journal has written it, or is null when no journal records.
 */
export type CueResult =
  | { accepted: false; reason: 'invalid' | 'not-running' | CueRefusal; message: string }
  | { accepted: true; sample: number; journal: Promise<JournalOutcome> | null };

const PRUNE_MILLISECONDS = 1000;

interface CueOptions {
  input: LiveInput;
  journal: Pick<JournalRecorder, 'cue'>;
  report: Report;
}

/**
 * The session's cues on the capture clock, like announcements: session state that never enters
 * the live project, so a cue does not remount the scene. The operator's buttons, MIDI and any later
 * source fire through `fire`. A new capture restarts the clock and a journal start clears them.
 */
export class LiveCues {
  list: readonly LiveCue[] = [];
  options: CueOptions;
  private audio: LiveInput['capture']['audio'] = null;
  private changed: () => void;
  constructor(options: CueOptions, changed: () => void) {
    this.options = options;
    this.changed = changed;
  }

  fire = (kind: CueKind, data?: CueData): CueResult => {
    const { input, journal, report } = this.options;
    const problem = cueProblem(kind, data);
    if (problem) {
      report(`Cue refused: ${problem}`);
      return { accepted: false, reason: 'invalid', message: problem };
    }
    const audio = input.capture.audio;
    if (!audio || input.capture.status.phase !== 'running') {
      const message = `Cue ${kind} was refused: capture is not running. Start input before firing cues.`;
      report(message);
      return { accepted: false, reason: 'not-running', message };
    }
    this.follow(audio);
    const sample = Math.round(audio.capturedTime * audio.sampleRate);
    const cue: LiveCue = { at: sample / audio.sampleRate, kind };
    if (data !== undefined) cue.data = data;
    const added = withCue(this.list, cue);
    if ('refused' in added) {
      report(added.message);
      return { accepted: false, reason: added.refused, message: added.message };
    }
    this.list = added.cues;
    this.changed();
    const journaled = journal.cue(sample, kind, data, audio);
    // The recorder reports a full queue and a failed write itself; these two stop no journal.
    void journaled?.then((outcome) => {
      if (
        !outcome.journaled &&
        (outcome.reason === 'opening-full' || outcome.reason === 'capture-changed')
      )
        report(outcome.message);
    });
    return { accepted: true, sample, journal: journaled };
  };

  /**
   * Lets go of the cues the stage no longer needs as the capture clock advances, so a session that
   * has stopped firing does not keep deriving its state from an old burst.
   */
  prune = () => {
    const audio = this.options.input.capture.audio;
    if (!audio || audio !== this.audio || this.list.length === 0) return;
    const kept = retainCues(this.list, audio.capturedTime);
    if (kept.length === this.list.length) return;
    this.list = kept;
    this.changed();
  };

  clear = () => {
    if (this.list.length === 0) return;
    this.list = [];
    this.changed();
  };

  /** A new capture starts its clock again, so the cues of the previous one no longer apply. */
  follow(audio: LiveInput['capture']['audio']) {
    if (audio === this.audio) return;
    this.audio = audio;
    this.clear();
  }
}

export function useLiveCues(options: CueOptions) {
  const [, revise] = useState(0);
  const [cues] = useState(() => new LiveCues(options, () => revise((revision) => revision + 1)));
  cues.options = options;
  const audio = options.input.capture.audio;
  useEffect(() => cues.follow(audio), [cues, audio]);
  useEffect(() => {
    const pruning = setInterval(cues.prune, PRUNE_MILLISECONDS);
    return () => clearInterval(pruning);
  }, [cues]);
  return cues;
}
