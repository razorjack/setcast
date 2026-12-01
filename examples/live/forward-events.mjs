// Forwards events to a running `setcast live`, one per line of standard input: a cue kind
// (drop, vj:strobe) or a JSON event ({"type":"credit","title":"Valley","artist":"Kemal"}).
// Usage: SETCAST_TOKEN=<token> node forward-events.mjs [port]
// It only posts to this computer and follows no redirect, so the token never leaves it.
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';

const endpoint = `http://127.0.0.1:${Number(process.argv[2] ?? 3210)}/events`;
const token = process.env.SETCAST_TOKEN;
if (!token) throw new Error('Set SETCAST_TOKEN to the token that setcast live printed.');

for await (const line of createInterface({ input: process.stdin })) {
  const text = line.trim();
  if (!text) continue;
  const event = text.startsWith('{') ? readJson(text) : { type: 'cue', kind: text };
  if (!event) continue;
  event.id ??= randomUUID();
  process.stdout.write(`${text} -> ${await send(event)}\n`);
}

function readJson(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    console.error(`${text} -> skipped: ${error.message}. Write one JSON event per line.`);
    return null;
  }
}

/** Posts once, and again with the same id while the outcome is unknown or the relay is busy. */
async function send(event) {
  for (let attempt = 1; ; attempt++) {
    const reply = await post(event).catch(() => null);
    const retry = !reply || reply.status === 504 || reply.status === 503;
    if (!retry || attempt === 3) return reply ? `${reply.status} ${reply.body}` : 'no connection';
    await new Promise((wake) => setTimeout(wake, 500));
  }
}

async function post(event) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'X-Setcast-Token': token },
    body: JSON.stringify(event),
    redirect: 'error',
  });
  return { status: response.status, body: await response.text() };
}
