import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import HydroSparkline from './HydroSparkline';

const draw = (values: number[], floodLevel: number | null = 0) =>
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

  describe('with a forecast', () => {
    const at = (hour: number) => new Date(Date.UTC(2026, 11, 25, hour)).toISOString()
    const level = (hour: number, v: number) => ({ t: at(hour), v })
    const forecast = { issuedAt: at(-18), peak: level(18, 135), points: [level(6, 127), level(18, 135), level(30, 124)], floodLevel: 0 }
    const drawn = (history: Array<{ t: string; v: number }>) => renderToStaticMarkup(<HydroSparkline history={history} forecast={forecast} />)
    const paths = (markup: string) => [...markup.split('</svg>')[0].matchAll(/<path d="([^"]+)" fill="none"([^>]*)/g)]
    const xs = (path: string) => [...path.matchAll(/(-?[\d.]+),-?[\d.]+(?=C|L|$)/g)].map(([, x]) => Number(x))

    it('goes on behind the measured line on the same time axis, dashed and with its own level', () => {
      const [measured, ahead] = paths(drawn([level(0, 120), level(2, 124), level(4, 126)]))
      expect(measured[2]).not.toContain('dasharray')
      expect(ahead[2]).toContain('dasharray')
      expect(xs(measured[1]).at(-1)).toBeCloseTo((4 / 30) * 100)
      expect(xs(ahead[1])[0]).toBeCloseTo((6 / 30) * 100)
      expect(xs(ahead[1]).at(-1)).toBe(100)
    })

    it('names both ends of the time axis, the source and the time of issue', () => {
      const text = drawn([level(0, 120), level(4, 126)]).replace(/<[^>]*>/g, ' ')
      expect(text).toMatch(/^\s*25\. 12\. 01:00\s+26\. 12\. 07:00\s+naměřeno/)
      expect(text).toContain('předpověď ČHMÚ z 24. 12. 07:00')
    })

    it('needs no more than one measurement', () => {
      expect(paths(drawn([level(4, 126)]))).toHaveLength(1)
    })
  })

  it('takes the colour of the flood level and stays away without a history', () => {
    expect(draw([1, 2, 3], 3)).toContain('var(--level-3)');
    expect(draw([1, 2, 3])).toContain('var(--info)');
    expect(draw([1, 2, 3], null)).toContain('stroke="var(--muted-foreground)"');
    expect(draw([1, 2])).toBe('');
  });
});
