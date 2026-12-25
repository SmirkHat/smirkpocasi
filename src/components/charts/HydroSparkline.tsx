import { monotonePath } from '../../utils/chartScale';
import { floodFill } from './chartTheme';

const WIDTH = 100;
const HEIGHT = 36;
const TOP = 2;
const COLORS = { levels: ['var(--level-1)', 'var(--level-2)', 'var(--level-3)'], info: 'var(--info)' };

/** Plain SVG, because the list shows up to fifty of them. */
export default function HydroSparkline({ history, floodLevel = 0, className }) {
  const values: number[] = Array.isArray(history) ? history.map((point) => point.v) : [];
  if (values.length < 3) return null;

  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = Math.max(1, (max - min) * 0.15);
  const line = monotonePath(
    values.map((value, index) => ({
      x: (index / (values.length - 1)) * WIDTH,
      y: HEIGHT - ((value - min + pad) / (max - min + 2 * pad)) * (HEIGHT - TOP),
    })),
  );
  const color = floodFill(floodLevel, COLORS);

  return (
    <div className={className} style={{ height: HEIGHT }} role="img" aria-label="Průběh vodního stavu">
      <svg className="size-full" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none">
        <path d={`${line}L${WIDTH},${HEIGHT}L0,${HEIGHT}Z`} fill={color} fillOpacity={0.18} />
        <path d={line} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}
