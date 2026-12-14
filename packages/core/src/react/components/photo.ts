import { useLayoutEffect, useRef } from 'react';
import { currentBackground, type Size } from '../../background.ts';
import { lumaOf } from '../../lights.ts';
import { useFrame } from '../frame.tsx';
import { artPlacement, placeCopy, stageView } from './art-copy.ts';
import { useBackgroundArt } from './Background.tsx';
import { context2d, drawFitted, loadImage } from './canvas.ts';
import { usePrepared, type PreparedCache } from './prepared.ts';

interface Photo extends Size {
  src: string;
  settings: readonly number[];
}

/** Sample the fitted image once. Only the light overlay is painted at this reduced resolution. */
export function usePhotoLight<T>(
  cache: PreparedCache<T>,
  { resolution, settings }: { resolution: number; settings: readonly number[] },
  prepare: (luma: Float32Array, size: Size) => T,
  paint: (field: T, pixels: Uint8ClampedArray) => void,
) {
  const { mix, composition } = useFrame();
  const { width, height, project } = composition;
  const art = useBackgroundArt(currentBackground(mix, project.background));
  const scale = Math.min(1, resolution / Math.max(width, height));
  const photo: Photo | null =
    art && !project.transparent
      ? {
          src: art.src,
          width: Math.max(3, Math.round(width * scale)),
          height: Math.max(3, Math.round(height * scale)),
          settings,
        }
      : null;
  const field = usePrepared(
    cache,
    photo,
    ({ src, width, height, settings }) => JSON.stringify([src, width, height, settings]),
    async (request) => prepare(await samplePhoto(request), request),
  );
  const canvas = useRef<HTMLCanvasElement>(null);
  const buffer = useRef<ImageData | null>(null);
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element || !field) return;
    const view = stageView(element, width);
    if (!view) return;
    placeCopy(element, artPlacement(view), 'fill');
    const context = element.getContext('2d');
    if (!context) return;
    if (buffer.current?.width !== element.width || buffer.current.height !== element.height) {
      buffer.current = context.createImageData(element.width, element.height);
      buffer.current.data.fill(255);
    }
    paint(field, buffer.current.data);
    context.putImageData(buffer.current, 0, 0);
  });
  return field && photo ? { ref: canvas, width: photo.width, height: photo.height } : null;
}

async function samplePhoto({ width, height, src }: Photo) {
  const context = context2d(new OffscreenCanvas(width, height));
  context.imageSmoothingQuality = 'high';
  drawFitted(context, await loadImage(src), 'cover', 1);
  return lumaOf(context.getImageData(0, 0, width, height).data, { width, height });
}
