import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import HydroSparkline from './HydroSparkline';

const draw = (values: number[], floodLevel = 0) =>
  renderToStaticMarkup(<HydroSparkline history={values.map((v) => ({ v }))} floodLevel={floodLevel} className="" />);
const heights = (markup: string) => {
  const line = markup.match(/<path d="([^"]+)" fill="none"/)![1];
  return [...line.matchAll(/(-?[\d.]+),(-?[\d.]+)(?=C|$)/g)].map(([, , y]) => Number(y));
};

describe('HydroSparkline', () => {
  it('puts higher water higher and leaves room above and below', () => {
    const [start, middle, end] = heights(draw([100, 200, 150]));
    expect(middle).toBeLessThan(end);
    expect(end).toBeLessThan(start);
    expect(middle).toBeGreaterThan(2);
    expect(start).toBeLessThan(36);
  });

  it('draws a steady level as a flat line in the middle', () => {
    expect(new Set(heights(draw([80, 80, 80, 80])))).toEqual(new Set([19]));
  });

  it('takes the colour of the flood level and stays away without a history', () => {
    expect(draw([1, 2, 3], 3)).toContain('var(--destructive)');
    expect(draw([1, 2, 3])).toContain('var(--info)');
    expect(draw([1, 2])).toBe('');
  });
});
