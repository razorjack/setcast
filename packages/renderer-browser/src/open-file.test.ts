import { expect, test, vi } from 'vite-plus/test';
import { openRegularFile } from './open-file.ts';

const files = vi.hoisted(() => ({ lstat: vi.fn(), open: vi.fn() }));
vi.mock('node:fs', () => ({ constants: { O_RDONLY: 0 } }));
vi.mock('node:fs/promises', () => files);

test('without O_NOFOLLOW a link is rejected before opening its target', async () => {
  files.lstat.mockResolvedValueOnce({ isFile: () => false });
  await expect(openRegularFile('session.jsonl')).rejects.toMatchObject({
    message: expect.stringContaining('session.jsonl'),
    hint: expect.stringContaining('instead of a link'),
  });
  expect(files.open).not.toHaveBeenCalled();
});

test('without O_NOFOLLOW a replacement between lookup and open closes the handle', async () => {
  const close = vi.fn();
  files.lstat.mockResolvedValueOnce({ isFile: () => true, dev: 1n, ino: 2n });
  files.open.mockResolvedValueOnce({ stat: async () => ({ dev: 1n, ino: 3n }), close });
  await expect(openRegularFile('index.json')).rejects.toThrow('index.json');
  expect(close).toHaveBeenCalledOnce();
});
