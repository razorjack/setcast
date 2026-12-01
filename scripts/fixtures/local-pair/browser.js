import { createElement as h } from 'react';

/** A green square, placed and colored by pair.css. */
const Marker = () => h('div', { className: 'pair-marker' });

/** A red square that a project's theme turns blue, because theme rules win over plugin CSS. */
const Wash = () => h('div', { className: 'sc-fx-pair-wash-cell' });

export default {
  visualizers: { 'pair-marker': Marker },
  effects: { 'pair-wash': { Over: Wash } },
};
