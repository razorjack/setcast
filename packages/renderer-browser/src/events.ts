import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  errorMessage,
  MAX_EVENT_BYTES,
  readExternalEvent,
  type ExternalEvent,
} from '@setcast/core';
import {
  ANSWER_MILLISECONDS,
  EVENT_MEMORY_LIMIT,
  EventMemory,
  type EventAnswer,
  type EventOutcome,
  type EventRefusal,
  type StreamMessage,
} from './event-protocol.ts';
import { fromPlayer, playerOrigin, readJsonBody } from './writes.ts';

/** The most events that may wait for the output window's answer at once. */
export const MAX_DELIVERIES = 32;
/** How long a delivery that received a 504 still accepts a late answer, which settles its `id`. */
export const LATE_ANSWER_MILLISECONDS = 30_000;
/** The most output windows that may wait to take over from the one receiving events. */
const MAX_STANDBY = 4;
/** Bytes the receiving window may leave unread on its stream before events are refused. */
const MAX_UNREAD_BYTES = 1024 * 1024;

/**
 * What the server knows about an event `id` it no longer delivers. An unknown outcome names the
 * delivery that left it unknown, so only that delivery's late refusal can clear it.
 */
type Remembered = { state: 'applied' } | { state: 'unknown'; window: number; delivery: number };

interface Reply {
  status: number;
  outcome: EventOutcome;
}

interface Subscriber {
  window: number;
  response: ServerResponse;
}

interface Delivery {
  number: number;
  window: number;
  id: string | undefined;
  /** Whether the poster has its response: the answer, or a 504. */
  replied: boolean;
  reply: (reply: Reply) => void;
  timers: NodeJS.Timeout[];
}

const DUPLICATE: Reply = { status: 200, outcome: { accepted: true, duplicate: true } };

/**
 * Carries events from local processes (`POST /events`) to one output window, which subscribes to
 * the event stream, applies each event and answers it. Only the live server has one.
 */
export class EventRelay {
  /** The secret a poster sends in `X-Setcast-Token`; it never reaches the page. */
  readonly token = randomBytes(32).toString('base64url');
  private readonly tokenDigest = digest(this.token);
  private subscribers: Subscriber[] = [];
  private readonly deliveries = new Map<number, Delivery>();
  private readonly inFlight = new Map<string, Promise<Reply>>();
  private readonly memory = new EventMemory<Remembered>();
  private nextWindow = 1;
  private nextDelivery = 1;

  async respond(path: string, request: IncomingMessage, response: ServerResponse) {
    if (path === '/events') {
      const reply = await this.post(request);
      sendJson(response, reply.status, reply.outcome);
      return;
    }
    if (path !== '/events/stream' && path !== '/events/answer') {
      response.writeHead(404).end();
      return;
    }
    if (request.method !== 'POST' || !fromPlayer(request)) {
      response.writeHead(403).end('Open the live player on this localhost address.');
      return;
    }
    if (path === '/events/stream') {
      this.subscribe(response);
      return;
    }
    try {
      sendJson(response, 200, this.answer(readAnswer(await readJsonBody(request))));
    } catch (error) {
      sendJson(response, 400, { message: errorMessage(error) });
    }
  }

  /** One poster's event, from its request to the response it receives. */
  async post(request: IncomingMessage): Promise<Reply> {
    const refusal = this.authorize(request);
    if (refusal) return refusal;
    const read = await readEvent(request);
    if ('problem' in read) return refused(400, 'invalid', read.problem);
    return this.deliverOnce(read.event);
  }

  private authorize(request: IncomingMessage): Reply | null {
    if (request.method !== 'POST')
      return refused(
        405,
        'method',
        `${request.method} /events is not supported. Send events with POST /events.`,
      );
    const origin = request.headers.origin;
    if (origin !== undefined && origin !== playerOrigin(request))
      return refused(
        403,
        'origin',
        `Events from web pages are refused: Origin ${origin} is not this player's origin, ${playerOrigin(request)}. Send events from a local process, such as curl or a script, which sends no Origin header.`,
      );
    const token = request.headers['x-setcast-token'];
    if (typeof token !== 'string' || token === '')
      return refused(
        403,
        'token',
        'The request has no X-Setcast-Token header. Send the token that setcast live printed at startup in X-Setcast-Token.',
      );
    if (!timingSafeEqual(digest(token), this.tokenDigest))
      return refused(
        403,
        'token',
        'X-Setcast-Token does not match this session. Send the token that setcast live printed at startup; it changes each time setcast live starts.',
      );
    return null;
  }

  /** Delivers an event unless its `id` was applied, is being delivered or has an unknown outcome. */
  private deliverOnce(event: ExternalEvent): Promise<Reply> {
    const id = event.id;
    if (id === undefined) return this.deliver(event);
    const delivering = this.inFlight.get(id);
    if (delivering) return delivering;
    const remembered = this.memory.get(id);
    if (remembered?.state === 'applied') return Promise.resolve(DUPLICATE);
    if (remembered?.state === 'unknown' && remembered.window !== this.subscribers[0]?.window)
      return Promise.resolve(unknownOutcome(id));
    if (remembered === undefined && this.memory.size + this.inFlight.size >= EVENT_MEMORY_LIMIT)
      return Promise.resolve(
        refused(
          503,
          'busy',
          `${EVENT_MEMORY_LIMIT} event ids from the last ten minutes are still remembered for retries. Wait for older ids to expire, or send events without an id, then retry.`,
        ),
      );
    const reply = this.deliver(event).finally(() => this.inFlight.delete(id));
    this.inFlight.set(id, reply);
    return reply;
  }

  private deliver(event: ExternalEvent): Promise<Reply> {
    const receiver = this.subscribers[0];
    if (!receiver)
      return Promise.resolve(
        refused(
          409,
          'no-window',
          'No output window receives events. Open the address that setcast live printed in current Chrome, then retry.',
        ),
      );
    if (receiver.response.writableLength > MAX_UNREAD_BYTES)
      return Promise.resolve(
        refused(
          503,
          'busy',
          'The output window has stopped reading events. Check that its page responds, or reload it, then retry.',
        ),
      );
    if (this.deliveries.size >= MAX_DELIVERIES)
      return Promise.resolve(
        refused(
          503,
          'busy',
          `${MAX_DELIVERIES} events are already waiting for the output window's answer. Wait for their responses, then retry.`,
        ),
      );
    const replied = Promise.withResolvers<Reply>();
    const delivery: Delivery = {
      number: this.nextDelivery++,
      window: receiver.window,
      id: event.id,
      replied: false,
      reply: replied.resolve,
      timers: [],
    };
    delivery.timers.push(
      setTimeout(() => this.unanswered(delivery, 'timeout'), ANSWER_MILLISECONDS),
      setTimeout(() => this.deliveries.delete(delivery.number), LATE_ANSWER_MILLISECONDS),
    );
    this.deliveries.set(delivery.number, delivery);
    write(receiver.response, { delivery: delivery.number, event });
    return replied.promise;
  }

  /** The output window's answer, possibly after the poster already received a 504. */
  answer({ window, delivery: number, outcome }: EventAnswer) {
    const delivery = this.deliveries.get(number);
    if (!delivery || delivery.window !== window) return { received: false };
    this.deliveries.delete(number);
    delivery.timers.forEach(clearTimeout);
    this.remember(delivery, outcome);
    if (!delivery.replied) {
      delivery.replied = true;
      delivery.reply({ status: statusOf(outcome), outcome });
    }
    return { received: true };
  }

  /**
   * Settles an id from one delivery's answer. An application is final; a refusal only clears the
   * unknown outcome this same delivery left, because a later retry may have been applied.
   */
  private remember({ id, number }: Delivery, outcome: EventOutcome) {
    if (id === undefined) return;
    const remembered = this.memory.get(id);
    if (outcome.accepted) this.memory.set(id, { state: 'applied' });
    else if (remembered?.state === 'unknown' && remembered.delivery === number)
      this.memory.delete(id);
  }

  /** A delivery left without an answer leaves its id unknown, unless another one applied it. */
  private forget({ id, window, number }: Delivery) {
    if (id === undefined || this.memory.get(id)?.state === 'applied') return;
    this.memory.set(id, { state: 'unknown', window, delivery: number });
  }

  private unanswered(delivery: Delivery, cause: 'timeout' | 'closed') {
    if (cause === 'closed') {
      this.deliveries.delete(delivery.number);
      delivery.timers.forEach(clearTimeout);
    }
    if (delivery.replied) return;
    delivery.replied = true;
    this.forget(delivery);
    delivery.reply(noAnswer(delivery, cause));
  }

  private subscribe(response: ServerResponse) {
    if (this.subscribers.length > MAX_STANDBY) {
      response
        .writeHead(409)
        .end(`${MAX_STANDBY + 1} output windows are already open. Close the extra windows.`);
      return;
    }
    const subscriber = { window: this.nextWindow++, response };
    this.subscribers.push(subscriber);
    response.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    const role = this.subscribers[0] === subscriber ? 'receiving' : 'standby';
    write(response, { window: subscriber.window, role });
    response.once('close', () => this.leave(subscriber));
  }

  /** A window closed or reloaded: its deliveries go unanswered and the next window takes over. */
  private leave(subscriber: Subscriber) {
    const index = this.subscribers.indexOf(subscriber);
    if (index === -1) return;
    this.subscribers.splice(index, 1);
    if (index !== 0) return;
    for (const delivery of this.deliveries.values())
      if (delivery.window === subscriber.window) this.unanswered(delivery, 'closed');
    const next = this.subscribers[0];
    if (next) write(next.response, { role: 'receiving' });
  }
}

/** The page's answer; anything else is a bug in the output window's receiver. */
function readAnswer(body: Record<string, unknown>): EventAnswer {
  const { window, delivery, outcome } = body;
  if (
    !Number.isSafeInteger(window) ||
    !Number.isSafeInteger(delivery) ||
    typeof outcome !== 'object' ||
    outcome === null ||
    typeof (outcome as { accepted?: unknown }).accepted !== 'boolean'
  )
    throw new TypeError(
      `POST /events/answer takes { window, delivery, outcome } with integer numbers and an outcome that has accepted: true or false; received ${JSON.stringify(body)}.`,
    );
  return body as unknown as EventAnswer;
}

/** The body as an event, or what is wrong with it. */
async function readEvent(
  request: IncomingMessage,
): Promise<{ event: ExternalEvent } | { problem: string }> {
  const tooLarge = {
    problem: `The request body exceeds ${MAX_EVENT_BYTES / 1024} KiB. Send one event per request; cue data and credit text have their own smaller limits.`,
  };
  if (Number(request.headers['content-length']) > MAX_EVENT_BYTES) return tooLarge;
  const chunks: Buffer[] = [];
  let size = 0;
  // An oversized body is read to its end without keeping it, so the poster still gets the 400.
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= MAX_EVENT_BYTES) chunks.push(chunk);
  }
  if (size > MAX_EVENT_BYTES) return tooLarge;
  const text = Buffer.concat(chunks).toString();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch (error) {
    return {
      problem: `The request body is not JSON (${(error as Error).message}). Send one JSON object, such as {"type":"cue","kind":"drop"}.`,
    };
  }
  return readExternalEvent(body);
}

function statusOf(outcome: EventOutcome) {
  if (outcome.accepted) return 200;
  return outcome.reason === 'invalid' ? 400 : 409;
}

function refused(status: number, reason: EventRefusal, message: string): Reply {
  return { status, outcome: { accepted: false, reason, message } };
}

function unknownOutcome(id: string): Reply {
  return refused(
    409,
    'unknown-outcome',
    `Event ${id} went unanswered by an output window that has since closed, so whether it was applied is unknown. Send it again with a new id if it should apply regardless.`,
  );
}

function noAnswer(delivery: Delivery, cause: 'timeout' | 'closed'): Reply {
  const what =
    cause === 'timeout'
      ? `The output window did not answer within ${ANSWER_MILLISECONDS / 1000} seconds`
      : 'The output window closed before it answered';
  const retry =
    delivery.id === undefined
      ? 'The event has no id, so a retry may apply it twice; give events an id to retry them safely.'
      : 'Retry with the same id to learn the outcome without applying the event twice.';
  return refused(504, 'no-answer', `${what}, so the event may have been applied. ${retry}`);
}

function digest(text: string) {
  return createHash('sha256').update(text).digest();
}

function write(response: ServerResponse, message: StreamMessage) {
  response.write(JSON.stringify(message) + '\n');
}

function sendJson(response: ServerResponse, status: number, body: object) {
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}
