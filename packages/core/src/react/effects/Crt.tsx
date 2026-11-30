import type { CSSProperties, ReactNode } from 'react';
import type { CrtConfig } from '../../effects.ts';
import type { EffectFrame } from '../effects.tsx';
import { useFrame } from '../frame.tsx';

/** Seconds the brighter refresh band takes to travel down the screen. */
const REFRESH_SECONDS = 7;

/** The phosphor glow: the picture blurred and added to itself, brighter with the bass. */
export function crtFilter({ strength, frame }: EffectFrame<CrtConfig>): ReactNode {
  const { width, height } = frame.composition;
  const glow = frame.modulation['fx-crt-glow'] ?? 0;
  const spread = (2.5 * Math.min(width, height)) / 1080;
  return (
    <>
      <feGaussianBlur in="SourceGraphic" stdDeviation={spread.toFixed(2)} result="glow" />
      <feComposite
        in="SourceGraphic"
        in2="glow"
        operator="arithmetic"
        k2="1"
        k3={(strength * (0.12 + 0.3 * glow)).toFixed(4)}
      />
    </>
  );
}

/**
 * Scanlines at a whole-pixel pitch, the aperture grille, the curved glass's vignette and a soft
 * refresh band. The pitch stays a few pixels, far below the 10–20 px band that strains the eye.
 */
export function Crt({ config }: { config: CrtConfig; strength: number }) {
  const { timeSeconds, composition } = useFrame();
  const short = Math.min(composition.width, composition.height);
  const pitch = Math.max(2, Math.round(short / config.lines));
  const scale = Math.max(1, Math.round(short / 1080));
  return (
    <>
      <div className="sc-fx-crt-scanlines" style={{ '--fx-crt-pitch': `${pitch}px` }} />
      {config.mask && (
        <div className="sc-fx-crt-mask" style={{ '--fx-crt-triad': `${3 * scale}px` }} />
      )}
      <div className="sc-fx-crt-refresh" style={refresh(timeSeconds, composition.height)} />
      <div className="sc-fx-crt-glass" />
    </>
  );
}

/** A band a fifth of the screen tall, moving down by whole pixels and wrapping. */
function refresh(time: number, height: number): CSSProperties {
  const band = Math.round(height / 5);
  const progress = (time % REFRESH_SECONDS) / REFRESH_SECONDS;
  return { top: Math.round(progress * (height + band)) - band, height: band };
}
