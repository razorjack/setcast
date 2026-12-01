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
  | {
      journaled: false;
      reason: 'queue-full' | 'opening-full' | 'capture-changed' | 'failed';
      message: string;
    };

type Capture = LiveInput['capture']['audio'];

/** A cue fired while the journal opens, journaled at its capture sample once it has. */
interface OpeningCue {
  sample: number;
  kind: CueKind;
  data?: CueData;
  /** The capture that stamped it; a cue from a later capture belongs to no journal of this one. */
  audio: Capture;
  settle: (outcome: JournalOutcome | Promise<JournalOutcome>) => void;
}

/** A scene that reached output while the journal opened, at its capture sample. */
interface OpeningScene {
  sample: number;
  selection: JournalProps['selection'];
  art: Art;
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
 * At most this many ramps, cues and scene changes made while the journal opens are kept. With the
 * scene and the ramp at the origin they fill the write queue's 32 and no more.
 */
const OPENING_RAMPS = 16;
const OPENING_CUES = 12;
const OPENING_SCENES = 2;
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
  /** The latest scenes to reach output while the journal opens, recorded once it has. */
  openingScenes: OpeningScene[] = [];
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
    this.audio = audio;
    this.opening = [];
    this.openingCues = [];
    this.openingScenes = [];
    this.changed();
    try {
      this.origin = Math.round(audio.capturedTime * audio.sampleRate);
      this.props.started?.();
      const atOrigin = this.props.performance?.();
      const { selection, art } = this.props;
      // A chosen file's blob URL is revoked when the viewer replaces it, so read it now.
      void uploadArt(art);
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
      this.file = saved.journal;
      this.queue = Promise.resolve();
      this.failed = false;
      this.active = true;
      this.starting = false;
      this.appendScene(selection, art, 0);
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
      this.openingScenes = [];
      this.changed();
    }
  };
  /**
   * Whether the input still runs the capture this journal counts samples from. A new input starts
   * its clock again, so its ramps and scenes belong to no journal of the old one.
   */
  private ownsCapture() {
    return this.audio !== null && this.audio === this.props.input.capture.audio;
  }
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
  /** The ramps, cues and scene changes made while the journal opened, in sample order. */
  recordOpening() {
    const entries: { sample: number; record: () => void }[] = [];
    for (const ramp of this.opening)
      entries.push({ sample: this.rampSample(ramp), record: () => this.appendRamp(ramp) });
    for (const cue of this.openingCues) {
      const record = () => cue.settle(this.cue(cue.sample, cue.kind, cue.data, cue.audio)!);
      entries.push({ sample: this.journalSample(cue.sample), record });
    }
    for (const scene of this.openingScenes) {
      const sample = this.journalSample(scene.sample);
      entries.push({ sample, record: () => this.appendScene(scene.selection, scene.art, sample) });
    }
    entries.sort((first, second) => first.sample - second.sample);
    for (const entry of entries) entry.record();
  }
  /** The journal sample of an absolute capture sample. */
  private journalSample(captureSample: number) {
    return Math.max(0, captureSample - this.origin);
  }
  private rampSample(ramp: PerformanceEvent) {
    return Math.max(0, Math.round(ramp.at * this.audio!.sampleRate) - this.origin);
  }
  performance = (ramp: PerformanceEvent) => {
    if (!this.ownsCapture()) return;
    if (this.starting) {
      // A later ramp starts from the level of the one it replaces, so dropping the oldest of a
      // long burst keeps every recorded level right and bounds the writes queued at once.
      this.opening = [...this.opening, ramp].slice(-OPENING_RAMPS);
      return;
    }
    this.appendRamp(ramp);
  };
  private appendRamp(ramp: PerformanceEvent) {
    void this.event({
      type: 'performance',
      sample: this.rampSample(ramp),
      from: ramp.from,
      to: ramp.to,
      duration: ramp.duration,
    });
  }
  /**
   * Journals a cue at the capture sample that `audio` stamped. A cue fired while the journal opens
   * waits for it, up to `OPENING_CUES` of them. Null when no journal records or opens.
   */
  cue = (
    sample: number,
    kind: CueKind,
    data: CueData | undefined,
    audio: Capture,
  ): Promise<JournalOutcome> | null => {
    if (this.starting) return this.holdOpeningCue({ sample, kind, data, audio });
    if (!this.active) return null;
    if (audio !== this.audio)
      return Promise.resolve({
        journaled: false,
        reason: 'capture-changed',
        message: `Cue ${kind} came from a capture started after this journal, so the journal did not record it. The cue is on stage; start a new journal for this capture.`,
      });
    const event: SessionEvent = { type: 'cue', sample: this.journalSample(sample), kind };
    if (data !== undefined) event.data = data;
    return this.event(event);
  };
  /**
   * Journals a credit at the capture sample that `audio` stamped, in the line shape of Log track
   * now. Null when no journal records; a credit arriving while the journal opens is not held.
   */
  credit = (
    sample: number,
    { title, artist }: { title: string; artist: string },
    audio: Capture,
  ): Promise<JournalOutcome> | null => {
    if (!this.active) return null;
    if (audio !== this.audio)
      return Promise.resolve({
        journaled: false,
        reason: 'capture-changed',
        message: `Credit "${title}" came from a capture started after this journal, so the journal did not record it. Start a new journal for this capture, then send the credit again.`,
      });
    return this.event({ type: 'credit', sample: this.journalSample(sample), title, artist });
  };
  private holdOpeningCue(cue: Omit<OpeningCue, 'settle'>) {
    if (this.openingCues.length >= OPENING_CUES)
      return Promise.resolve<JournalOutcome>({
        journaled: false,
        reason: 'opening-full',
        message: `The journal was still opening and already held ${OPENING_CUES} cues, so it did not record cue ${cue.kind}. The cue is on stage; fire cues after the journal shows Recording events.`,
      });
    const outcome = Promise.withResolvers<JournalOutcome>();
    this.openingCues.push({ ...cue, settle: outcome.resolve });
    return outcome.promise;
  }
  /** Queues one write; `entry` names it in the notice when the queue is full. */
  enqueue(sample: number, entry: string, task: () => Promise<void>): Promise<JournalOutcome> {
    if (this.pending >= QUEUE_LIMIT) {
      this.active = false;
      const message = `Journal ${this.file} stopped: ${QUEUE_LIMIT} writes were still pending when the ${entry} at sample ${sample} arrived, so it was not recorded. The lines before it remain in the file; wait for pending writes before starting another journal.`;
      this.props.report(message);
      this.changed();
      return Promise.resolve({ journaled: false, reason: 'queue-full', message });
    }
    this.pending++;
    const stopped = (error: unknown) =>
      `Journal ${this.file} stopped: the ${entry} at sample ${sample} was not written (${errorMessage(error)}). The lines before it remain in the file. Check that the project directory is writable and has free space, then start a new journal.`;
    this.queue = this.queue
      .then(task)
      .catch((error: unknown) => {
        this.active = false;
        if (!this.failed) this.props.report(stopped(error));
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
      (error: unknown) => ({ journaled: false, reason: 'failed', message: stopped(error) }),
    );
  }
  /** Appends `event`; null when no journal records. */
  event = (event: SessionEvent): Promise<JournalOutcome> | null => {
    if (!this.active) return null;
    const journal = this.file;
    return this.enqueue(event.sample, entryName(event), async () => {
      await playerWrite('/journal/append', JSON.stringify({ journal, event }));
    });
  };
  stop = () => {
    void this.event({ type: 'end', sample: this.sample() });
    this.active = false;
    this.changed();
  };
  scene(selection: JournalProps['selection'], art: Art, sample = this.sample()) {
    if (!this.ownsCapture()) return;
    if (this.starting) {
      this.holdOpeningScene(selection, art);
      return;
    }
    this.appendScene(selection, art, sample);
  }
  private appendScene(selection: JournalProps['selection'], art: Art, sample: number) {
    if (!this.active) return;
    const journal = this.file;
    const uploading = uploadArt(art);
    void this.enqueue(sample, 'scene change', async () => {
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

  private holdOpeningScene(selection: JournalProps['selection'], art: Art) {
    const audio = this.audio!;
    void uploadArt(art);
    const scene = { sample: Math.round(audio.capturedTime * audio.sampleRate), selection, art };
    this.openingScenes = [...this.openingScenes, scene];
    if (this.openingScenes.length <= OPENING_SCENES) return;
    this.openingScenes.shift();
    this.props.report(
      `The journal was still opening when ${OPENING_SCENES + 1} scenes reached output, so it did not record the earliest of them. Its replay shows the scene before that one until the next recorded change; change scenes after the journal shows Recording events.`,
    );
  }
}

/** How a queue notice names an entry: `cue drop`, `credit`, `performance ramp`. */
function entryName(event: SessionEvent): string {
  if (event.type === 'cue') return `cue ${event.kind}`;
  if (event.type === 'performance') return 'performance ramp';
  return event.type.replace('_', ' ');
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
