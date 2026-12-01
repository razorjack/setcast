import { useEffect, useState } from 'react';
import {
  errorMessage,
  rampAt,
  type CueData,
  type CueKind,
  type PerformanceEvent,
  type SceneSelection,
  type SessionEvent,
} from '@setcast/core';
import type { Art } from '../player/overrides.ts';
import { playerWrite, uploadArt } from '../player/save.tsx';
import type { LiveInput } from './input.ts';
import type { Report } from '../player/report.ts';

export interface JournalProps {
  input: LiveInput;
  performance?: () => PerformanceEvent;
  selection: Omit<SceneSelection, 'art'>;
  art: Art;
  report: Report;
  /**
   * Called when the journal takes its origin, before it opens. The journal records the performance
   * from there, so the cues before it leave the stage.
   */
  started?: () => void;
}

/**
 * Whether the journal wrote an entry: confirmed with its journal sample, or not written with the
 * reason. The journal stops when an entry fails or its queue is full.
 */
export type JournalOutcome =
  | { journaled: true; sample: number }
  | { journaled: false; reason: 'queue-full' | 'opening-full' | 'failed'; message: string };

/** A cue fired while the journal opens, journaled at its sample once it has. */
interface OpeningCue {
  sample: number;
  kind: CueKind;
  data?: CueData;
  settle: (outcome: JournalOutcome | Promise<JournalOutcome>) => void;
}

export function SessionJournal({
  journal,
  running,
}: {
  journal: JournalRecorder;
  running: boolean;
}) {
  return (
    <details className="sc-live-journal">
      <summary>Session journal{journal.active ? ' · Recording events' : ''}</summary>
      <p>
        Records credits, cues, announcements and scene settings. Record mixer audio separately.
        Starting the journal clears the cues on stage, so start it before the set. Starting a new
        input ends this journal.
      </p>
      <button
        className="sc-button"
        disabled={journal.starting || (!journal.active && (!running || journal.pending > 0))}
        onClick={() => void (journal.active ? journal.stop() : journal.start())}
      >
        {journal.active ? 'Finish journal' : 'Start journal'}
      </button>
      {journal.file && <p>Saved to {journal.file}</p>}
      <JournalEntries journal={journal} />
    </details>
  );
}

function JournalEntries({ journal }: { journal: JournalRecorder }) {
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  return (
    <fieldset disabled={!journal.active}>
      <label>
        Artist
        <input value={artist} onChange={(event) => setArtist(event.target.value)} />
      </label>
      <label>
        Track title
        <input value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <button
        className="sc-button"
        disabled={!title.trim()}
        onClick={() =>
          void journal.event({
            type: 'credit',
            sample: journal.sample(),
            title: title.trim(),
            artist,
          })
        }
      >
        Log track now
      </button>
    </fieldset>
  );
}

/**
 * At most this many ramps and cues made while the journal opens are kept. With the scene and the
 * ramp at the origin they stay within the write queue's 32.
 */
const OPENING_RAMPS = 16;
const OPENING_CUES = 12;
const QUEUE_LIMIT = 32;

export class JournalRecorder {
  file: string | null = null;
  active = false;
  starting = false;
  pending = 0;
  failed = false;
  audio: LiveInput['capture']['audio'] = null;
  origin = 0;
  /** Ramps made while the journal opens, recorded once it has. */
  opening: PerformanceEvent[] = [];
  /** Cues fired while the journal opens, recorded once it has. */
  openingCues: OpeningCue[] = [];
  queue = Promise.resolve();
  props: JournalProps;
  changed: () => void;
  constructor(props: JournalProps, changed: () => void) {
    this.props = props;
    this.changed = changed;
  }
  sample = () =>
    Math.max(
      0,
      Math.round((this.audio?.capturedTime ?? 0) * (this.audio?.sampleRate ?? 1)) - this.origin,
    );
  start = async () => {
    const audio = this.props.input.capture.audio;
    if (!audio || this.starting || this.active || this.pending > 0) return;
    this.starting = true;
    this.opening = [];
    this.openingCues = [];
    this.changed();
    try {
      this.origin = Math.round(audio.capturedTime * audio.sampleRate);
      this.props.started?.();
      const atOrigin = this.props.performance?.();
      const saved = await playerWrite(
        '/journal/start',
        JSON.stringify({
          type: 'session',
          version: 1,
          sampleRate: audio.sampleRate,
          captureId: crypto.randomUUID(),
          originSample: this.origin,
          startedAt: new Date().toISOString(),
        }),
      );
      this.audio = audio;
      this.file = saved.journal;
      this.queue = Promise.resolve();
      this.failed = false;
      this.active = true;
      this.starting = false;
      this.scene(this.props.selection, this.props.art, 0);
      this.initialPerformance(atOrigin);
      this.recordOpening();
      if (audio !== this.props.input.capture.audio) this.stop();
    } catch (error) {
      this.props.report(String(error));
      const message = `The journal did not open: ${errorMessage(error)}`;
      for (const cue of this.openingCues)
        cue.settle({ journaled: false, reason: 'failed', message });
    } finally {
      this.starting = false;
      this.opening = [];
      this.openingCues = [];
      this.changed();
    }
  };
  /** The ramp in progress at the journal's origin. */
  initialPerformance(ramp: PerformanceEvent | undefined) {
    if (!ramp || !this.audio) return;
    const now = this.origin / this.audio.sampleRate;
    void this.event({
      type: 'performance',
      sample: 0,
      from: rampAt(ramp, now),
      to: ramp.to,
      duration: Math.max(0, ramp.at + ramp.duration - now),
    });
  }
  /** The ramps and cues made while the journal opened, in the order of their samples. */
  recordOpening() {
    const ramps = this.opening.map((ramp) => ({
      sample: this.rampSample(ramp),
      record: () => this.performance(ramp),
    }));
    const cues = this.openingCues.map((cue) => ({
      sample: cue.sample - this.origin,
      record: () => cue.settle(this.cue(cue.sample, cue.kind, cue.data)!),
    }));
    const entries = [...ramps, ...cues].sort((first, second) => first.sample - second.sample);
    for (const entry of entries) entry.record();
  }
  private rampSample(ramp: PerformanceEvent) {
    return Math.max(0, Math.round(ramp.at * this.audio!.sampleRate) - this.origin);
  }
  performance = (ramp: PerformanceEvent) => {
    if (this.starting) {
      // A later ramp starts from the level of the one it replaces, so dropping the oldest of a
      // long burst keeps every recorded level right and bounds the writes queued at once.
      this.opening = [...this.opening, ramp].slice(-OPENING_RAMPS);
      return;
    }
    if (!this.audio) return;
    void this.event({
      type: 'performance',
      sample: this.rampSample(ramp),
      from: ramp.from,
      to: ramp.to,
      duration: ramp.duration,
    });
  };
  /**
   * Journals a cue at its capture sample. A cue fired while the journal opens waits for it, up to
   * `OPENING_CUES` of them. Null when no journal records or opens.
   */
  cue = (sample: number, kind: CueKind, data?: CueData): Promise<JournalOutcome> | null => {
    if (this.starting) return this.holdOpeningCue(sample, kind, data);
    if (!this.active) return null;
    const event: SessionEvent = { type: 'cue', sample: Math.max(0, sample - this.origin), kind };
    if (data !== undefined) event.data = data;
    return this.event(event);
  };
  private holdOpeningCue(sample: number, kind: CueKind, data?: CueData) {
    if (this.openingCues.length >= OPENING_CUES)
      return Promise.resolve<JournalOutcome>({
        journaled: false,
        reason: 'opening-full',
        message: `The journal was still opening and already held ${OPENING_CUES} cues, so it did not record cue ${kind}. The cue is on stage; fire cues after the journal shows Recording events.`,
      });
    const outcome = Promise.withResolvers<JournalOutcome>();
    this.openingCues.push({ sample, kind, data, settle: outcome.resolve });
    return outcome.promise;
  }
  enqueue(sample: number, task: () => Promise<void>): Promise<JournalOutcome> {
    if (this.pending >= QUEUE_LIMIT) {
      this.active = false;
      const message =
        'Journal stopped because scene saves fell behind. Wait for pending writes before starting another.';
      this.props.report(message);
      this.changed();
      return Promise.resolve({ journaled: false, reason: 'queue-full', message });
    }
    this.pending++;
    this.queue = this.queue
      .then(task)
      .catch((error: unknown) => {
        this.active = false;
        if (!this.failed)
          this.props.report(`Journal stopped: ${String(error)}. Saved lines remain available.`);
        this.failed = true;
        throw error;
      })
      .finally(() => {
        this.pending--;
        this.changed();
      });
    void this.queue.catch(() => {});
    return this.queue.then(
      () => ({ journaled: true, sample }),
      (error: unknown) => ({
        journaled: false,
        reason: 'failed',
        message: `Journal stopped: ${errorMessage(error)}`,
      }),
    );
  }
  /** Appends `event`; null when no journal records. */
  event = (event: SessionEvent): Promise<JournalOutcome> | null => {
    if (!this.active) return null;
    const journal = this.file;
    return this.enqueue(event.sample, async () => {
      await playerWrite('/journal/append', JSON.stringify({ journal, event }));
    });
  };
  stop = () => {
    void this.event({ type: 'end', sample: this.sample() });
    this.active = false;
    this.changed();
  };
  scene(selection: JournalProps['selection'], art: Art, sample = this.sample()) {
    if (!this.active) return;
    const journal = this.file;
    const uploading = uploadArt(art);
    void this.enqueue(sample, async () => {
      const artwork = await uploading;
      const saved = await playerWrite(
        '/journal/scene',
        JSON.stringify({ ...selection, art: art.kind, artwork }),
      );
      await playerWrite(
        '/journal/append',
        JSON.stringify({ journal, event: { type: 'scene', sample, preset: saved.directory } }),
      );
    });
  }
}

export function useSessionJournal(props: JournalProps) {
  const [, revise] = useState(0);
  const [journal] = useState(
    () => new JournalRecorder(props, () => revise((revision) => revision + 1)),
  );
  journal.props = props;
  const selection = JSON.stringify(props.selection);
  const art = props.art;
  useEffect(() => {
    journal.scene(JSON.parse(selection), art);
  }, [journal, selection, art]);
  const audio = props.input.capture.audio;
  useEffect(() => {
    if (journal.active && journal.audio !== audio) journal.stop();
  }, [journal, audio]);
  return journal;
}
