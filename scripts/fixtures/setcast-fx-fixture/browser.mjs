import { createElement } from 'react';
import { Img, useModulation } from '@setcast/core/react';

const square = (left, style) => ({
  position: 'absolute',
  left,
  top: 16,
  width: 32,
  height: 32,
  ...style,
});

/** Red while the default route holds fx-fixture-wash-level at 1; yellow when a project re-routes it. */
function Wash({ config, strength }) {
  const level = useModulation()['fx-fixture-wash-level'] ?? 0;
  const ink = level >= 0.5 ? 'var(--fx-fixture-wash-ink, #ff0000)' : '#ffff00';
  return createElement(
    'div',
    { 'data-effect-fixture': level >= 0.5 ? 'default' : 'rerouted' },
    createElement('div', { style: square(200, { background: ink, opacity: strength }) }),
    config.image ? createElement(Img, { src: config.image, style: square(240) }) : null,
  );
}

/** A cyan square drawn by the filter itself, over the filtered picture. */
function washFilter() {
  return [
    createElement('feFlood', {
      key: 'flood',
      x: 280,
      y: 16,
      width: 32,
      height: 32,
      floodColor: '#00ffff',
      result: 'flood',
    }),
    createElement(
      'feMerge',
      { key: 'merge' },
      createElement('feMergeNode', { in: 'SourceGraphic' }),
      createElement('feMergeNode', { in: 'flood' }),
    ),
  ];
}

export default { effects: { 'fixture-wash': { Over: Wash, filter: washFilter } } };
