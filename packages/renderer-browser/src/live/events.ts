import { useEffect, useState } from 'react';
import type { ExternalEvent } from '@setcast/core';
import {
  EVENT_MEMORY_LIMIT,
  EventMemory,
  type EventOutcome,
  type StreamMessage,
} from '../event-protocol.ts';
import { playerWrite } from '../player/save.tsx';
import type { Report } from '../player/report.ts';
import type { LiveCues } from './cues.ts';
import type { LiveInput } from './input.ts';
import type { JournalOutcome, JournalRecorder } from './journal.tsx';

interface EventTargets {
  input: LiveInput;
  cues: LiveCues;
  journal: JournalRecorder;
  report: Report;
}

type CreditEvent = Extract<ExternalEvent, { type: 'credit' }>;
type CueEvent = Extract<ExternalEvent, { type: 'cue' }>;

const DUPLICATE: EventOutcome = { accepted: true, duplicate: true };
const RECONNECT_MILLISECONDS = 1000;
const MAX_RECONNECT_MILLISECONDS = 10_000;

/**
 * The output window's side of external events: it subscribes to the server's event stream,
 * stamps each event on the capture clock as it arrives, applies it like the operator's cue or
 * credit, and answers with the outcome once the journal has settled it.
 */
export class EventReceiver {
  targets: EventTargets;
  private window = 0;
  private lost = false;
  private readonly abort = new AbortController();
  /**
   * The ids this window applied, remembered from the moment their outcome settled. The server
   * forwards at most `EVENT_MEMORY_LIMIT` ids in ten minutes; twice that leaves room for the
   * milliseconds by which this memory's entries outlive the server's.
   */
  private readonly applied = new EventMemory<true>({ limit: 2 * EVENT_MEMORY_LIMIT });
  /**
   * The ids still being applied. They wait at most for the journal, whose queue and opening hold
   * are bounded, so this map stays small and never forgets an id before its outcome is known.
   */
  private readonly pending = new Map<string, Promise<EventOutcome>>();
  constructor(targets: EventTargets) {
    this.targets = targets;
  }

  /**
   * Receives the event stream, and subscribes again after it ends unexpectedly, waiting longer
   * after each failed attempt. The server counts each subscription as a new window.
   */
  async listen() {
    let delay = RECONNECT_MILLISECONDS;
    while (!this.abort.signal.aborted) {
      const ended = await this.subscribe();
      if (ended === 'closed' || this.abort.signal.aborted) return;
      if (ended === 'received') delay = RECONNECT_MILLISECONDS;
      this.lose();
      await new Promise((wake) => setTimeout(wake, delay));
      delay = Math.min(delay * 2, MAX_RECONNECT_MILLISECONDS);
    }
  }

  /** One subscription: `closed` when this player takes no events, else how its stream ended. */
  private async subscribe(): Promise<'closed' | 'received' | 'failed'> {
    try {
      const stream = await fetch('/events/stream', {
        method: 'POST',
        headers: { 'X-Setcast-Player': '1' },
        signal: this.abort.signal,
      });
      if (stream.status === 409) this.targets.report(await stream.text());
      // A player started without events (a library host) has no stream; nothing to receive.
      if (!stream.ok || !stream.body) return 'closed';
      for await (const line of lines(stream.body)) this.message(JSON.parse(line) as StreamMessage);
      return 'received';
    } catch (error) {
      if (!connectionError(error)) throw error;
      return 'failed';
    }
  }

  private lose() {
    if (this.lost) return;
    this.lost = true;
    this.targets.report(
      'This output window lost its connection to setcast live and receives no external events. It reconnects on its own; check that setcast live still runs.',
    );
  }

  stop() {
    this.abort.abort();
  }

  private message(message: StreamMessage) {
    if ('delivery' in message) {
      void this.answer(message.delivery, this.receive(message.event));
      return;
    }
    if ('window' in message) {
      this.window = message.window;
      if (this.lost && message.role === 'receiving')
        this.targets.report('This output window receives external events again.');
      this.lost = false;
      if (message.role === 'standby')
        this.targets.report(
          'Another output window receives external events, so this one does not. It takes over when that window closes or reloads.',
        );
      return;
    }
    this.targets.report(
      'This output window now receives external events: the window that received them closed.',
    );
  }

  private async answer(delivery: number, receiving: Promise<EventOutcome>) {
    const outcome = await receiving;
    const answer = JSON.stringify({ window: this.window, delivery, outcome });
    await playerWrite('/events/answer', answer).catch(() => {});
  }

  /**
   * Applies an event once per id. A repeat waits for the first application and is a duplicate
   * when that one was applied; when it was refused, the repeat is a new attempt.
   */
  receive(event: ExternalEvent): Promise<EventOutcome> {
    const id = event.id;
    if (id === undefined) return this.apply(event);
    if (this.applied.get(id)) return Promise.resolve(DUPLICATE);
    const earlier = this.pending.get(id);
    if (earlier) return earlier.then(() => this.receive(event));
    const outcome = this.apply(event);
    this.pending.set(id, outcome);
    void outcome.then(({ accepted }) => {
      this.pending.delete(id);
      if (accepted) this.applied.set(id, true);
    });
    return outcome;
  }

  private apply(event: ExternalEvent): Promise<EventOutcome> {
    return event.type === 'cue' ? this.cue(event) : this.credit(event);
  }

  private async cue({ kind, data }: CueEvent): Promise<EventOutcome> {
    const fired = this.targets.cues.fire(kind, data);
    if (!fired.accepted) return { accepted: false, reason: fired.reason, message: fired.message };
    if (!fired.journal) return { accepted: true, sample: fired.sample, journaled: false };
    return journaledOutcome(fired.sample, await fired.journal);
  }

  private async credit({ title, artist = '' }: CreditEvent): Promise<EventOutcome> {
    const { input, journal, report } = this.targets;
    const refusal = creditRefusal(input, journal, title);
    if (refusal) {
      report(refusal.message);
      return { accepted: false, ...refusal };
    }
    const audio = input.capture.audio!;
    const sample = Math.round(audio.capturedTime * audio.sampleRate);
    const outcome = await journal.credit(sample, { title, artist }, audio)!;
    if (outcome.journaled)
      return { accepted: true, sample, journaled: true, journalSample: outcome.sample };
    // The recorder reports a full queue and a failed write itself.
    if (outcome.reason === 'capture-changed') report(outcome.message);
    return { accepted: false, reason: outcome.reason, message: outcome.message };
  }
}

/** Why a credit cannot be journaled now; the operator can fix each of these. */
function creditRefusal(input: LiveInput, journal: JournalRecorder, title: string) {
  if (!input.capture.audio || input.capture.status.phase !== 'running')
    return {
      reason: 'not-running' as const,
      message: `Credit "${title}" was refused: capture is not running. Start input and the session journal, then send the credit again.`,
    };
  if (journal.starting)
    return {
      reason: 'no-journal' as const,
      message: `Credit "${title}" was refused: the session journal is still opening. Send the credit again once the journal shows Recording events.`,
    };
  if (!journal.active)
    return {
      reason: 'no-journal' as const,
      message: `Credit "${title}" was refused: no session journal records, and a credit is only journaled. Start the journal in the output window, then send the credit again.`,
    };
  return null;
}

function journaledOutcome(sample: number, outcome: JournalOutcome): EventOutcome {
  if (outcome.journaled)
    return { accepted: true, sample, journaled: true, journalSample: outcome.sample };
  return {
    accepted: true,
    sample,
    journaled: false,
    reason: outcome.reason,
    message: outcome.message,
  };
}

/** The stream's lines as they arrive. */
async function* lines(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffered = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffered += decoder.decode(value, { stream: true });
    const complete = buffered.split('\n');
    buffered = complete.pop()!;
    yield* complete;
  }
}

/** A failed or aborted request, as fetch and a stream read report it. */
function connectionError(error: unknown) {
  return (
    error instanceof TypeError || (error instanceof DOMException && error.name === 'AbortError')
  );
}

/** Receives external events in this window for as long as it is mounted. */
export function useExternalEvents(targets: EventTargets) {
  const [receiver] = useState(() => new EventReceiver(targets));
  receiver.targets = targets;
  useEffect(() => {
    void receiver.listen();
    return () => receiver.stop();
  }, [receiver]);
}
