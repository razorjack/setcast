import { createElement as h } from 'react';
import { useFrame } from '@setcast/core/react';

/** Two soft glows of warm light that drift along the frame's edges and swell with the highs. */
function Leak({ strength }) {
  const { timeSeconds, composition, modulation } = useFrame();
  const { width, height } = composition;
  const swell = modulation['fx-leak-swell'] ?? 0;
  const glow = strength * (0.55 + 0.45 * swell);
  const drift = Math.sin(timeSeconds * 0.07);
  const main = { x: Math.round(width * (0.08 + 0.06 * drift)), y: Math.round(height * 0.72) };
  const corner = { x: Math.round(width * (0.9 - 0.04 * drift)), y: Math.round(height * 0.12) };
  return [
    h('div', {
      key: 'main',
      className: 'sc-fx-leak-glow',
      style: glowStyle(main, '55% 80%', 'var(--fx-leak-ink, #ff8a3d)', glow),
    }),
    h('div', {
      key: 'corner',
      className: 'sc-fx-leak-glow',
      style: glowStyle(corner, '30% 45%', 'var(--fx-leak-ink-2, #ff4f6d)', glow * 0.7),
    }),
  ];
}

function glowStyle(center, size, ink, opacity) {
  return {
    position: 'absolute',
    inset: 0,
    background: `radial-gradient(ellipse ${size} at ${center.x}px ${center.y}px, ${ink}, transparent 70%)`,
    mixBlendMode: 'var(--fx-leak-blend, screen)',
    opacity: Math.min(1, opacity),
  };
}

/** Warms the picture: a little more red, a little less blue. */
function leakFilter({ config, strength }) {
  const warm = config.warmth * strength;
  const values = [
    [1 + 0.08 * warm, 0, 0, 0, 0],
    [0, 1 + 0.02 * warm, 0, 0, 0],
    [0, 0, 1 - 0.12 * warm, 0, 0],
    [0, 0, 0, 1, 0],
  ];
  return h('feColorMatrix', { type: 'matrix', values: values.flat().join(' ') });
}

export default { Over: Leak, filter: leakFilter };
