import { expect, test } from 'vite-plus/test';
import { SetcastError } from '../errors.ts';
import { importPlays, recognizes, type Importer } from './importer.ts';

const source = { path: 'history.txt', bytes: new Uint8Array(), text: '' };
const importer = (parse: Importer['parse'], test: Importer['test'] = () => true) => ({
  importer: { name: 'history', test, parse },
  package: 'setcast-import-history',
});

test('importPlays returns valid rows unchanged', () => {
  const rows = [
    { at: 0, title: 'Stigma', artist: 'Noisia' },
    { at: 1.5, title: 'ID', label: 'X' },
  ];
  expect(
    importPlays(
      importer(() => rows),
      source,
    ),
  ).toEqual(rows);
});

test('importPlays names the importer, its package, the row and the field of an invalid row', () => {
  expect(() =>
    importPlays(
      importer(() => [{ at: -1, title: 'B' }]),
      source,
    ),
  ).toThrow(TypeError);
  expect(() =>
    importPlays(
      importer(() => [{ at: -1, title: 'B' }]),
      source,
    ),
  ).toThrow(
    new TypeError(
      'Importer "history" from setcast-import-history returned an invalid row for history.txt: row 0, field at: at must be at least 0; received -1. parse must return a list of rows { at, title, artist?, label? }, with at in seconds from the start of the mix (see docs/plugins.md#importers).',
    ),
  );
  const cases: [unknown, string][] = [
    [
      [
        { at: 0, title: 'A' },
        { at: -1, title: 'B' },
      ],
      'row 1, field at: at must be at least 0; received -1.',
    ],
    [
      [{ at: Infinity, title: 'A' }],
      'row 0, field at: at must be a finite number of seconds; received Infinity.',
    ],
    [
      [{ at: NaN, title: 'A' }],
      'row 0, field at: at must be a finite number of seconds; received NaN.',
    ],
    [
      [{ at: '0:00', title: 'A' }],
      'row 0, field at: at must be a finite number of seconds; received "0:00".',
    ],
    [[{ at: 0, title: '' }], 'row 0, field title: title must be nonempty text; received "".'],
    [[{ at: 0 }], 'row 0, field title: title must be nonempty text; received undefined.'],
    [[{ at: 0, title: 'A', artist: 7 }], 'row 0, field artist: artist must be text; received 7.'],
    [
      [{ at: 0, title: 'A', deck: 'A' }],
      'row 0: unknown key "deck" (received "A"). A row takes: at, title, artist, label.',
    ],
    [['0:00 A'], 'row 0: a row must be an object'],
    [
      [{ at: 1n, title: 'A' }],
      'row 0, field at: at must be a finite number of seconds; received 1n.',
    ],
  ];
  for (const [rows, message] of cases)
    expect(() =>
      importPlays(
        importer(() => rows as never),
        source,
      ),
    ).toThrow(
      `Importer "history" from setcast-import-history returned an invalid row for history.txt: ${message}`,
    );
  expect(() =>
    importPlays(
      importer(() => 'rows' as never),
      source,
    ),
  ).toThrow(
    'Importer "history" from setcast-import-history returned an invalid result for history.txt: expected a list of rows; received "rows".',
  );
});

test("a package importer's failure names the importer, package and file and keeps the cause", () => {
  const cause = new TypeError('text.split is not a function');
  const failing = importer(() => {
    throw cause;
  });
  let error: unknown;
  try {
    importPlays(failing, source);
  } catch (thrown) {
    error = thrown;
  }
  expect(error).toBeInstanceOf(SetcastError);
  expect(error).toMatchObject({
    message:
      'Importer "history" from setcast-import-history failed on history.txt: text.split is not a function',
    cause,
  });
  const sniffing = importer(
    () => [],
    () => {
      throw new Error('bad sniff');
    },
  );
  expect(() => recognizes(sniffing, source)).toThrow(
    'Importer "history" from setcast-import-history failed on history.txt: bad sniff',
  );
});

test("a SetcastError and a built-in's failure pass through unchanged", () => {
  const own = new SetcastError('Unsupported history version 3', 'Export version 2.');
  expect(() =>
    importPlays(
      importer(() => {
        throw own;
      }),
      source,
    ),
  ).toThrow(own);
  const builtIn = new RangeError('broken');
  expect(() =>
    importPlays(
      {
        importer: {
          name: 'plain',
          test: () => true,
          parse: () => {
            throw builtIn;
          },
        },
        package: null,
      },
      source,
    ),
  ).toThrow(builtIn);
});

test('recognizes requires test to return a boolean', () => {
  expect(
    recognizes(
      importer(
        () => [],
        () => false,
      ),
      source,
    ),
  ).toBe(false);
  const sniffing = importer(
    () => [],
    () => 'yes' as never,
  );
  expect(() => recognizes(sniffing, source)).toThrow(
    new TypeError(
      'Importer "history" from setcast-import-history returned "yes" from test for history.txt; test must return true or false.',
    ),
  );
});

test('an invalid result that JSON cannot show still names what it is', () => {
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  expect(() =>
    importPlays(
      importer(() => circular as never),
      source,
    ),
  ).toThrow(
    'returned an invalid result for history.txt: expected a list of rows; received an object JSON cannot show.',
  );
  expect(() =>
    importPlays(
      importer(() => [{ at: 0, title: 'A', extra: { big: 2n } }]),
      source,
    ),
  ).toThrow('unknown key "extra" (received {"big":"2n"}).');
});

test('a package importer that throws a value without a string form keeps importer, file and cause', () => {
  const thrown = Object.create(null);
  const failing = importer(() => {
    throw thrown;
  });
  expect(() => importPlays(failing, source)).toThrow(
    expect.objectContaining({
      message: 'Importer "history" from setcast-import-history failed on history.txt: {}',
      cause: thrown,
    }),
  );
});
