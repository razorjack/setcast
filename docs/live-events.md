# Live events

A process on the same computer can send events to a running `setcast live` session: a cue that
the live stage shows and the journal records, or a track credit for the journal. This is the
place where an adapter for DJ software or hardware, a VJ tool or a show controller connects to
Setcast. Setcast itself ships no such adapter.

An event is one JSON object posted to `POST /events`. What it fires is a
[cue](live-performance.md#cues), exactly as the operator's cue buttons and MIDI pads fire one, and
a replay of the journal turns the cue into an annotation. A credit goes only to the
[session journal](live-input.md#session-journal-and-replay), like **Log track now**.

## Quick start

Start the live session. It prints the address and a token:

```sh
node packages/cli/bin/setcast.js live examples/live
```

```
┌   setcast  live
│
●  Open http://127.0.0.1:3210 in current Chrome, then choose and start your audio input.
│
●  Events: POST http://127.0.0.1:3210/events with this X-Setcast-Token (docs/live-events.md):
│
│  4nT0kXq3m2V9cG8yJ1dP6sR5wZ7aB0eH2fK4lM6nQ8u
```

Open the address in Chrome and press **Start input**. Then, in another terminal, paste the token
that your run printed when asked, and fire a drop:

```sh
printf 'Token: ' && IFS= read -r SETCAST_TOKEN && export SETCAST_TOKEN
curl -s --noproxy '*' http://127.0.0.1:3210/events \
  -H "X-Setcast-Token: $SETCAST_TOKEN" \
  -d '{"type":"cue","kind":"drop","id":"drop-1"}'
```

```json
{"accepted":true,"sample":529664,"journaled":false}
```

`sample` is the capture sample at which the output window received the cue. `journaled` is false
because no journal records. Sending the same request again answers
`{"accepted":true,"duplicate":true}` without firing the cue a second time. Press **Start journal**
in the output window and send a cue with a new id, such as `drop-2`: its response also carries
`journalSample`, the sample in the journal line.

## The token

`setcast live` generates a random token each time it starts and prints it once. Every
`POST /events` must carry it in the `X-Setcast-Token` header; the server compares it in constant
time. The token never reaches the player page, the journal, a saved scene or any URL.

The server listens on 127.0.0.1 only and accepts only `Host: 127.0.0.1` or `localhost`. A request
that has an `Origin` header other than the player's own address is refused even with the token,
so a web page in any browser cannot send events, and a browser cannot add the token header to a
cross-site request without a preflight that the server does not answer. A local process such as
curl sends no `Origin` header; that is the normal case.

The token protects the session from web pages and from processes that do not know it. It does not
protect against another user or process on the same computer that can read the terminal where
`setcast live` runs, its scrollback or a file where you saved the token: anyone who has the token
can fire cues and log credits until the session ends. Restarting `setcast live` makes a new token.

The output window's own routes, the event stream (`POST /events/stream`) and its answers
(`POST /events/answer`), do not take the token. Like Save scene and the journal, they require the
player's exact `Origin` and an `X-Setcast-Player` header, which keeps web pages out but not a
native process: any local process can send those headers, and so can subscribe as an output
window, read the events it is sent and answer them, or write a journal, without the token. The
token keeps such a process from firing events through `POST /events`; it does not separate local
processes from each other. Run `setcast live` on a computer whose other users and programs you
trust.

Send the token straight to 127.0.0.1, never through a proxy: a proxy receives the header. The
`curl` examples pass `--noproxy '*'` because curl honors `http_proxy`. The forwarding script
below uses Node's `fetch`, which takes a proxy only when Node runs with `--use-env-proxy` or
`NODE_USE_ENV_PROXY`; leave both unset for an adapter, or list `127.0.0.1` in `NO_PROXY`.

## Request

```
POST /events HTTP/1.1
Host: 127.0.0.1:3210
X-Setcast-Token: <token>

{"type":"cue","kind":"vj:strobe","data":{"rate":8},"id":"9b1f0c7e"}
```

The body is one JSON object of at most 16 KiB. The `Content-Type` header is not checked. A cue
event:

| Field | Required | Rules |
| --- | --- | --- |
| `type` | yes | `cue` |
| `kind` | yes | `drop`, `breakdown`, `buildup`, `rewind`, `section_end`, or a namespaced kind `<namespace>:<name>` with two nonempty parts and at most 100 characters, whose namespace is not a built-in annotation kind (`vj:strobe` is valid; `drop:x` and `note:x` are not) |
| `data` | no | namespaced kinds only: any JSON of at most 1024 bytes when serialized, with finite numbers and no `__proto__` key |
| `id` | no | 1 to 128 visible ASCII characters without spaces; see [retries](#retries) |

A credit event:

| Field | Required | Rules |
| --- | --- | --- |
| `type` | yes | `credit` |
| `title` | yes | 1 to 500 characters after trimming |
| `artist` | no | at most 500 characters after trimming |
| `id` | no | as for a cue |

Any other field is refused. The server checks the event before any output window sees it, so an
invalid event gets a 400 even when no window is open. The message begins with the field:

```json
{"accepted":false,"reason":"invalid","message":"kind: Cue kind \"strobe\" is not built in. Use drop, breakdown, buildup, rewind, section_end, or a namespaced kind with two nonempty parts, <namespace>:<name>, such as vj:strobe. A kind of your own needs a namespace, as in vj:strobe."}
```

A credit is written to the journal as `{"type":"credit","sample":…,"title":"…","artist":"…"}`,
the line **Log track now** writes, with `artist` empty when the event has none. A replay turns it
into a play. Credits do not appear on the live stage.

## Responses

Every response body is JSON with `accepted`. A refusal also has `reason` and a `message` that
says what is wrong and what to do.

| Status | Body | Meaning |
| --- | --- | --- |
| 200 | `{"accepted":true,"sample":n,"journaled":true,"journalSample":m}` | The output window applied the event and the journal wrote its line. |
| 200 | `{"accepted":true,"sample":n,"journaled":false}` | The output window applied a cue and no journal records. |
| 200 | `{"accepted":true,"sample":n,"journaled":false,"reason":r,"message":…}` | The output window applied a cue; the journal refused or failed its line (`queue-full`, `opening-full`, `capture-changed`, `failed`). The cue stays on stage. |
| 200 | `{"accepted":true,"duplicate":true}` | An event with this `id` was already applied; it was not applied again. |
| 400 | `{"accepted":false,"reason":"invalid","message":…}` | The event is invalid; the message names the field. |
| 403 | `{"accepted":false,"reason":"token" or "origin","message":…}` | The token is missing or wrong, or the request came from a web page. |
| 405 | `{"accepted":false,"reason":"method","message":…}` | The request was not a POST. |
| 409 | `{"accepted":false,"reason":r,"message":…}` | The event was not applied; `reason` says why (table below). |
| 503 | `{"accepted":false,"reason":"busy","message":…}` | 32 events already wait for the output window's answer, the window has stopped reading its event stream, or 10,000 ids are remembered. Nothing was delivered. |
| 504 | `{"accepted":false,"reason":"no-answer","message":…}` | The output window did not answer within 2 seconds, or closed first. The event may have been applied. |

`sample` is the capture sample of the event's arrival, counted from the start of capture; it
exists with or without a journal. A journal line counts from the journal's `originSample`, so
`sample` equals `journalSample` plus the `originSample` in the journal's header.

### Reasons

| Reason | Status | Event | What it means and what to do |
| --- | --- | --- | --- |
| `invalid` | 400 | both | The body is not JSON, exceeds 16 KiB, or breaks a field rule. Fix the field the message names. |
| `token` | 403 | both | `X-Setcast-Token` is missing or does not match. Send the token this run of `setcast live` printed. |
| `origin` | 403 | both | The request has an `Origin` header other than the player's. Send from a local process, not a web page. |
| `method` | 405 | both | Use `POST`. |
| `no-window` | 409 | both | No output window is open. Open the printed address in Chrome. |
| `not-running` | 409 | both | Capture is not running. Press **Start input**. The operator sees a notice. |
| `kind-limit` | 409 | cue | The session already holds 256 cue kinds. Reuse kinds. |
| `cue-limit` | 409 | cue | The session already holds 4096 cues. Wait for older cues to leave the 68-second window. |
| `no-journal` | 409 | credit | No journal records, or it is still opening. Press **Start journal** and wait for **Recording events**. |
| `queue-full` | 409 for a credit, 200 for a cue | both | 32 journal writes were pending; the journal stopped. Start a new journal once the writes finish. |
| `opening-full` | 200 | cue | The journal was opening and already held 12 cues. Fire cues after it shows **Recording events**. |
| `capture-changed` | 409 for a credit, 200 for a cue | both | Capture restarted after the journal started, so the journal belongs to the old capture. Start a new journal. |
| `failed` | 409 for a credit, 200 for a cue | both | The journal could not write the line and stopped. Check that the project directory is writable and has free space, then start a new journal. If only the server's acknowledgment was lost, the line may be in the stopped journal; check it before you send the credit again. |
| `unknown-outcome` | 409 | both | A retry of an `id` whose delivery went unanswered by a window that has since closed. See [retries](#retries). |
| `busy` | 503 | both | 32 events already wait for an answer, the output window left 1 MiB of its event stream unread, or an event with a new `id` arrived while 10,000 ids from the last ten minutes are remembered. Wait for the responses, reload a window that hangs, or wait for older ids to expire, and retry. |
| `no-answer` | 504 | both | No answer within 2 seconds, or the window closed first. Retry with the same `id`. |

Every refusal from the output window (`not-running`, the limits, `no-journal` and the journal
reasons) also leaves a notice there, because the operator can fix it. A second output window
shows a notice too. Accepted events leave none. The notice area shows one
message at a time, so a burst of refused events replaces it rather than stacking.

## When an event takes effect

The output window stamps an event with the capture sample at which it receives it, on the same
clock as the operator's cue buttons. Setcast does not reconstruct when the event happened at its
source and has no field for a source time: the journal records what the audience saw, and the
replay reproduces it. An adapter that wants a cue on a beat sends it on the beat.

A cue changes the session at once, but the stage shows it on the first frame that reaches its
sample. Frames trail capture by the analysis lookahead of 1025 samples (about 21 ms at 48 kHz) and
the input's visual delay, so a 200 can arrive before the cue is visible, by half a second with a
visual delay of 0.5 seconds.

The output window answers after the journal has confirmed or refused the line. A cue that arrives
while the journal opens waits for the journal, and a slow disk delays an append, so an applied
event can still receive a 504. Starting a journal clears the cues on stage, and a capture restart
clears them too, for cues from every source.

## The output window

One output window receives events: the first one that opens. A second output window shows a
notice that another window receives events, and takes over when the first one closes or reloads.
At most four windows can wait. A reload is a new window. The operator popup belongs to its output
window and never receives events itself.

The server learns that a window closed when the window's event stream closes. Chrome closes it at
once when a window closes or reloads, so its unanswered events get a 504 within milliseconds. A
window whose page hangs keeps its stream open; its events get a 504 after 2 seconds.

When its stream ends while the window stays open, for example because `setcast live` restarted,
the window shows a notice and subscribes again, after 1 second and then after doubling waits of up
to 10 seconds. The server counts the new subscription as a new window, so an event left without
an answer before the loss gets `unknown-outcome` on retry. Events posted while no window is
subscribed get `no-window`.

## Retries

Give each event an `id` and retry it with the same `id` after a 504, a 503 or a lost connection.

- The output window remembers the ids it applied for ten minutes from the moment each outcome
  settled, and answers a repeat as a duplicate without applying it. An id still being applied,
  such as a cue that waits for the journal, is held until its outcome is known. The server
  remembers each applied id for ten minutes too and answers a repeat itself, without forwarding
  it.
- A request whose `id` is still being delivered receives the response of the first request.
- An event that was refused (409) is forgotten, so a retry is a new attempt: a cue refused because
  capture was not running applies once capture runs.
- After a 504 the outcome is unknown. A retry with the same `id` is forwarded again while the same
  output window is connected, and that window's memory prevents a second application. If the
  window answers late, within 30 seconds, the server records the outcome and answers later retries
  from it. An application is final; a late refusal only clears the unknown outcome that its own
  delivery left, never one that a later retry left. If the window closed and no other window has learned the outcome, the server answers
  `unknown-outcome` and does not forward, because the new window cannot know whether the first
  applied the event. Send the event with a new `id` if it should apply regardless.
- An event without an `id` cannot be retried safely: a retry after a 504 may apply it twice.

The server holds at most 10,000 ids, counting those being delivered, and never forgets one before
its ten minutes have passed. An event with a new `id` that would exceed the limit gets a 503 and
is not delivered; its retry succeeds once older ids expire. Events without an `id` are not
limited. Ten minutes are measured on a monotonic clock, so a change of the computer's clock does
not shorten them.

At most 32 events wait for the output window's answer at once, counting events that already
received a 504 and may still be answered late for up to 30 seconds. Further events get a 503
without being delivered. Events are delivered to the window in the order their requests complete,
each with its own answer, so an adapter may post concurrently.

## A forwarding script

[`examples/live/forward-events.mjs`](../examples/live/forward-events.mjs) forwards events from
standard input, one per line: a cue kind, or a JSON event. It gives each event an id and retries
it with that id after a 503, a 504 or a lost connection. It posts only to 127.0.0.1, on the port
given as its argument (3210 by default), and follows no redirect, so the token stays on this
computer.

```js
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
```

With the session from the quick start and the journal recording:

```sh
printf '%s\n' drop vj:strobe '{"type":"credit","title":"Valley","artist":"Kemal"}' \
  | node examples/live/forward-events.mjs
```

```
drop -> 200 {"accepted":true,"sample":884992,"journaled":true,"journalSample":93184}
vj:strobe -> 200 {"accepted":true,"sample":886016,"journaled":true,"journalSample":94208}
{"type":"credit","title":"Valley","artist":"Kemal"} -> 200 {"accepted":true,"sample":887040,"journaled":true,"journalSample":95232}
```

That journal's header has `"originSample":791808`, and its lines are:

```json
{"type":"cue","sample":93184,"kind":"drop"}
{"type":"cue","sample":94208,"kind":"vj:strobe"}
{"type":"credit","sample":95232,"title":"Valley","artist":"Kemal"}
```

Replace the input with your source: a tail of a DJ application's history file, a MIDI or OSC
listener, or a show controller.

## Limits

| Limit | Value |
| --- | --- |
| Request body | 16 KiB |
| `id` | 1 to 128 visible ASCII characters |
| Cue kind | 100 characters |
| Cue data | 1024 bytes of JSON |
| Credit title and artist | 500 characters each |
| Answer wait | 2 seconds |
| Late answer | 30 seconds after delivery |
| Events waiting for an answer | 32 |
| Unread event stream in the output window | 1 MiB |
| Remembered ids | 10 minutes, at most 10,000 at the server (new ids beyond it get a 503) |
| Waiting output windows | 4 |
| Cue kinds and cues per session | 256 kinds, 4096 cues ([cues](live-performance.md#cues)) |

`POST /events` exists only on the server `setcast live` starts. `setcast play`, `setcast preview`
and export servers answer it like any other unknown path.

## Verification

```sh
node packages/renderer-browser/bench/events.ts
```

The browser check posts a burst of cues before capture runs and confirms that each is refused and
the operator sees one notice. With capture running and no journal, it confirms a cue applies and
drives a `since:drop` route on the stage while a credit is refused. It starts a journal a second
into capture, posts a cue with data, a credit and a repeat of the cue's `id`, and confirms the
journal holds one cue and one credit at the `journalSample`s the responses reported, each equal to
`sample` minus the header's `originSample`. It holds 32 journal writes to fill the queue, and
fails one append, for a cue and for a credit each. It opens a second output window and confirms
only the first receives events; it closes the first after it applied an event and before its
answer arrived, then makes the second window busy and closes it before it could apply one. Both
events get a 504, and each retry gets `unknown-outcome` once the next window has taken over.
Unit tests in `packages/core/src/live/events.test.ts` and
`packages/renderer-browser/src/events.test.ts` cover the event schema, the token and origin
checks, the id memory and its limits, and the server's delivery rules.
