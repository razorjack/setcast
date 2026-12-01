import { createElement as h } from 'react';
import { toSeconds, untilAnnotation } from '@setcast/core';
import { useMixState } from '@setcast/core/react';

const FADE_SECONDS = 0.6;

/**
 * The focused play's label and catalog number on a plate, and a countdown to the next drop on
 * another. Both plates carry `data-sc-measure`, so the stylesheet can darken each one over bright
 * or busy art.
 */
function LowerThird({ config }) {
  const mix = useMixState();
  const credit = focusedCredit(mix, config.catalog);
  const secondsToDrop = untilAnnotation(mix, 'drop');
  const counting = secondsToDrop <= config.countdown;
  return h(
    'div',
    { className: 'lower-third' },
    credit && h(Credit, credit),
    counting && h(Countdown, { seconds: secondsToDrop, countdown: config.countdown }),
  );
}

function Credit({ label, catalog, presence }) {
  return h(
    'div',
    { className: 'lower-third-credit', 'data-sc-measure': '', style: { opacity: presence } },
    label && h('span', { className: 'lower-third-label' }, label),
    catalog && h('span', { className: 'lower-third-catalog' }, catalog),
  );
}

function Countdown({ seconds, countdown }) {
  const presence = Math.min(1, (countdown - seconds) / FADE_SECONDS);
  return h(
    'div',
    { className: 'lower-third-countdown', 'data-sc-measure': '', style: { opacity: presence } },
    h('span', { className: 'lower-third-caption' }, 'Drop in'),
    h('span', { className: 'lower-third-digits' }, clock(seconds)),
  );
}

/**
 * The label and catalog number of the first focused play, the one whose art the background
 * shows, with its presence over the run: 0 to 1 over the run's first 0.6 s and back to 0 over its
 * last. Null when no play is in focus or the play has neither a label nor a catalog number.
 */
function focusedCredit(mix, catalogKey) {
  const focused = mix.focusPlays[0];
  if (!focused) return null;
  const label = focused.recording.label;
  const catalog = catalogNumber(focused, catalogKey);
  if (!label && !catalog) return null;
  const since = toSeconds(mix.time - focused.run.from);
  const until = toSeconds(focused.run.until - mix.time);
  const presence = Math.min(1, since / FADE_SECONDS, until / FADE_SECONDS);
  return { label, catalog, presence };
}

/** The play's own entry, else its recording's; only nonempty text or a number counts as one. */
function catalogNumber({ play, recording }, key) {
  return shownEntry(play.extensions?.[key]) ?? shownEntry(recording.extensions?.[key]);
}

function shownEntry(entry) {
  if (typeof entry === 'number') return String(entry);
  if (typeof entry === 'string' && entry !== '') return entry;
  return null;
}

/** Whole seconds left, rounded up, as m:ss, so the last second before the drop reads 0:01. */
function clock(seconds) {
  const whole = Math.ceil(seconds);
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, '0')}`;
}

export default { visualizers: { 'lower-third': LowerThird } };
