import { useEffect, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { toSeconds, Timeline, type ResolvedProject } from '@setcast/core';
import {
  FrameProvider,
  RendererProvider,
  resolveFrame,
  Stage,
  type RenderFrame,
  type RendererBindings,
} from '@setcast/core/react';
import { openAnalysis } from '../player/decode.ts';
import { SceneBoundary } from '../player/scene.tsx';
import { assetUrl } from '../player/url.ts';
import { effectsParam, effectsQuery } from '../effect-selection.ts';
import { FrameReadiness } from './readiness.ts';
import type { FrameTimings } from './metrics.ts';
import { ExportVideo } from './video.tsx';

export interface ExportDriver {
  frame(frame: number): Promise<number>;
  timings?: FrameTimings;
  resolved?: RenderFrame;
  windows?: number;
  phase: 'initializing' | 'audio' | 'rendering' | 'assets' | 'ready';
  readiness: FrameReadiness;
  close(): void;
}
declare global {
  interface Window {
    setcastExport?: ExportDriver;
  }
}

export function mountExport(element: HTMLElement) {
  const root = createRoot(element);
  const readiness = new FrameReadiness();
  const initialized = initialize();
  void initialized.catch(() => {});
  const bindings = exportBindings(readiness);
  window.setcastExport = {
    phase: 'initializing',
    readiness,
    async frame(frame) {
      const { project, timeline, analysis } = await initialized;
      window.setcastExport!.phase = 'audio';
      const started = performance.now();
      await analysis.windows.prepare(frame / project.fps);
      const prepared = performance.now();
      const analyzer = analysis.windows.at(frame / project.fps);
      if (!analyzer) throw new Error(`Audio analysis is unavailable at frame ${frame}.`);
      const resolved = resolveFrame({ project, timeline, analyzer, frame });
      const resolvedAt = performance.now();
      window.setcastExport!.phase = 'rendering';
      drawFrame(root, bindings, readiness, resolved);
      repaintScene();
      const committed = performance.now();
      window.setcastExport!.phase = 'assets';
      await readiness.settle(frame);
      window.setcastExport!.resolved = resolved;
      window.setcastExport!.windows = analysis.windows.size;
      window.setcastExport!.phase = 'ready';
      window.setcastExport!.timings = {
        audioMs: prepared - started,
        resolveMs: resolvedAt - prepared,
        commitMs: committed - resolvedAt,
        readinessMs: performance.now() - committed,
      };
      return frame;
    },
    close() {
      root.unmount();
      void initialized.then(({ analysis }) => analysis.dispose()).catch(() => {});
    },
  };
}

async function initialize() {
  const project = await fetchProject();
  if (project.transparent) {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
  }
  const timeline = new Timeline(project.mix);
  const analysis = await openAnalysis(assetUrl(project.audio), toSeconds(project.mix.duration));
  return { project, timeline, analysis };
}

/** The preview passes the effects toggled in it on to its frame page's address. */
async function fetchProject(): Promise<ResolvedProject> {
  const query = effectsQuery(effectsParam(new URLSearchParams(location.search)));
  const response = await fetch(query ? `/project.json?${query}` : '/project.json');
  if (response.ok) return response.json();
  const failure = (await response.json().catch(() => null)) as {
    message?: string;
    hint?: string;
  } | null;
  const message = [failure?.message, failure?.hint].filter(Boolean).join('. ');
  throw new Error(message || `The project did not load (HTTP ${response.status}).`);
}

function ExportFrame({ frame, readiness }: { frame: RenderFrame; readiness: FrameReadiness }) {
  useLayoutEffect(() => {
    readiness.committed = frame.frame;
  });
  useEffect(() => {
    readiness.effected = frame.frame;
  });
  return (
    <FrameProvider frame={frame}>
      <Stage key={frame.composition.project.theme} />
    </FrameProvider>
  );
}

function exportBindings(readiness: FrameReadiness): RendererBindings {
  return {
    name: 'browser-export',
    Img: (props: React.ImgHTMLAttributes<HTMLImageElement>) => <img {...props} />,
    Video: ExportVideo,
    asset: assetUrl,
    hold: readiness.hold,
  };
}

function drawFrame(
  root: Root,
  bindings: RendererBindings,
  readiness: FrameReadiness,
  frame: RenderFrame,
) {
  flushSync(() =>
    root.render(
      <SceneBoundary
        onError={(error) => {
          readiness.error = error instanceof Error ? error : new Error(String(error));
        }}
      >
        <RendererProvider bindings={bindings}>
          <ExportFrame frame={frame} readiness={readiness} />
        </RendererProvider>
      </SceneBoundary>,
    ),
  );
}

/** Discard cached gradient/text paint. Rebuild layout before the stable paint callbacks. */
function repaintScene() {
  const { body } = document;
  const display = body.style.getPropertyValue('display');
  const priority = body.style.getPropertyPriority('display');
  body.style.setProperty('display', 'none', 'important');
  void body.offsetHeight;
  if (display) body.style.setProperty('display', display, priority);
  else body.style.removeProperty('display');
  void body.offsetHeight;
}
