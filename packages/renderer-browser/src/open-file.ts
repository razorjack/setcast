import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { SetcastError } from '@setcast/core';

/** Open an existing file for reading or journal append, without following a final link. */
export async function openRegularFile(file: string, flags = constants.O_RDONLY) {
  if (constants.O_NOFOLLOW !== undefined) return open(file, flags | constants.O_NOFOLLOW);

  // Windows lacks O_NOFOLLOW. Check the directory entry, then verify the opened
  // handle still names that file before reading or appending any bytes.
  const entry = await lstat(file, { bigint: true });
  if (!entry.isFile()) throw unexpectedFile(file);
  const handle = await open(file, flags);
  try {
    const opened = await handle.stat({ bigint: true });
    if (opened.dev !== entry.dev || opened.ino !== entry.ino) throw unexpectedFile(file);
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

function unexpectedFile(file: string) {
  return new SetcastError(
    `Expected a regular file that stays in place while opening ${file}.`,
    'Use a file instead of a link or directory and stop other writers before retrying.',
    { exitCode: 1 },
  );
}
