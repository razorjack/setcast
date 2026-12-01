import assert from 'node:assert/strict';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { readSession, type SessionEvent } from '@setcast/core';
import { loadLiveProject } from '@setcast/core/node';
import type { Page, Request, Route } from 'playwright';
import { themes } from '../../themes/src/index.ts';
import { play } from '../src/index.ts';
import { launchLiveBrowser, writeFixture } from './live-harness.ts';

interface Reply {
  status: number;
  body: Record<string, unknown>;
}

const out = resolve('examples/demo/out/events-check');
await mkdir(out, { recursive: true });
const root = await writeFixture('events', {
  'live.yaml': JSON.stringify({
    title: 'Event fixture',
    output: { width: 960, height: 540, fps: 30 },
    modulation: [{ source: 'since:drop', target: 'flash', window: 30 }],
  }),
});
const { project } = await loadLiveProject(root, { themes });
const server = await play(project, { projectDir: root, port: 0, events: true });
const browser = await launchLiveBrowser({ autoplay: true });
const errors: string[] = [];
const output = await openWindow();
let journalWrites = 0;
const isJournalWrite = (url: string) => /\/journal\/(start|append|scene)$/.test(url);
output.on('request', (request) => {
  if (isJournalWrite(request.url())) journalWrites++;
});
const settle = (request: Request) => {
  if (isJournalWrite(request.url())) journalWrites--;
};
output.on('requestfinished', settle);
output.on('requestfailed', settle);
try {
  await refusalsShareOneNotice();
  await startInput(output);
  await withoutJournal();
  await journaledEvents();
  await fullQueue();
  await failedAppend();
  await secondWindowWaits();
  process.stdout.write(
    'Events: PASS (token, one notice, samples, no journal, duplicates, full queue, failed append, two windows, takeover)\n',
  );
} catch (error) {
  for (const page of browser.contexts().flatMap((context) => context.pages())) {
    await page.screenshot({ path: join(out, `failure-${page.url().length}.png`) }).catch(() => {});
  }
  await writeFile(join(out, 'failure.txt'), `${String(error)}\n`);
  throw error;
} finally {
  await browser.close();
  await server.close();
  await rm(root, { recursive: true, force: true });
}
assert.deepEqual(errors, []);

async function openWindow() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(server.url);
  await page.locator('main.sc-live').waitFor();
  return page;
}

async function post(body: unknown, token = server.eventToken!): Promise<Reply> {
  const response = await fetch(`${server.url}/events`, {
    method: 'POST',
    headers: { 'X-Setcast-Token': token },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Reply['body'] };
}

/**
 * Before capture runs every cue is refused, and the operator sees one notice however many
 * arrive; a post without the token never reaches the window.
 */
async function refusalsShareOneNotice() {
  await waitForReceiver();
  assert.equal((await post({ type: 'cue', kind: 'drop' }, 'wrong')).status, 403);
  const replies = await Promise.all(
    Array.from({ length: 20 }, (_, index) => post({ type: 'cue', kind: `vj:early-${index}` })),
  );
  assert(replies.every((reply) => reply.status === 409 && reply.body.reason === 'not-running'));
  await output
    .getByRole('alert')
    .filter({ hasText: 'was refused: capture is not running' })
    .waitFor();
  assert.equal(await output.getByRole('alert').count(), 1);
}

/** The server answers no-window until the page has subscribed. */
async function waitForReceiver() {
  for (let attempt = 0; attempt < 100; attempt++) {
    const reply = await post({ type: 'cue', kind: 'drop' });
    if (reply.body.reason !== 'no-window') return;
    await output.waitForTimeout(50);
  }
  throw new Error('The output window never subscribed to the event stream.');
}

async function startInput(page: Page) {
  await page.getByRole('button', { name: 'Start input', exact: true }).click();
  await page.locator('main[data-capture=running]').waitFor();
}

/** A cue applies and drives the stage without a journal; a credit has nowhere to go. */
async function withoutJournal() {
  const cue = await post({ type: 'cue', kind: 'drop' });
  assert.equal(cue.status, 200);
  assert.equal(cue.body.journaled, false);
  assert(Number(cue.body.sample) > 0);
  await output.waitForFunction(() => {
    const stage = document.querySelector<HTMLElement>('.sc-live-scene[data-ready="true"] .setcast');
    return Number(stage?.style.getPropertyValue('--mod-flash')) > 0.9;
  });
  const credit = await post({ type: 'credit', title: 'Valley', artist: 'Kemal' });
  assert.equal(credit.status, 409);
  assert.equal(credit.body.reason, 'no-journal');
  await output.getByRole('alert').filter({ hasText: 'no session journal records' }).waitFor();
}

/**
 * Started a second into capture, the journal holds each event at the `journalSample` its response
 * reported, which is `sample` minus the header's origin; a repeated id is applied once.
 */
async function journaledEvents() {
  await output.waitForTimeout(1000);
  await startJournal();
  const cue = await post({ type: 'cue', kind: 'vj:strobe', data: { rate: 8 }, id: 'cue-1' });
  const credit = await post({ type: 'credit', title: ' Valley ', artist: 'Kemal', id: 'credit-1' });
  assert.deepEqual(await post({ type: 'cue', kind: 'vj:strobe', id: 'cue-1' }), {
    status: 200,
    body: { accepted: true, duplicate: true },
  });
  for (const reply of [cue, credit]) {
    assert.equal(reply.status, 200);
    assert.equal(reply.body.journaled, true);
  }
  const { header, events } = await finishJournal();
  assert(header.originSample > 0, 'The journal started at capture sample zero');
  const strobes = events.filter((event) => event.type === 'cue' && event.kind === 'vj:strobe');
  assert.deepEqual(strobes, [
    { type: 'cue', sample: cue.body.journalSample, kind: 'vj:strobe', data: { rate: 8 } },
  ]);
  const credits = events.filter((event) => event.type === 'credit');
  assert.deepEqual(credits, [
    { type: 'credit', sample: credit.body.journalSample, title: 'Valley', artist: 'Kemal' },
  ]);
  for (const reply of [cue, credit])
    assert.equal(reply.body.sample, Number(reply.body.journalSample) + header.originSample);
}

/** With 32 cue writes held, a cue applies without its line and a credit is refused. */
async function fullQueue() {
  for (const event of [
    { type: 'cue', kind: 'buildup' },
    { type: 'credit', title: 'Overflow' },
  ]) {
    await startJournal();
    const held = await holdAppends('cue');
    await output.evaluate(() => {
      const drop = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.textContent === 'drop',
      )!;
      for (let index = 0; index < 32; index++) drop.click();
    });
    const reply = await post(event);
    if (event.type === 'cue') {
      assert.equal(reply.status, 200);
      assert.deepEqual([reply.body.journaled, reply.body.reason], [false, 'queue-full']);
    } else assert.deepEqual([reply.status, reply.body.reason], [409, 'queue-full']);
    await held.release();
  }
}

/** A failed write leaves the cue on stage without its line and refuses the credit. */
async function failedAppend() {
  for (const event of [
    { type: 'cue', kind: 'rewind' },
    { type: 'credit', title: 'Unwritten' },
  ]) {
    await startJournal();
    await output.route('**/journal/append', (route) =>
      appendType(route) === event.type
        ? route.fulfill({ status: 400, json: { message: 'Simulated disk failure.' } })
        : route.continue(),
    );
    const reply = await post(event);
    await output.unroute('**/journal/append');
    if (event.type === 'cue') {
      assert.equal(reply.status, 200);
      assert.deepEqual([reply.body.journaled, reply.body.reason], [false, 'failed']);
    } else assert.deepEqual([reply.status, reply.body.reason], [409, 'failed']);
    assert.match(String(reply.body.message), /Simulated disk failure/);
    await journalIdle();
  }
}

/**
 * A second window waits while the first receives. Closing the receiving window after it applied
 * an event and before it answered, or before it applied one, gives a 504, and once the next window
 * has taken over the retry's outcome is unknown.
 */
async function secondWindowWaits() {
  const second = await openWindow();
  await second.getByRole('alert').filter({ hasText: 'Another output window receives' }).waitFor();
  const applied = await post({ type: 'cue', kind: 'breakdown' });
  assert.equal(applied.status, 200, 'The first window, whose capture runs, applies the event');
  assert.equal(await output.locator('main').getAttribute('data-dropped'), '0');

  const answers: Route[] = [];
  await output.route('**/events/answer', (route) => void answers.push(route));
  const lostApplied = post({ type: 'cue', kind: 'vj:lost', id: 'lost-applied' });
  while (answers.length === 0) await output.waitForTimeout(20);
  assert.equal(JSON.parse(answers[0]!.request().postData()!).outcome.accepted, true);
  await output.close();
  await expectClosed(lostApplied);
  await second.getByRole('alert').filter({ hasText: 'now receives external events' }).waitFor();
  await expectUnknown('lost-applied');

  const third = await openWindow();
  await third.getByRole('alert').filter({ hasText: 'Another output window receives' }).waitFor();
  await second.evaluate(() => {
    setTimeout(() => {
      const end = performance.now() + 3000;
      while (performance.now() < end);
    });
  });
  await new Promise((wake) => setTimeout(wake, 100));
  const lostUnapplied = post({ type: 'cue', kind: 'vj:lost', id: 'lost-unapplied' });
  await new Promise((wake) => setTimeout(wake, 300));
  await second.close({ runBeforeUnload: false });
  await expectClosed(lostUnapplied);
  await third.getByRole('alert').filter({ hasText: 'now receives external events' }).waitFor();
  await expectUnknown('lost-unapplied');
}

async function expectClosed(pending: Promise<Reply>) {
  const reply = await pending;
  assert.equal(reply.status, 504);
  assert.match(String(reply.body.message), /^The output window closed before it answered/);
}

async function expectUnknown(id: string) {
  const retry = await post({ type: 'cue', kind: 'vj:lost', id });
  assert.deepEqual([retry.status, retry.body.reason], [409, 'unknown-outcome']);
}

async function startJournal() {
  const details = output.locator('.sc-live-journal');
  if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open)))
    await details.locator('summary').click();
  const start = output.getByRole('button', { name: 'Start journal', exact: true });
  await output.waitForFunction(
    () =>
      ![...document.querySelectorAll<HTMLButtonElement>('.sc-live-journal button')].find(
        (button) => button.textContent === 'Start journal',
      )?.disabled,
  );
  await start.click();
  await output.getByRole('button', { name: 'Finish journal', exact: true }).waitFor();
  await journalIdle();
}

async function finishJournal(): Promise<{
  header: ReturnType<typeof readSession>['header'];
  events: SessionEvent[];
}> {
  await output.getByRole('button', { name: 'Finish journal', exact: true }).click();
  const saved = await output
    .locator('.sc-live-journal p')
    .filter({ hasText: 'Saved to ' })
    .innerText();
  await journalIdle();
  return readSession(await readFile(join(root, saved.replace('Saved to ', '')), 'utf8'));
}

/** Waits until no journal write is in flight, so the queue holds only what a check adds. */
async function journalIdle() {
  while (journalWrites > 0) await output.waitForTimeout(20);
  await output.waitForTimeout(100);
}

/** Holds the journal's writes of one event type until `release`. */
async function holdAppends(type: string) {
  const held: Route[] = [];
  await output.route('**/journal/append', (route) => {
    if (appendType(route) === type) held.push(route);
    else void route.continue();
  });
  return {
    release: async () => {
      await Promise.all(held.map((route) => route.continue()));
      await output.unroute('**/journal/append');
      await journalIdle();
    },
  };
}

function appendType(route: Route): string {
  return JSON.parse(route.request().postData() ?? '{}').event?.type;
}
