import { monotonePath } from '../../utils/chartScale';
import { formatDateTime } from '../../utils/formatters';
import { DEFAULT_TIME_ZONE } from '../../utils/hourlyForecast';
import type { RiverForecast } from '../../utils/riverForecast';
import { floodFill } from './chartTheme';

const WIDTH = 100;
const HEIGHT = 36;
const FORECAST_HEIGHT = 64;
const TOP = 2;
const DASH = '5 4';
const COLORS = { levels: ['var(--level-1)', 'var(--level-2)', 'var(--level-3)'], info: 'var(--info)' };

type LevelPoint = { t?: string; v: number };

function LegendLine({ color, dash }: { color: string; dash?: string }) {
  return (
    <svg className="mr-1.5 inline-block h-2 w-5" aria-hidden="true">
      <path d="M0,4H20" stroke={color} strokeWidth={1.5} strokeDasharray={dash} />
    </svg>
  );
}

/** Plain SVG, because the list shows up to fifty of them. */
export default function HydroSparkline({ history, forecast = null, floodLevel = 0, className }: {
  history?: LevelPoint[];
  forecast?: RiverForecast | null;
  floodLevel?: number | null;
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
  const placed = points.map(({ t, v }, index) => ({
    // Measurements are evenly spaced, the forecast is not.
    x: (forecast ? (Date.parse(t ?? '') - start) / (end - start) : index / (points.length - 1)) * WIDTH,
    y: HEIGHT - ((v - min + pad) / (max - min + 2 * pad)) * (HEIGHT - TOP),
  }));
  const line = monotonePath(placed.slice(0, measured.length));
  const lastMeasured = placed[measured.length - 1];
  const color = floodFill(floodLevel, COLORS);

  return (
    <div className={className}>
      <svg
        className="block w-full"
        style={{ height: forecast ? FORECAST_HEIGHT : HEIGHT }}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={forecast ? 'Naměřený vodní stav a předpověď ČHMÚ' : 'Průběh vodního stavu'}
      >
        {/* A single measurement, right after midnight, makes no line yet. */}
        {line ? <path d={`${line}L${lastMeasured.x},${HEIGHT}L0,${HEIGHT}Z`} fill={color} fillOpacity={0.18} /> : null}
        {line ? <path d={line} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" /> : null}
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
      {forecast ? (
        <div className="mt-1 text-xs text-muted-foreground tabular-nums">
          <p className="flex justify-between">
            <span>{formatDateTime(points[0].t, DEFAULT_TIME_ZONE)}</span>
            <span>{formatDateTime(points[points.length - 1].t, DEFAULT_TIME_ZONE)}</span>
          </p>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5">
            <span>
              <LegendLine color={color} />
              naměřeno
            </span>
            <span>
              <LegendLine color="var(--muted-foreground)" dash={DASH} />
              předpověď ČHMÚ z {formatDateTime(forecast.issuedAt, DEFAULT_TIME_ZONE)}
            </span>
          </p>
        </div>
      ) : null}
    </div>
  );
}
