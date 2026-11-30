import type { ReactNode } from 'react';
import type { GradeConfig, GradeLook } from '../../effects.ts';
import type { EffectFrame } from '../effects.tsx';

/** Rec. 709 luma weights, for desaturating toward perceived brightness. */
const LUMA = [0.2126, 0.7152, 0.0722] as const;

/** How far a breakdown desaturates the graded picture, and how far a drop lifts contrast. */
const FADE_DEPTH = 0.75;
const PUNCH_CONTRAST = 0.15;
const PUNCH_SATURATION = 0.25;

/**
 * Color grades as named looks: one color matrix, a tone curve, and for `mono` the theme's tint.
 * The picture desaturates through a breakdown and snaps back with a little punch at the drop. The
 * graded picture is mixed with the original by the strength, so `amount` reads as how much grade.
 */
export function gradeFilter({ config, strength, frame }: EffectFrame<GradeConfig>): ReactNode {
  const fade = frame.modulation['fx-grade-fade'] ?? 0;
  const punch = frame.modulation['fx-grade-punch'] ?? 0;
  return (
    <>
      {LOOKS[config.look]()}
      <feColorMatrix
        type="saturate"
        values={((1 - FADE_DEPTH * fade) * (1 + PUNCH_SATURATION * punch)).toFixed(4)}
      />
      <Contrast amount={1 + PUNCH_CONTRAST * punch} />
      <feComposite
        in2="SourceGraphic"
        operator="arithmetic"
        k2={strength.toFixed(4)}
        k3={(1 - strength).toFixed(4)}
      />
    </>
  );
}

/** A linear contrast around middle grey; 1 leaves the picture as it is. */
function Contrast({ amount }: { amount: number }) {
  const slope = amount.toFixed(4);
  const intercept = ((1 - amount) / 2).toFixed(4);
  return (
    <feComponentTransfer>
      <feFuncR type="linear" slope={slope} intercept={intercept} />
      <feFuncG type="linear" slope={slope} intercept={intercept} />
      <feFuncB type="linear" slope={slope} intercept={intercept} />
    </feComponentTransfer>
  );
}

/** A color matrix that keeps alpha, from three rows of red, green, blue weights and an offset. */
function matrix(rows: readonly (readonly number[])[]): string {
  return [...rows.map((row) => [...row.slice(0, 3), 0, row[3] ?? 0]), [0, 0, 0, 1, 0]]
    .flat()
    .join(' ');
}

/** Each channel the same weighted mix: grey at the given luma weights, times `gain`. */
const grey = (gain: number) => [LUMA[0] * gain, LUMA[1] * gain, LUMA[2] * gain] as const;

/** Partial desaturation, keeping `keep` of the color. */
function saturation(keep: number): number[][] {
  return [0, 1, 2].map((channel) =>
    LUMA.map((weight, index) => weight * (1 - keep) + (index === channel ? keep : 0)),
  );
}

/**
 * Each look's primitives. They are functions because a renderer may compile JSX against a global
 * `React` that does not exist yet while modules load (Remotion's bundler does).
 */
const LOOKS: Record<GradeLook, () => ReactNode> = {
  /** Bleach bypass: silver left in the print, so the color is thin and the contrast hard. */
  bleach: () => (
    <>
      <feColorMatrix type="matrix" values={matrix(saturation(0.4))} />
      <Contrast amount={1.35} />
    </>
  ),
  /** Cross-processed slide film: yellow-green highlights over lifted, cyan shadows. */
  cross: () => (
    <feComponentTransfer>
      <feFuncR type="gamma" amplitude="1.12" exponent="1.25" offset="-0.02" />
      <feFuncG type="gamma" amplitude="1.08" exponent="0.9" offset="0" />
      <feFuncB type="linear" slope="0.62" intercept="0.14" />
    </feComponentTransfer>
  ),
  /**
   * Monochrome printed in the theme's tint, `--fx-grade-tint`. The arithmetic product keeps the
   * picture's alpha, where a multiply blend over the opaque flood would fill transparent pixels.
   */
  mono: () => (
    <>
      <feColorMatrix
        type="matrix"
        values={matrix([grey(1.1), grey(1.1), grey(1.1)])}
        result="grey"
      />
      <feFlood style={{ floodColor: 'var(--fx-grade-tint, #e8dcc6)' }} result="tint" />
      <feComposite in="grey" in2="tint" operator="arithmetic" k1="1" />
    </>
  ),
  /** Night vision: brightness amplified into green phosphor, the shadows lifted out of black. */
  night: () => (
    <>
      <feColorMatrix
        type="matrix"
        values={matrix([
          [...grey(0.3), 0.01],
          [...grey(1.25), 0.04],
          [...grey(0.4), 0.02],
        ])}
      />
      <Contrast amount={1.2} />
    </>
  ),
  /** Warm: the light of a low sun, reds lifted and blues held back. */
  warm: () => (
    <feColorMatrix
      type="matrix"
      values={matrix([
        [1.1, 0.04, 0, 0.02],
        [0.02, 1.02, 0, 0.01],
        [0, 0.02, 0.82, 0],
      ])}
    />
  ),
  /** Cold: steel and fluorescent tubes, reds held back and the shadows blue. */
  cold: () => (
    <feColorMatrix
      type="matrix"
      values={matrix([
        [0.86, 0.04, 0, 0],
        [0, 0.98, 0.04, 0.01],
        [0, 0.06, 1.08, 0.04],
      ])}
    />
  ),
};
