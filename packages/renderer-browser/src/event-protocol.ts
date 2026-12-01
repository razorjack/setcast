import type { ExternalEvent } from '@setcast/core';
import type { JournalOutcome } from './live/journal.tsx';

/** How long the server waits for the output window's answer to one event. */
export const ANSWER_MILLISECONDS = 2000;
/** How long the server and the output window each remember an event's `id`. */
export const EVENT_MEMORY_MILLISECONDS = 10 * 60 * 1000;
/** The most `id`s the server remembers or delivers at once; beyond it new ids are refused. */
export const EVENT_MEMORY_LIMIT = 10_000;

/** Why an event was not applied, or why a journal did not record an applied cue. */
export type EventRefusal =
  | 'invalid'
  | 'token'
  | 'origin'
  | 'method'
  | 'no-window'
  | 'busy'
  | 'no-answer'
  | 'unknown-outcome'
  | 'not-running'
  | 'kind-limit'
  | 'cue-limit'
  | 'no-journal'
  | JournalRefusal;
export type JournalRefusal = Extract<JournalOutcome, { journaled: false }>['reason'];

/** What became of an event: the body of the response `POST /events` returns. */
export type EventOutcome =
  | { accepted: true; duplicate: true }
  | { accepted: true; sample: number; journaled: true; journalSample: number }
  | {
      accepted: true;
      sample: number;
      journaled: false;
      reason?: JournalRefusal;
      message?: string;
    }
  | { accepted: false; reason: EventRefusal; message: string };

/**
 * One line of the event stream, server to output window: the window's number and whether it
 * receives events, a later promotion from standby, or an event to apply and answer.
 */
export type StreamMessage =
  | { window: number; role: 'receiving' | 'standby' }
  | { role: 'receiving' }
  | { delivery: number; event: ExternalEvent };

/** The output window's answer to one delivery (`POST /events/answer`). */
export interface EventAnswer {
  window: number;
  delivery: number;
  outcome: EventOutcome;
}

/**
 * Values by event `id`, each for `EVENT_MEMORY_MILLISECONDS` of monotonic time, so a clock change
 * cannot shorten it. It never forgets an id early: a caller checks `size` against its limit before
 * it adds a new id, and adding one beyond the limit is a bug.
 */
export class EventMemory<T> {
  private readonly entries = new Map<string, { value: T; expires: number }>();
  private readonly now: () => number;
  private readonly limit: number;
  constructor({ now = () => performance.now(), limit = EVENT_MEMORY_LIMIT } = {}) {
    this.now = now;
    this.limit = limit;
  }

  get size() {
    this.forget();
    return this.entries.size;
  }

  get(id: string): T | undefined {
    this.forget();
    return this.entries.get(id)?.value;
  }

  /** Remembers `value` for `id` from now on; the entry moves to the end of the order. */
  set(id: string, value: T) {
    this.forget();
    if (!this.entries.has(id) && this.entries.size >= this.limit)
      throw new RangeError(
        `EventMemory.set("${id}") would hold more than ${this.limit} ids, and forgetting one early would break the ten-minute retry guarantee. Check size before adding an id and refuse the event when it is full.`,
      );
    this.entries.delete(id);
    this.entries.set(id, { value, expires: this.now() + EVENT_MEMORY_MILLISECONDS });
  }

  delete(id: string) {
    this.entries.delete(id);
  }

  /** Entries are in expiry order, so the expired ones are all at the front. */
  private forget() {
    const now = this.now();
    for (const [id, entry] of this.entries) {
      if (entry.expires > now) return;
      this.entries.delete(id);
    }
  }
}
