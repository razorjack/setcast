import { expect, test } from 'vite-plus/test';
import { cueImporter } from './cue.ts';
import { plainImporter } from './plain.ts';

const source = (text: string) => ({
  path: 'tracks.txt',
  bytes: new TextEncoder().encode(text),
  text,
});

const sheet = `
PERFORMER "Some DJ"
TITLE "Sterile Session 01"
FILE "mix.wav" WAVE
  TRACK 01 AUDIO
    TITLE "Stigma"
    PERFORMER "Noisia"
    INDEX 01 00:00:00
  TRACK 02 AUDIO
    TITLE "ID"
    INDEX 00 03:44:00
    INDEX 01 03:45:30
  TRACK 03 AUDIO
    PERFORMER "Phace"
    TITLE "Thick Lips"
    INDEX 01 67:10:00
`;

test('cue sheets: INDEX 01 is the start, frames are 1/75 s, set-level fields are skipped', () => {
  expect(cueImporter.test(source(sheet))).toBe(true);
  expect(plainImporter.test(source(sheet))).toBe(false);
  expect(cueImporter.parse(source(sheet))).toEqual([
    { at: 0, artist: 'Noisia', title: 'Stigma' },
    { at: 225.4, artist: undefined, title: 'ID' },
    { at: 4030, artist: 'Phace', title: 'Thick Lips' },
  ]);
});

test('rejects multi-file timelines instead of treating their local starts as mix times', () => {
  expect(() => cueImporter.parse(source(sheet + '\nFILE "second.wav" WAVE\n'))).toThrow(
    'multiple FILE entries',
  );
});
