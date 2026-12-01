import { request, type IncomingMessage } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizeMix, type ResolvedProject } from '@setcast/core';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vite-plus/test';
import {
  EVENT_MEMORY_MILLISECONDS,
  EventMemory,
  type EventOutcome,
  type StreamMessage,
} from './event-protocol.ts';
import type { PlayerServer } from './server.ts';

vi.mock('./bundle.ts', () => ({
  bundlePlayer: async () => new Map([['/player.js', Buffer.from('fixture')]]),
}));
vi.mock('./event-protocol.ts', async (actual) => ({
  ...(await actual<typeof import('./event-protocol.ts')>()),
  ANSWER_MILLISECONDS: 150,
  EVENT_MEMORY_LIMIT: 24,
}));
const { play } = await import('./server.ts');
const { MAX_DELIVERIES } = await import('./events.ts');

describe('EventMemory', () => {
  test('forgets an id ten minutes after it was last set', () => {
    let now = 0;
    const memory = new EventMemory<string>({ now: () => now });
    memory.set('a', 'applied');
    now = EVENT_MEMORY_MILLISECONDS - 1;
    expect(memory.get('a')).toBe('applied');
    memory.set('b', 'unknown');
    now = EVENT_MEMORY_MILLISECONDS;
    expect(memory.get('a')).toBeUndefined();
    expect(memory.get('b')).toBe('unknown');
    memory.set('b', 'applied');
    now = 2 * EVENT_MEMORY_MILLISECONDS - 2;
    expect(memory.get('b')).toBe('applied');
    expect(memory.size).toBe(1);
  });

  test('at its limit it refuses a new id and keeps every unexpired one', () => {
    let now = 0;
    const memory = new EventMemory<number>({ now: () => now, limit: 2 });
    memory.set('a', 1);
    memory.set('b', 1);
    now = 1;
    memory.set('a', 2);
    expect(() => memory.set('c', 1)).toThrow(
      'EventMemory.set("c") would hold more than 2 ids, and forgetting one early would break the ten-minute retry guarantee.',
    );
    expect([memory.get('a'), memory.get('b')]).toEqual([2, 1]);
    now = EVENT_MEMORY_MILLISECONDS;
    memory.set('c', 1);
    expect([memory.get('a'), memory.get('b'), memory.get('c')]).toEqual([2, undefined, 1]);
  });
});

const project = {
  title: 'Events fixture',
  audio: 'set.mp3',
  background: null,
  backgroundFit: 'auto',
  theme: 'test',
  css: '',
  width: 640,
  height: 360,
  fps: 30,
  mix: normalizeMix({}, 10),
  presentation: 'playlist',
  visualizers: [],
  effects: [],
  modulation: [],
  envelope: null,
  travel: null,
  branding: null,
  announcements: [],
  panel: null,
  tracklist: null,
  bpm: null,
  beatOffset: 0,
  clockOffset: 0,
  clockTotal: null,
} satisfies ResolvedProject;

/** A stand-in for an output window: it reads the event stream and answers through the page route. */
class FakeWindow {
  messages: StreamMessage[] = [];
  window = 0;
  private response!: IncomingMessage;
  private waiting: (() => void)[] = [];

  static async open(url: string) {
    const fake = new FakeWindow();
    await fake.connect(url);
    return fake;
  }

  private connect(url: string) {
    return new Promise<void>((resolve, reject) => {
      const stream = request(`${url}/events/stream`, {
        method: 'POST',
        headers: { Origin: url, 'X-Setcast-Player': '1' },
      });
      stream.on('response', (response) => {
        this.response = response;
        let buffered = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          buffered += chunk;
          const lines = buffered.split('\n');
          buffered = lines.pop()!;
          for (const line of lines) this.receive(JSON.parse(line) as StreamMessage);
        });
        resolve();
      });
      stream.on('error', reject);
      stream.end();
    });
  }

  private receive(message: StreamMessage) {
    if ('window' in message) this.window = message.window;
    this.messages.push(message);
    this.waiting.splice(0).forEach((wake) => wake());
  }

  /** Resolves once this window receives events, at once or after a window before it closed. */
  async receiving() {
    for (let index = 0; ; index++) {
      const message = await this.message(index);
      if ('role' in message && message.role === 'receiving') return;
    }
  }

  get deliveries() {
    return this.messages.filter((message) => 'delivery' in message);
  }

  /** The next message, or the one already received at `index`. */
  async message(index: number) {
    while (this.messages.length <= index)
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    return this.messages[index]!;
  }

  async answer(url: string, delivery: number, outcome: EventOutcome) {
    const response = await fetch(`${url}/events/answer`, {
      method: 'POST',
      headers: { Origin: url, 'X-Setcast-Player': '1' },
      body: JSON.stringify({ window: this.window, delivery, outcome }),
    });
    return response.json();
  }

  close() {
    this.response.destroy();
  }
}

let root: string;
let server: PlayerServer;
const applied: EventOutcome = { accepted: true, sample: 48_000, journaled: false };

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'setcast-events-'));
  server = await play(project, { projectDir: root, port: 0, events: true });
});
afterAll(async () => {
  try {
    // beforeAll may have failed before the server started.
    await server?.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

function post(body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${server.url}/events`, {
    method: 'POST',
    headers: { 'X-Setcast-Token': server.eventToken!, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function reply(response: Promise<Response>) {
  const settled = await response;
  return { status: settled.status, body: await settled.json() };
}

test('the server refuses posts without the token or from a web page before reading them', async () => {
  expect(server.eventToken).toMatch(/^[\w-]{43}$/);
  const missing = await reply(post({ type: 'cue', kind: 'drop' }, { 'X-Setcast-Token': '' }));
  expect(missing).toEqual({
    status: 403,
    body: {
      accepted: false,
      reason: 'token',
      message:
        'The request has no X-Setcast-Token header. Send the token that setcast live printed at startup in X-Setcast-Token.',
    },
  });
  const wrong = await reply(post({}, { 'X-Setcast-Token': 'guess' }));
  expect([wrong.status, wrong.body.reason]).toEqual([403, 'token']);
  const page = await reply(post({}, { Origin: 'https://example.com' }));
  expect([page.status, page.body.reason]).toEqual([403, 'origin']);
  expect(page.body.message).toContain('Origin https://example.com is not this player');
  const own = await reply(post({ type: 'cue', kind: 'drop' }, { Origin: server.url }));
  expect(own.body.reason).toBe('no-window');
  expect((await fetch(`${server.url}/events`)).status).toBe(405);
});

test('invalid events are refused at the server, with the field, without a window', async () => {
  expect(await reply(post({ type: 'cue', kind: 'strobe' }))).toMatchObject({
    status: 400,
    body: { accepted: false, reason: 'invalid', message: expect.stringMatching(/^kind: /) },
  });
  const body = await reply(post('{"type":'));
  expect(body.status).toBe(400);
  expect(body.body.message).toMatch(/^The request body is not JSON \(.*\)\. Send one JSON object/);
  const large = await reply(post(`{"type":"credit","title":"${'x'.repeat(17_000)}"}`));
  expect(large.body.message).toBe(
    'The request body exceeds 16 KiB. Send one event per request; cue data and credit text have their own smaller limits.',
  );
  expect(await reply(post({ type: 'cue', kind: 'drop' }))).toMatchObject({
    status: 409,
    body: { reason: 'no-window' },
  });
});

test('an oversized body sent in chunks still receives its 400', async () => {
  const chunk = new TextEncoder().encode('x'.repeat(4096));
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let index = 0; index < 8; index++) controller.enqueue(chunk);
      controller.close();
    },
  });
  const response = await fetch(`${server.url}/events`, {
    method: 'POST',
    headers: { 'X-Setcast-Token': server.eventToken! },
    body,
    duplex: 'half',
  } as RequestInit);
  expect(response.status).toBe(400);
  expect((await response.json()).message).toMatch(/^The request body exceeds 16 KiB\./);
});

test('the page routes keep the exact-origin rule and refuse the token', async () => {
  const withToken = await fetch(`${server.url}/events/stream`, {
    method: 'POST',
    headers: { 'X-Setcast-Token': server.eventToken! },
  });
  expect(withToken.status).toBe(403);
  const foreign = await fetch(`${server.url}/events/answer`, {
    method: 'POST',
    headers: { Origin: 'https://example.com', 'X-Setcast-Player': '1' },
    body: '{}',
  });
  expect(foreign.status).toBe(403);
});

test('one window receives; an applied id is a duplicate and a concurrent repeat shares the answer', async () => {
  const first = await FakeWindow.open(server.url);
  await first.receiving();
  const second = await FakeWindow.open(server.url);
  try {
    expect(await second.message(0)).toEqual({ window: second.window, role: 'standby' });
    const count = first.messages.length;
    const sent = { type: 'cue', kind: 'vj:strobe', data: { rate: 8 }, id: 'pad-1' };
    const original = reply(post(sent));
    const repeat = reply(post(sent));
    const delivered = await first.message(count);
    expect(delivered).toEqual({ delivery: expect.any(Number), event: sent });
    expect(
      await first.answer(server.url, (delivered as { delivery: number }).delivery, applied),
    ).toEqual({ received: true });
    expect(await original).toEqual({ status: 200, body: applied });
    expect(await repeat).toEqual({ status: 200, body: applied });
    expect(await reply(post(sent))).toEqual({
      status: 200,
      body: { accepted: true, duplicate: true },
    });
    expect(first.deliveries).toHaveLength(1);
    expect(second.deliveries).toHaveLength(0);
  } finally {
    first.close();
    second.close();
  }
});

test('a refused id is forgotten, so a retry is delivered again', async () => {
  const window = await FakeWindow.open(server.url);
  try {
    await window.receiving();
    const count = window.messages.length;
    const sent = { type: 'credit', title: 'Valley', id: 'credit-1' };
    const refusal: EventOutcome = { accepted: false, reason: 'no-journal', message: 'No journal.' };
    const first = reply(post(sent));
    const delivered = (await window.message(count)) as { delivery: number };
    await window.answer(server.url, delivered.delivery, refusal);
    expect(await first).toEqual({ status: 409, body: refusal });
    const retry = reply(post(sent));
    await window.answer(
      server.url,
      ((await window.message(count + 1)) as { delivery: number }).delivery,
      {
        accepted: true,
        sample: 10,
        journaled: true,
        journalSample: 4,
      },
    );
    expect((await retry).body.journalSample).toBe(4);
  } finally {
    window.close();
  }
});

test('an unanswered event is a 504; its retry reaches the same window, or is unknown after a takeover', async () => {
  const first = await FakeWindow.open(server.url);
  await first.receiving();
  const second = await FakeWindow.open(server.url);
  try {
    await second.message(0);
    const count = first.messages.length;
    const sent = { type: 'cue', kind: 'drop', id: 'drop-1' };
    const timedOut = await reply(post(sent));
    expect(timedOut.status).toBe(504);
    expect(timedOut.body).toEqual({
      accepted: false,
      reason: 'no-answer',
      message:
        'The output window did not answer within 0.15 seconds, so the event may have been applied. Retry with the same id to learn the outcome without applying the event twice.',
    });
    const retry = reply(post(sent));
    const redelivered = (await first.message(count + 1)) as { delivery: number };
    await first.answer(server.url, redelivered.delivery, { accepted: true, duplicate: true });
    expect((await retry).body).toEqual({ accepted: true, duplicate: true });

    const lost = { type: 'cue', kind: 'buildup', id: 'buildup-1' };
    const pending = reply(post(lost));
    await first.message(count + 2);
    first.close();
    const closed = await pending;
    expect(closed.status).toBe(504);
    expect(closed.body.message).toMatch(/^The output window closed before it answered/);
    expect(await second.message(1)).toEqual({ role: 'receiving' });
    expect(await reply(post(lost))).toMatchObject({
      status: 409,
      body: { accepted: false, reason: 'unknown-outcome' },
    });
    expect(second.deliveries).toHaveLength(0);
  } finally {
    first.close();
    second.close();
  }
});

test('a late answer settles an id that received a 504', async () => {
  const window = await FakeWindow.open(server.url);
  try {
    await window.receiving();
    const count = window.messages.length;
    const sent = { type: 'cue', kind: 'rewind', id: 'rewind-1' };
    expect((await reply(post(sent))).status).toBe(504);
    const delivered = (await window.message(count)) as { delivery: number };
    expect(await window.answer(server.url, delivered.delivery, applied)).toEqual({
      received: true,
    });
    expect((await reply(post(sent))).body).toEqual({ accepted: true, duplicate: true });
  } finally {
    window.close();
  }
});

test("a late answer of one delivery never overrides another delivery's outcome", async () => {
  const first = await FakeWindow.open(server.url);
  await first.receiving();
  const second = await FakeWindow.open(server.url);
  try {
    await second.message(0);
    const delivered = async (count: number) =>
      ((await first.message(count)) as { delivery: number }).delivery;

    const refused = { type: 'cue', kind: 'vj:race', id: 'late-refusal' };
    let count = first.messages.length;
    expect((await reply(post(refused))).status).toBe(504);
    const original = await delivered(count);
    expect((await reply(post(refused))).status).toBe(504);
    const refusal: EventOutcome = { accepted: false, reason: 'not-running', message: 'Stopped.' };
    expect(await first.answer(server.url, original, refusal)).toEqual({ received: true });

    const applied = { type: 'cue', kind: 'vj:race', id: 'late-success' };
    count = first.messages.length;
    expect((await reply(post(applied))).status).toBe(504);
    const success = await delivered(count);
    const retry = reply(post(applied));
    await first.message(count + 1);
    await first.answer(server.url, success, { accepted: true, sample: 1, journaled: false });
    expect((await retry).status).toBe(504);
    expect((await reply(post(applied))).body).toEqual({ accepted: true, duplicate: true });

    first.close();
    await second.receiving();
    expect((await reply(post(refused))).body.reason).toBe('unknown-outcome');
    expect(second.deliveries).toHaveLength(0);
  } finally {
    first.close();
    second.close();
  }
});

test('deliveries waiting for an answer are bounded', async () => {
  const window = await FakeWindow.open(server.url);
  try {
    await window.receiving();
    const waiting = Array.from({ length: MAX_DELIVERIES }, (_, index) =>
      post({ type: 'cue', kind: `vj:burst-${index}` }),
    );
    while (window.deliveries.length < MAX_DELIVERIES) await window.message(window.messages.length);
    expect(await reply(post({ type: 'cue', kind: 'vj:overflow' }))).toEqual({
      status: 503,
      body: {
        accepted: false,
        reason: 'busy',
        message: `${MAX_DELIVERIES} events are already waiting for the output window's answer. Wait for their responses, then retry.`,
      },
    });
    for (const message of window.deliveries)
      await window.answer(server.url, (message as { delivery: number }).delivery, applied);
    expect((await Promise.all(waiting)).map((response) => response.status)).toEqual(
      Array(MAX_DELIVERIES).fill(200),
    );
    expect((await reply(post({ type: 'cue', kind: 'vj:after' }))).status).not.toBe(503);
  } finally {
    window.close();
  }
});

test('new ids beyond the memory limit are refused, and every remembered id stays a duplicate', async () => {
  const window = await FakeWindow.open(server.url);
  try {
    await window.receiving();
    let refusal: Awaited<ReturnType<typeof reply>> | null = null;
    for (let index = 0; !refusal; index++) {
      const count = window.messages.length;
      const pending = reply(post({ type: 'cue', kind: 'drop', id: `bulk-${index}` }));
      const settled = await Promise.race([pending, window.message(count).then(() => null)]);
      if (settled) {
        refusal = settled;
        break;
      }
      const delivered = (await window.message(count)) as { delivery: number };
      await window.answer(server.url, delivered.delivery, applied);
      expect((await pending).status).toBe(200);
    }
    expect(refusal).toMatchObject({ status: 503, body: { reason: 'busy' } });
    expect(refusal.body.message).toMatch(/^24 event ids from the last ten minutes/);
    expect((await reply(post({ type: 'cue', kind: 'drop', id: 'bulk-0' }))).body).toEqual({
      accepted: true,
      duplicate: true,
    });
  } finally {
    window.close();
  }
});

test('a player without events answers /events like any unknown path', async () => {
  const plain = await play(project, { projectDir: root, port: 0 });
  try {
    expect(plain.eventToken).toBeUndefined();
    expect((await fetch(`${plain.url}/events`, { method: 'POST', body: '{}' })).status).toBe(405);
    expect((await fetch(`${plain.url}/events/stream`)).status).toBe(404);
  } finally {
    await plain.close();
  }
});
