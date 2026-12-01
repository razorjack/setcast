import { expect, test } from 'vite-plus/test';
import { MAX_EVENT_BYTES, readExternalEvent } from './events.ts';

const problem = (body: unknown) => {
  const read = readExternalEvent(body);
  return 'problem' in read ? read.problem : null;
};

test('external events accept cues and credits with an optional id', () => {
  expect(readExternalEvent({ type: 'cue', kind: 'drop' })).toEqual({
    event: { type: 'cue', kind: 'drop' },
  });
  expect(
    readExternalEvent({ type: 'cue', kind: 'vj:strobe', data: { rate: 8 }, id: 'pad-1' }),
  ).toEqual({ event: { type: 'cue', kind: 'vj:strobe', data: { rate: 8 }, id: 'pad-1' } });
  expect(readExternalEvent({ type: 'credit', title: ' Valley ', artist: ' Kemal ' })).toEqual({
    event: { type: 'credit', title: 'Valley', artist: 'Kemal' },
  });
});

test('an invalid event names its field and says what to send', () => {
  expect(problem([1])).toBe(
    'The event must be a JSON object, such as {"type":"cue","kind":"drop"}; received [1].',
  );
  expect(problem({ type: 'note' })).toBe(
    'type: Event type must be cue or credit; received "note". A cue event takes type, kind, data and id; a credit event takes type, title, artist and id.',
  );
  expect(problem({ type: 'cue', kind: 'strobe' })).toMatch(
    /^kind: Cue kind "strobe" is not built in\. .* A kind of your own needs a namespace, as in vj:strobe\.$/,
  );
  expect(problem({ type: 'cue', kind: 'drop', data: 1 })).toBe(
    'data: A drop cue carries no data; received 1. Only namespaced kinds such as vj:strobe carry data; send it without data.',
  );
  expect(problem({ type: 'cue', kind: 'vj:strobe', data: 'x'.repeat(1100) })).toBe(
    'data: Cue data is 1102 bytes of JSON; a cue carries at most 1024. Send a smaller value, such as an id that names a larger setting.',
  );
  expect(problem({ type: 'credit', title: '   ' })).toBe(
    'title: Credit title must be text of 1 to 500 characters after trimming; received "". Send the track title.',
  );
  expect(problem({ type: 'credit', title: 'Valley', artist: 'a'.repeat(501) })).toBe(
    `artist: Credit artist must be text of at most 500 characters; received "${'a'.repeat(24)}…" (501 characters). Send the artist's name, or leave artist out.`,
  );
  expect(problem({ type: 'credit', title: 'Valley', id: 'two words' })).toBe(
    'id: Event id must be 1 to 128 visible ASCII characters without spaces; received "two words". Send a stable id such as a UUID, or leave id out.',
  );
  expect(problem({ type: 'credit', title: 'Valley', id: 'x'.repeat(129) })).toMatch(
    /^id: Event id must be 1 to 128 visible ASCII characters .* \(129 characters\)\./,
  );
  expect(problem({ type: 'cue', kind: 'drop', sample: 4 })).toBe(
    'Event has unknown field "sample". A cue event takes type, kind, data and id; a credit event takes type, title, artist and id.',
  );
});

test('a hidden __proto__ field is refused like any unknown field', () => {
  expect(problem(JSON.parse('{"type":"cue","kind":"drop","__proto__":1}'))).toBe(
    'Event has unknown field "__proto__". A cue event takes type, kind, data and id; a credit event takes type, title, artist and id.',
  );
});

test('deeply nested cue data is refused for its size before any recursive check', () => {
  const depth = 8000;
  const nested = JSON.parse(
    `{"type":"cue","kind":"vj:x","data":${'['.repeat(depth)}${']'.repeat(depth)}}`,
  );
  expect(problem(nested)).toBe(
    'data: Cue data is 16000 bytes of JSON; a cue carries at most 1024. Send a smaller value, such as an id that names a larger setting.',
  );
});

test('a deeply nested value in any field is refused with its field, not a crash', () => {
  const nested = `${'['.repeat(8000)}${']'.repeat(8000)}`;
  for (const field of ['type', 'kind', 'id']) {
    const body = JSON.parse(`{"type":"cue","kind":"drop","${field}":${nested}}`);
    expect(problem(body)).toMatch(new RegExp(`^${field}: .*received a list JSON cannot show\\.`));
  }
  const title = JSON.parse(`{"type":"credit","title":${nested}}`);
  expect(problem(title)).toMatch(
    /^title: Credit title must be text .*received a list JSON cannot show\./,
  );
});

test('the body limit holds the largest valid event written in JSON escapes', () => {
  const escaped = (length: number) => `"${'\\u00e9'.repeat(length)}"`;
  const credit = `{"type":"credit","title":${escaped(500)},"artist":${escaped(500)},"id":"${'x'.repeat(128)}"}`;
  const cue = `{"type":"cue","kind":"vj:${'\\u0061'.repeat(97)}","data":${escaped(511)},"id":"${'x'.repeat(128)}"}`;
  for (const body of [credit, cue]) {
    expect(problem(JSON.parse(body))).toBeNull();
    expect(Buffer.byteLength(body)).toBeLessThan(MAX_EVENT_BYTES / 2);
  }
});
