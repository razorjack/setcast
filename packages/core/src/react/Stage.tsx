import { useLayoutEffect, useMemo, useRef, type CSSProperties, type RefObject } from 'react';
import { modulationVars } from '../modulation.ts';
import {
  artBehind,
  backgroundKind,
  backgroundVars,
  currentBackground,
  type ArtGrid,
  type FrameArea,
} from '../background.ts';
import { showsIdentity } from '../branding.ts';
import type { ResolvedProject } from '../project.ts';
import { beatVars, stageData, stageVars, travelVars } from '../stage.ts';
import { Background, useBackgroundArt, type BackgroundArt } from './components/Background.tsx';
import { Branding } from './components/Branding.tsx';
import { Header } from './components/Header.tsx';
import { NowPlaying } from './components/NowPlaying.tsx';
import { Tracklist } from './components/Tracklist.tsx';
import { UpNext } from './components/UpNext.tsx';
import { useFrame, type RenderFrame } from './frame.tsx';
import { useFontsReady } from './renderer.tsx';
import { resolveVisualizer, visualizers as visualizerRegistry } from './visualizers.ts';
import {
  artFilterVar,
  effectFilters,
  EffectFilterDefinitions,
  EffectLayersOf,
  filterChain,
  effects as effectRegistry,
  useActiveEffects,
  type ActiveEffect,
  type EffectFilter,
} from './effects.tsx';

/**
 * The whole scene: theme CSS, background, visualizers, header, now-playing panel, either the
 * tracklist or up next, branding and effects. The effects' frame filter sits on a wrapper outside
 * the theme's `.setcast` element, so it changes no containing block or selector match.
 */
export function Stage() {
  const frame = useFrame();
  const { composition } = frame;
  const transparent = composition.project.transparent;
  const brightness = composition.performance?.brightness ?? 1;
  const effects = useActiveEffects(frame);
  const filters = effectFilters(effects, frame);
  return (
    <div
      className="sc-output"
      style={{
        position: 'relative',
        isolation: 'isolate',
        width: composition.width,
        height: composition.height,
        opacity: transparent ? brightness : undefined,
      }}
    >
      <div
        className="sc-fx-frame"
        style={{ position: 'relative', zIndex: 0, filter: filterChain(filters, 'frame') }}
      >
        <SceneStage effects={effects} filters={filters} />
      </div>
      {!transparent && <OutputDimmer brightness={brightness} />}
    </div>
  );
}

/** This frame's effects, which the stage draws as layers and whose filters it defines. */
interface StageEffects {
  effects: readonly ActiveEffect[];
  filters: readonly EffectFilter[];
}

function SceneStage({ effects, filters }: StageEffects) {
  const frame = useFrame();
  const { composition, mix } = frame;
  const { project, width, height } = composition;
  const background = project.transparent ? null : currentBackground(mix, project.background);
  const backgroundArt = useBackgroundArt(background);
  // Themes lay the stage out by the art (data-bg-calm, --bg-*). Chrome does not repaint text in a
  // composited element that moves by a fraction of a pixel, so text painted before the art is
  // measured could stay a pixel off; the stage stays hidden, and unpainted, until then.
  const measuringArt = backgroundKind(background) === 'image' && backgroundArt === null;
  const stageRef = useRef<HTMLDivElement>(null);
  useArtBehind(stageRef, backgroundArt?.stats.grid ?? null);
  const visualizers = useMemo(
    () => project.visualizers.map((config) => resolveVisualizer(config)),
    [project.visualizers],
  );

  const style: CSSProperties = {
    width,
    height,
    visibility: measuringArt ? 'hidden' : undefined,
    ...stageVariables(frame, backgroundArt, filters),
  };

  return (
    <div
      ref={stageRef}
      className={`setcast sc-stage theme-${project.theme}`}
      {...stageData(mix, background)}
      data-mode={project.mix === null ? 'live' : 'recorded'}
      data-transparent={project.transparent}
      data-bg-calm={backgroundArt?.stats.calm.anchor}
      data-presentation={project.presentation}
      data-effects={effectNames(project.effects)}
      data-brand-position={showsIdentity(project.branding) ? project.branding.position : undefined}
      style={style}
    >
      <StageStyles project={project} />
      <StageBackground transparent={project.transparent} />
      {!project.transparent && <EffectLayersOf active={effects} place="Under" />}
      {visualizers.map(({ Component, config }, index) => (
        <Component key={index} config={config} />
      ))}
      <Header />
      <NowPlaying />
      {project.tracklist ? <Tracklist counts={project.tracklist} /> : <UpNext />}
      <Branding />
      {!project.transparent && <EffectLayersOf active={effects} place="Over" />}
      <EffectFilterDefinitions filters={filters} />
    </div>
  );
}

/** The stage's custom properties: the mix, tempo, travel, modulation, the art and effects. */
function stageVariables(
  { composition, mix, modulation, timeSeconds }: RenderFrame,
  backgroundArt: BackgroundArt | null,
  filters: readonly EffectFilter[],
): CSSProperties {
  const { project, performance } = composition;
  return {
    ...stageVars(mix, timeSeconds, composition.durationSeconds),
    ...beatVars(timeSeconds, project.bpm, project.beatOffset),
    ...travelVars(project.travel, timeSeconds),
    ...modulationVars(modulation),
    ...backgroundVars(backgroundArt),
    ...artFilterVar(project.effects, filters),
    '--performance-intensity': performance?.intensity ?? 1,
    '--performance-brightness': performance?.brightness ?? 1,
  };
}

/**
 * The stylesheets of the package plugins this scene draws, then the scene's own CSS. The frame
 * waits for the fonts any of them declares.
 */
function StageStyles({
  project,
}: {
  project: Pick<ResolvedProject, 'css' | 'visualizers' | 'effects'>;
}) {
  const pluginCss = useMemo(() => pluginStylesheets(project), [project]);
  useFontsReady(pluginCss.join('\n') + project.css);
  return (
    <>
      {pluginCss.map((css, index) => (
        <style key={index}>{css}</style>
      ))}
      <style>{project.css}</style>
    </>
  );
}

/**
 * The stylesheets of the package plugins this scene draws: those its visualizer blocks name, then
 * those its effects name, each once. A package that is listed but not drawn adds none.
 */
function pluginStylesheets({
  visualizers,
  effects,
}: Pick<ResolvedProject, 'visualizers' | 'effects'>): string[] {
  const visualizerNames = new Set(visualizers.map((config) => config.name));
  const effectNames = new Set(effects.map((config) => config.name));
  const sheets = [
    ...[...visualizerNames].map((name) => registeredCss(visualizerRegistry, name)),
    ...[...effectNames].map((name) => registeredCss(effectRegistry, name)),
  ];
  return sheets.filter((css) => css !== undefined);
}

function registeredCss(
  registry: { has(name: string): boolean; get(name: string): object },
  name: string,
): string | undefined {
  if (!registry.has(name)) return undefined;
  return (registry.get(name) as { css?: string }).css;
}

/** The configured effects, so a theme can adapt to one with `[data-effects~='vhs']`. */
const effectNames = (configs: ResolvedProject['effects']) =>
  configs.length ? [...new Set(configs.map((config) => config.name))].join(' ') : undefined;

function StageBackground({ transparent }: { transparent?: boolean }) {
  if (transparent) return <style>{TRANSPARENT_STAGE_CSS}</style>;
  return <Background />;
}

const TRANSPARENT_STAGE_CSS = `.sc-stage[data-transparent] { background: transparent !important; }
.sc-stage[data-transparent]::before, .sc-stage[data-transparent]::after { display: none !important; }`;

/**
 * The elements whose text a theme may need to keep legible over bright or busy parts of the art:
 * the built-in ones, and any element a plugin marks with `data-sc-measure`.
 */
const MEASURE_MARK = 'data-sc-measure';
const MEASURED_ELEMENTS = `.sc-header, .sc-set-title, .sc-clock, .sc-panel, .sc-next, .sc-tracklist, .sc-brand-identity, .sc-brand-message, [${MEASURE_MARK}]`;
const LUMA_BEHIND = '--bg-luma-behind';
const DETAIL_BEHIND = '--bg-detail-behind';

/**
 * Sets `--bg-luma-behind` and `--bg-detail-behind` on each measured element to the art under its
 * box, every frame, since panels move. A component that adds or marks a measured element after its
 * own state changes, such as when a readiness hold resolves, commits without the stage; the
 * observer measures again for it before the frame is captured. The stage's own pass drops the
 * records of the commit it has just measured, so the observer does not measure it twice.
 */
function useArtBehind(stageRef: RefObject<HTMLDivElement | null>, grid: ArtGrid | null): void {
  const gridRef = useRef(grid);
  const measured = useRef<HTMLElement[]>([]);
  const observerRef = useRef<MutationObserver | null>(null);
  useLayoutEffect(() => {
    gridRef.current = grid;
    const stage = stageRef.current;
    if (stage) measured.current = measureArtBehind(stage, grid, measured.current);
    observerRef.current?.takeRecords();
  });
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new MutationObserver((records) => {
      if (!records.some(changesMeasuredElements)) return;
      measured.current = measureArtBehind(stage, gridRef.current, measured.current);
    });
    observer.observe(stage, { subtree: true, childList: true, attributeFilter: [MEASURE_MARK] });
    observerRef.current = observer;
    return () => {
      observer.disconnect();
      observerRef.current = null;
    };
  }, [stageRef]);
}

/**
 * Measures every measured element and returns them. The values of the previous pass are removed
 * first, also from an element that has since lost its marker, so every render tab measures the
 * same layout whatever frame it rendered before; all boxes are read before any value is set, so
 * the browser lays the frame out once. An element without art under it gets `initial`, so it does
 * not inherit the values of a measured ancestor.
 */
function measureArtBehind(
  stage: HTMLElement,
  grid: ArtGrid | null,
  previous: readonly HTMLElement[],
): HTMLElement[] {
  const elements = Array.from(stage.querySelectorAll<HTMLElement>(MEASURED_ELEMENTS));
  for (const element of new Set([...previous, ...elements])) {
    element.style.removeProperty(LUMA_BEHIND);
    element.style.removeProperty(DETAIL_BEHIND);
  }
  if (!grid) return elements;

  const frame = stage.getBoundingClientRect();
  const areas = elements.map((element) => frameArea(element.getBoundingClientRect(), frame));
  for (const [index, element] of elements.entries()) {
    const behind = artBehind(grid, areas[index]!);
    element.style.setProperty(LUMA_BEHIND, behind?.luma.toFixed(3) ?? 'initial');
    element.style.setProperty(DETAIL_BEHIND, behind?.detail.toFixed(3) ?? 'initial');
  }
  return elements;
}

/** A marker was added or removed, or a commit added a measured element. */
function changesMeasuredElements(record: MutationRecord): boolean {
  if (record.type === 'attributes') return true;
  return Array.from(record.addedNodes).some(containsMeasuredElement);
}

/** Checks the node type, not `instanceof Element`, because a projected stage lives in an iframe. */
function containsMeasuredElement(node: Node): boolean {
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const element = node as Element;
  return element.matches(MEASURED_ELEMENTS) || element.querySelector(MEASURED_ELEMENTS) !== null;
}

/** An element's box in fractions of the stage, which Remotion Studio may show scaled. */
const frameArea = (box: DOMRect, frame: DOMRect): FrameArea => ({
  left: (box.left - frame.left) / frame.width,
  top: (box.top - frame.top) / frame.height,
  right: (box.right - frame.left) / frame.width,
  bottom: (box.bottom - frame.top) / frame.height,
});

function OutputDimmer({ brightness }: { brightness: number }) {
  if (brightness === 1) return null;
  return (
    <div
      className="sc-output-dimmer"
      aria-hidden="true"
      style={{
        display: 'block',
        position: 'absolute',
        inset: 0,
        zIndex: 2147483647,
        background: 'black',
        opacity: 1 - brightness,
        pointerEvents: 'none',
      }}
    />
  );
}
