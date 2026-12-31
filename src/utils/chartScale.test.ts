import { describe, expect, it } from 'vitest';
import { curveMonotoneX, line } from 'd3-shape';
import { getNiceTickValues, getTickValuesFixedDomain } from 'recharts-scale';
import { contiguousRuns, fixedTicks, monotonePath, niceTicks, rainAxisTop } from './chartScale';

/** The hydro and benchmark charts still use recharts, so both kinds of axis must read the same. */
describe('axis ticks match recharts', () => {
  const hundredths = (value: number) => Math.round(value * 100) / 100;
  const ranges: Array<[number, number]> = [];
  for (let low = -31.7; low <= 0; low += 1.93) {
    for (let high = low + 0.3; high <= 41; high += 2.31) ranges.push([hundredths(low), hundredths(high)]);
  }
  for (let high = 0.1; high <= 130; high += 0.73) ranges.push([0, hundredths(high)]);

  it('for temperature and wind ranges', () => {
    for (const [min, max] of ranges) {
      expect(niceTicks(min, max), `${min}..${max}`).toEqual(getNiceTickValues([min, max], 5, true));
    }
  });

  it('for precipitation, where the top of the axis is fixed', () => {
    for (let tenths = 6; tenths <= 400; tenths += 1) {
      const max = tenths / 10;
      expect(fixedTicks(0, max), `0..${max}`).toEqual(getTickValuesFixedDomain([0, max], 5, true));
    }
  });
});

it('keeps the smallest scale that fits the rain peak', () => {
  expect(rainAxisTop(1.9, 2)).toBe(2);
  expect(rainAxisTop(2, 2)).toBe(2);
  expect(rainAxisTop(2.1, 2)).toBe(4);
});

it('labels a rain axis with values that need no rounding', () => {
  for (let tenths = 0; tenths <= 400; tenths += 1) {
    const top = rainAxisTop(tenths / 10, 2);
    expect(top).toBeGreaterThanOrEqual(tenths / 10);
    for (const tick of fixedTicks(0, top)) expect(Number(tick.toFixed(1)), `${tick} of ${top}`).toBe(tick);
  }
});

describe('monotonePath', () => {
  const numbers = (path: string | null) => (path ?? '').match(/-?\d+(\.\d+)?/g)!.map(Number);

  it('draws the same curve as d3', () => {
    const points = [3, 3, 8.5, 2, 2.2, -4, -4, 0, 12, 11].map((y, index) => ({ x: index * 13.25 + 24, y }));
    const expected = line<{ x: number; y: number }>().x((p) => p.x).y((p) => p.y).curve(curveMonotoneX)(points);
    const actual = numbers(monotonePath(points));
    numbers(expected).forEach((value, index) => expect(actual[index]).toBeCloseTo(value, 2));
    expect(actual).toHaveLength(numbers(expected).length);
  });

  it('draws nothing for a lone point and a straight line for two', () => {
    expect(monotonePath([{ x: 1, y: 1 }])).toBe('');
    expect(monotonePath([{ x: 1, y: 1 }, { x: 2, y: 5 }])).toBe('M1,1L2,5');
  });
});

it('splits a series at missing values', () => {
  expect(contiguousRuns([1, 2, null, null, 3])).toEqual([[1, 2], [3]]);
  expect(contiguousRuns([null])).toEqual([]);
});
