import { createElement as h } from 'react';

/** A hot rule along the top edge; embers.css places it, the theme colors it, --mod-heat drives its glow. */
const Embers = () => h('div', { className: 'foundry-embers' });

export default { visualizers: { 'foundry-embers': Embers } };
