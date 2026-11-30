import type { TornRow } from '../../effect-random.ts';

/**
 * Filter primitives that glitch, vhs and signal share. Each takes the name of its input and of
 * its result, so an effect chains them in its own order. Offsets are whole pixels in the filtered
 * element's space.
 */

/** Bands of rows moved sideways over the picture; the rest of the picture stays in place. */
export function TornRows({
  rows,
  input,
  result,
}: {
  rows: TornRow[];
  input: string;
  result: string;
}) {
  if (rows.length === 0)
    return (
      <feMerge result={result}>
        <feMergeNode in={input} />
      </feMerge>
    );
  return (
    <>
      {rows.map((row, index) => (
        <feOffset
          key={index}
          in={input}
          dx={row.dx}
          y={row.y}
          height={row.height}
          result={`${result}-row${index}`}
        />
      ))}
      <feMerge result={result}>
        <feMergeNode in={input} />
        {rows.map((_, index) => (
          <feMergeNode key={index} in={`${result}-row${index}`} />
        ))}
      </feMerge>
    </>
  );
}

const RED = '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0';
const GREEN = '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0';
const BLUE = '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0';

/**
 * Red moved by `red` pixels and blue by `blue`, green in place. Screening the separated channels
 * recombines them exactly where they still overlap.
 */
export function ChannelSplit({
  red,
  blue,
  input,
  result,
}: {
  red: number;
  blue: number;
  input: string;
  result: string;
}) {
  return (
    <>
      <feColorMatrix in={input} type="matrix" values={RED} result={`${result}-r`} />
      <feOffset in={`${result}-r`} dx={red} result={`${result}-ro`} />
      <feColorMatrix in={input} type="matrix" values={GREEN} result={`${result}-g`} />
      <feColorMatrix in={input} type="matrix" values={BLUE} result={`${result}-b`} />
      <feOffset in={`${result}-b`} dx={blue} result={`${result}-bo`} />
      <feBlend in={`${result}-ro`} in2={`${result}-g`} mode="screen" result={`${result}-rg`} />
      <feBlend in={`${result}-bo`} in2={`${result}-rg`} mode="screen" result={result} />
    </>
  );
}

const BLACKEN = '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0';

/**
 * The picture rolled down by `offset` pixels and wrapped, with the black blanking bar of `bar`
 * pixels where the bottom meets the top, as on a set that has lost vertical hold. The bar turns
 * the picture black at its own alpha, so transparent output keeps its alpha. `amount` mixes the
 * rolled picture over the steady one, so a roll fades in and out rather than jumping into place.
 */
export function Roll({
  offset,
  height,
  bar,
  amount,
  input,
  result,
}: {
  offset: number;
  height: number;
  bar: number;
  amount: number;
  input: string;
  result: string;
}) {
  if (offset === 0 || amount === 0)
    return (
      <feMerge result={result}>
        <feMergeNode in={input} />
      </feMerge>
    );
  const part = (name: string) => `${result}-${name}`;
  const rolled = amount < 1 ? part('rolled') : result;
  return (
    <>
      <feOffset in={input} dy={offset} result={part('down')} />
      <feOffset in={input} dy={offset - height} result={part('up')} />
      <feMerge result={part('picture')}>
        <feMergeNode in={part('down')} />
        <feMergeNode in={part('up')} />
      </feMerge>
      <BlankRows y={offset - bar} height={bar} input={part('picture')} result={rolled} />
      {amount < 1 && <MixOver input={rolled} under={input} amount={amount} result={result} />}
    </>
  );
}

/** Rows `y` to `y + height` turned black at the picture's own alpha; the rest stays as it is. */
function BlankRows({
  y,
  height,
  input,
  result,
}: {
  y: number;
  height: number;
  input: string;
  result: string;
}) {
  return (
    <>
      <feFlood floodColor="black" y={y} height={height} result={`${result}-band`} />
      <feComposite in={input} in2={`${result}-band`} operator="out" result={`${result}-outside`} />
      <feColorMatrix
        in={input}
        type="matrix"
        values={BLACKEN}
        y={y}
        height={height}
        result={`${result}-black`}
      />
      <feComposite
        in={`${result}-black`}
        in2={`${result}-outside`}
        operator="arithmetic"
        k2="1"
        k3="1"
        result={result}
      />
    </>
  );
}

/** A faint copy `dx` pixels to the right added over the picture, as a reflected signal does. */
export function Ghost({
  dx,
  opacity,
  input,
  result,
}: {
  dx: number;
  opacity: number;
  input: string;
  result: string;
}) {
  return (
    <>
      <feOffset in={input} dx={dx} result={`${result}-copy`} />
      <feComposite
        in={input}
        in2={`${result}-copy`}
        operator="arithmetic"
        k2={(1 - opacity * 0.5).toFixed(4)}
        k3={opacity.toFixed(4)}
        result={result}
      />
    </>
  );
}

/** A horizontal smear of `spread` pixels, as a narrow video bandwidth softens a picture. */
export function Smear({
  spread,
  input,
  result,
}: {
  spread: number;
  input: string;
  result: string;
}) {
  return <feGaussianBlur in={input} stdDeviation={`${spread.toFixed(2)} 0`} result={result} />;
}

/** Mixes `input` over `under` by `amount`, so a strength reads as how much of the treatment. */
export function MixOver({
  input,
  under,
  amount,
  result,
}: {
  input: string;
  under: string;
  amount: number;
  result?: string;
}) {
  return (
    <feComposite
      in={input}
      in2={under}
      operator="arithmetic"
      k2={amount.toFixed(4)}
      k3={(1 - amount).toFixed(4)}
      result={result}
    />
  );
}
