import type { CSSProperties } from 'react';
import { hash, randomInt } from '../../effect-random.ts';
import { useHoldUntil } from '../renderer.tsx';

/** Tile side in pixels; tiles repeat, so the pattern has no visible seam. */
export const TILE_SIZE = 256;

const tiles = new Map<string, string>();

/**
 * A tile as a PNG data URL, drawn once per document from integer hashes into exact pixels, so
 * every render tab composes the same image. `shade(x, y)` returns red, green, blue and alpha, 0..255.
 */
function tile(key: string, shade: (x: number, y: number) => readonly number[]): string {
  const cached = tiles.get(key);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = TILE_SIZE;
  canvas.height = TILE_SIZE;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(TILE_SIZE, TILE_SIZE);
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) image.data.set(shade(x, y), (y * TILE_SIZE + x) * 4);
  }
  context.putImageData(image, 0, 0);
  const url = canvas.toDataURL('image/png');
  tiles.set(key, url);
  return url;
}

/**
 * White with soft clumps of alpha, for a grain mask: smooth noise on a 2-pixel lattice rather than
 * independent pixels, which looks like emulsion and leaves the encoder far fewer fine details.
 * `cover` is the share of the tile the clumps cover.
 */
export function grainMask(salt: number, cover: number): string {
  const cells = TILE_SIZE / 2;
  return tile(`grain-${salt}-${cover}`, (x, y) => {
    const level = latticeNoise(salt, x / 2, y / 2, cells);
    const alpha = Math.max(0, (level - (1 - cover)) / cover);
    return [255, 255, 255, Math.round(alpha * 255)];
  });
}

/** Grey noise with full alpha, such as television snow: `salt` picks the pattern. */
export function noiseImage(salt: number): string {
  return tile(`snow-${salt}`, (x, y) => {
    const level = hash(salt, x, y) & 0xff;
    return [level, level, level, 255];
  });
}

/**
 * Soft, tiling value noise in several octaves, white with the density in alpha, for smoke. Each
 * octave's lattice divides the tile, so the noise wraps without a seam.
 */
export function smokeMask(salt: number): string {
  return tile(`smoke-${salt}`, (x, y) => {
    let density = 0;
    let weight = 0.5;
    for (let octave = 0, cells = 3; octave < 4; octave++, cells *= 2) {
      density +=
        weight *
        latticeNoise(salt + octave, (x / TILE_SIZE) * cells, (y / TILE_SIZE) * cells, cells);
      weight /= 2;
    }
    const alpha = smoothstep(0.25, 0.85, density / 0.9375);
    return [255, 255, 255, Math.round(alpha * 255)];
  });
}

/** Smoothly interpolated hashed values on a lattice that wraps every `cells` cells. */
function latticeNoise(salt: number, x: number, y: number, cells: number): number {
  const left = Math.floor(x);
  const top = Math.floor(y);
  const across = smoothstep(0, 1, x - left);
  const down = smoothstep(0, 1, y - top);
  const corner = (column: number, row: number) =>
    (hash(salt, column % cells, row % cells) & 0xffff) / 0xffff;
  const upper = corner(left, top) + (corner(left + 1, top) - corner(left, top)) * across;
  const lower =
    corner(left, top + 1) + (corner(left + 1, top + 1) - corner(left, top + 1)) * across;
  return upper + (lower - upper) * down;
}

function smoothstep(low: number, high: number, value: number): number {
  const amount = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return amount * amount * (3 - 2 * amount);
}

/** Holds the frame until an effect's tiles have loaded, so no captured frame misses them. */
export function useTiles(name: string, ...urls: string[]): void {
  useHoldUntil(`effect textures: ${name}`, () => Promise.all(urls.map(preload)), urls.join(' '));
}

function preload(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve();
    image.onerror = () =>
      reject(new Error(`An effect texture failed to load: ${url.slice(0, 40)}…`));
    image.src = url;
  });
}

/**
 * A tile as a background of `width` by `height` pixels, at a whole-pixel place picked by `slot`
 * and `salt`, so noise moves to a new place each slot without any state.
 */
export function tiledNoise(
  url: string,
  { width, height, slot, salt }: { width: number; height: number; slot: number; salt: number },
): CSSProperties {
  return {
    backgroundImage: `url(${url})`,
    backgroundSize: `${width}px ${height}px`,
    backgroundPosition: `${randomInt(0, width - 1, salt, slot, 1)}px ${randomInt(0, height - 1, salt, slot, 2)}px`,
  };
}
