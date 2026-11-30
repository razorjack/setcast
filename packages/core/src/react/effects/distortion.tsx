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

/**
 * The picture rolled down by `offset` pixels and wrapped, with the black blanking bar of `bar`
 * pixels where the bottom meets the top, as on a set that has lost vertical hold. The bar covers
 * only the picture, so transparent output stays transparent there.
 */
export function Roll({
  offset,
  height,
  bar,
  input,
  result,
}: {
  offset: number;
  height: number;
  bar: number;
  input: string;
  result: string;
}) {
  if (offset === 0)
    return (
      <feMerge result={result}>
        <feMergeNode in={input} />
      </feMerge>
    );
  return (
    <>
      <feOffset in={input} dy={offset} result={`${result}-down`} />
      <feOffset in={input} dy={offset - height} result={`${result}-up`} />
      <feMerge result={`${result}-picture`}>
        <feMergeNode in={`${result}-down`} />
        <feMergeNode in={`${result}-up`} />
      </feMerge>
      <feFlood floodColor="black" y={offset - bar} height={bar} result={`${result}-bar`} />
      <feComposite
        in={`${result}-bar`}
        in2={`${result}-picture`}
        operator="in"
        result={`${result}-blank`}
      />
      <feMerge result={result}>
        <feMergeNode in={`${result}-picture`} />
        <feMergeNode in={`${result}-blank`} />
      </feMerge>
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
