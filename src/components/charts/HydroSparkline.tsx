import { cn } from '@/lib/utils';
import { monotonePath } from '../../utils/chartScale';
import { formatDateTime } from '../../utils/formatters';
import { DEFAULT_TIME_ZONE } from '../../utils/hourlyForecast';
import type { RiverForecast } from '../../utils/riverForecast';
import { floodFill } from './chartTheme';

const WIDTH = 100;
const HEIGHT = 36;
const DRAWN_HEIGHT = 48;
const FORECAST_HEIGHT = 72;
const TOP = 2;
const DASH = '5 4';
const COLORS = { levels: ['var(--level-1)', 'var(--level-2)', 'var(--level-3)'], info: 'var(--info)', muted: 'var(--muted-foreground)' };

type LevelPoint = { t?: string; v: number };

function LegendLine({ color, dash }: { color: string; dash?: string }) {
  return (
    <svg className="mr-1.5 inline-block h-2 w-5" aria-hidden="true">
      <path d="M0,4H20" stroke={color} strokeWidth={1.5} strokeDasharray={dash} />
    </svg>
  );
}

/** The highest and the lowest level on their own heights: without them a ripple of a centimetre looks like a flood wave. */
function Scale({ min, max, yOf }: { min: number; max: number; yOf: (value: number) => number }) {
  const [low, high] = [Math.round(min), Math.round(max)];
  return (
    <p className="relative col-start-2 row-start-1 text-right text-xs leading-none text-muted-foreground tabular-nums">
      {/* Keeps the column as wide as the longer number. */}
      <span className="invisible" aria-hidden="true">{Math.abs(low) > high ? low : high} cm</span>
      {(low === high ? [max] : [max, min]).map((value) => (
        <span key={value} className="absolute right-0 -translate-y-1/2" style={{ top: `${(yOf(value) / HEIGHT) * 100}%` }}>
          {Math.round(value)} cm
        </span>
      ))}
    </p>
  );
}

/** Plain SVG, because the list shows up to fifty of them. */
export default function HydroSparkline({ history, forecast = null, floodLevel = 0, timeZone, className }: {
  history?: LevelPoint[];
  forecast?: RiverForecast | null;
  floodLevel?: number | null;
  /** Of the station. Its forecast is always a Czech one. */
  timeZone?: string;
  className?: string;
}) {
  const measured = Array.isArray(history) ? history : [];
  const points: LevelPoint[] = forecast && measured.length ? [...measured, ...forecast.points] : measured;
  if (points.length < 3) return null;

  const values = points.map((point) => point.v);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = Math.max(1, (max - min) * 0.15);
  const [start, end] = [points[0], points[points.length - 1]].map((point) => Date.parse(point.t ?? ''));
  const yOf = (value: number) => HEIGHT - ((value - min + pad) / (max - min + 2 * pad)) * (HEIGHT - TOP);
  const placed = points.map(({ t, v }, index) => ({
    // Measurements are evenly spaced, the forecast is not.
    x: (forecast ? (Date.parse(t ?? '') - start) / (end - start) : index / (points.length - 1)) * WIDTH,
    y: yOf(v),
  }));
  const line = monotonePath(placed.slice(0, measured.length));
  const lastMeasured = placed[measured.length - 1];
  const color = floodFill(floodLevel, COLORS);
  const zone = forecast ? DEFAULT_TIME_ZONE : timeZone;

  return (
    <div className={cn('grid grid-cols-[minmax(0,1fr)_auto] gap-x-2.5', className)}>
      <svg
        className="block w-full"
        style={{ height: forecast ? FORECAST_HEIGHT : DRAWN_HEIGHT }}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={forecast ? 'Naměřený vodní stav a předpověď ČHMÚ' : 'Průběh vodního stavu'}
      >
        {/* A single measurement, right after midnight, makes no line yet. */}
        {line ? <path d={`${line}L${lastMeasured.x},${HEIGHT}L0,${HEIGHT}Z`} fill={color} fillOpacity={0.14} /> : null}
        {line ? <path d={line} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" /> : null}
        {/* Not joined to the measurement: a join would read as a sudden rise wherever the two differ. */}
        {forecast ? (
          <path
            d={monotonePath(placed.slice(measured.length))}
            fill="none"
            stroke="var(--muted-foreground)"
            strokeWidth={1.5}
            strokeDasharray={DASH}
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>
      {Number.isFinite(start) && Number.isFinite(end) ? (
        <p className="col-start-1 mt-1.5 flex justify-between gap-3 text-xs text-muted-foreground tabular-nums">
          <span>{formatDateTime(points[0].t, zone)}</span>
          <span>{formatDateTime(points[points.length - 1].t, zone)}</span>
        </p>
      ) : null}
      {forecast ? (
        <p className="col-span-2 mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
          <span>
            <LegendLine color={color} />
            naměřeno
          </span>
          <span className="whitespace-nowrap">
            <LegendLine color="var(--muted-foreground)" dash={DASH} />
            předpověď ČHMÚ z {formatDateTime(forecast.issuedAt, DEFAULT_TIME_ZONE)}
          </span>
        </p>
      ) : null}
      <Scale min={min} max={max} yOf={yOf} />
    </div>
  );
}
