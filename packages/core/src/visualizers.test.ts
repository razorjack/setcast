import { describe, expect, test } from 'vite-plus/test';
import { resolveVisualizerConfig } from './visualizers.ts';

const issuesOf = (config: unknown) => {
  try {
    resolveVisualizerConfig(config);
  } catch (error) {
    return (error as { issues: unknown }).issues;
  }
  throw new Error(`expected ${JSON.stringify(config)} to be rejected`);
};

describe('visualizer schemas', () => {
  test('an unknown key is answered with the keys the visualizer takes', () => {
    expect(issuesOf({ name: 'radial', colour: 'red' })).toEqual([
      {
        path: 'visualizer',
        message: expect.stringMatching(/^Unknown key "colour"\. radial takes: style, bars, /),
      },
    ]);
  });

  test('a visualizer without settings says so', () => {
    expect(issuesOf({ name: 'overview', height: 3 })).toEqual([
      { path: 'visualizer', message: 'Unknown key "height". overview takes only name.' },
    ]);
  });

  test('a setting out of range states its range', () => {
    expect(issuesOf({ name: 'spectrum', bars: 100 })).toEqual([
      { path: 'visualizer.bars', message: 'bars must be a whole number from 8 to 64, not 100.' },
    ]);
  });

  test('a value JSON cannot show is named as written', () => {
    expect(issuesOf({ name: 'spectrum', bars: Infinity })).toEqual([
      {
        path: 'visualizer.bars',
        message: 'bars must be a whole number from 8 to 64, not Infinity.',
      },
    ]);
  });

  test('meters name the audio features they show', () => {
    expect(issuesOf({ name: 'meters', bands: ['bass', 'sub'] })).toEqual([
      {
        path: 'visualizer.bands[1]',
        message: 'bands must be a list of audio features: bass, mids, highs, rms, onset.',
      },
    ]);
  });

  test('spectrum segments need bars to cut', () => {
    expect(resolveVisualizerConfig({ name: 'spectrum', segments: 12 })).toMatchObject({
      style: 'bars',
      segments: 12,
    });
    expect(issuesOf({ name: 'spectrum', style: 'line', segments: 12 })).toEqual([
      { path: 'visualizer.segments', message: expect.stringContaining('set style: bars') },
    ]);
  });

  test('fill names what fills the shapes', () => {
    expect(resolveVisualizerConfig({ name: 'radial', fill: 'art' })).toMatchObject({ fill: 'art' });
    expect(issuesOf({ name: 'spectrum', fill: 'image' })).toEqual([
      { path: 'visualizer.fill', message: 'fill must be theme or art.' },
    ]);
  });

  test('spectrum peaks need bars to sit on', () => {
    expect(issuesOf({ name: 'spectrum', style: 'line', peak: 1 })).toEqual([
      { path: 'visualizer.peak', message: expect.stringContaining('set style: bars') },
    ]);
  });
});
