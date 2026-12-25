import { useEffect, useId, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { DEFAULT_TIME_ZONE, type HourlyPoint } from '../utils/hourlyForecast';
import { contiguousRuns, monotonePath } from '../utils/chartScale';
import { formatDecimal, formatDegrees, formatHour, formatPercent, formatWind, hourOfDay } from '../utils/formatters';
import { hourWeatherCode, isWetHour, upcomingHours } from '../utils/rainOutlook';
import { temperatureColor, temperatureStops } from '../utils/temperatureColor';
import { getWeatherInfo, isNightHour } from '../utils/weatherCodes';

const MIN_HOURS = 3;
/** The same with and without rain, and for the placeholder, so nothing under the strip ever moves. */
const STRIP_HEIGHT = 'h-57';
/** Fixed floors keep a calm day looking calm instead of stretching noise over the full height. */
const MIN_TEMPERATURE_SPAN = 6;
const MIN_RAIN_SCALE_MM = 2;
/** Less would read "0,0 mm". */
const MIN_LABELLED_MM = 0.05;
const MIN_HOURS_FOR_DAY_NAME = 3;
/** Below this a percentage is noise: eight times "3 %" says no more than nothing, and touching the hour still tells it. */
const MIN_LABELLED_PERCENT = 10;
/** Share of the plot that the temperature line keeps to, in percent from the top. The rest belongs to the bars. */
const LINE_WITH_RAIN = [23, 55];
const LINE_ALONE = [22, 74];
const MAX_BAR_HEIGHT = 29;
/** How gradually night falls in the shading, in hours. */
const DUSK = 0.4;
const NIGHT = 'rgb(8 12 32 / 0.5)';

const percent = (value: number) => `${value.toFixed(2)}%`;

function temperatureScale(hours: HourlyPoint[], [lineTop, lineBottom]: number[]) {
  const values = hours.map((hour) => hour.temperature).filter((value): value is number => value != null);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 0;
  const span = Math.max(max - min, MIN_TEMPERATURE_SPAN);
  const top = (max + min) / 2 + span / 2;
  const y = (value: number) => lineTop + ((top - value) / span) * (lineBottom - lineTop);
  return { y, min, max, crossesZero: min < 0 && max > 0 };
}

/** With a full space, "100 %" touches its neighbours on a 360 px phone. */
function narrowPercent(value: number) {
  return `${Math.round(value)}\u202f%`;
}

/** The middle of an hour, except that the last label of a wide strip would stick out by a few pixels. */
function labelPosition(index: number, count: number) {
  return `clamp(1.1rem, ${percent(((index + 0.5) / count) * 100)}, 100% - 1.1rem)`;
}

/**
 * Every third hour is labelled on a phone, every second one from 560 px and every hour from 960 px. The wettest hour
 * is always among them, so its icon and chance never fall between two labels. A phone has no room at the very edges.
 */
function labelVisibility(index: number, count: number, wettest: number) {
  const atEdge = (hour: number) => hour <= 0 || hour >= count - 1;
  const phone = !atEdge(index) && index % 3 === (atEdge(wettest) ? 1 : wettest % 3) ? '' : 'hidden';
  const middle = index % 2 === (wettest < 0 ? 1 : wettest % 2) ? '@min-[560px]:block' : '@min-[560px]:hidden';
  return cn(phone, middle, '@min-[960px]:block');
}

/** How many hours after the start of an hour the sun rises or sets. Around midnight that may be on the other day. */
function hoursUntil(minute: number, clock: number) {
  const hours = minute / 60 - clock;
  return hours - Math.round(hours / 24) * 24;
}

/** From when to when it is dark, in hours from the left edge, to the minute of sunset and sunrise. */
function nightSpans(hours: HourlyPoint[], timeZone: string, sunrise: number | null, sunset: number | null) {
  const spans: Array<[number, number]> = [];
  let start: number | null = null;
  hours.forEach((hour, index) => {
    const clock = hourOfDay(hour.time, timeZone);
    const dark = isNightHour(clock, sunrise, sunset);
    if (dark === (start != null)) return;
    if (dark) start = index ? index + hoursUntil(sunset!, clock) : -DUSK;
    else {
      spans.push([start!, index + hoursUntil(sunrise!, clock)]);
      start = null;
    }
  });
  if (start != null) spans.push([start, hours.length + DUSK]);
  return spans;
}

function nightGradient(spans: Array<[number, number]>, count: number) {
  const at = (hour: number) => percent((hour / count) * 100);
  const stops = spans.flatMap(([from, to]) => [
    `transparent ${at(from - DUSK)}`,
    `${NIGHT} ${at(from + DUSK)}`,
    `${NIGHT} ${at(to - DUSK)}`,
    `transparent ${at(to + DUSK)}`,
  ]);
  return stops.length ? `linear-gradient(90deg, ${stops.join(', ')})` : undefined;
}

function rainText(hour: HourlyPoint) {
  const amount = isWetHour(hour) ? `${formatDecimal(hour.precipMm)} mm` : null;
  const probability = hour.precipProb == null ? null : formatPercent(hour.precipProb);
  if (!amount) return probability ? `srážky ${probability}` : 'beze srážek';
  return probability ? `${amount} (${probability})` : amount;
}

function hourText(hour: HourlyPoint) {
  return [
    formatDegrees(hour.temperature),
    rainText(hour),
    hour.windSpeed == null ? null : `vítr ${formatWind(hour.windSpeed)}`,
  ]
    .filter(Boolean)
    .join(', ');
}

/** One value per hour, each centred under the hour it belongs to and describing nothing but that hour. */
function LabelRow({ hours, wettest, className, children }: { hours: HourlyPoint[]; wettest: number; className: string; children: (hour: HourlyPoint, index: number) => ReactNode }) {
  return (
    <div className={cn('relative tabular-nums', className)}>
      {hours.map((hour, index) => (
        <span
          key={hour.key}
          className={cn('absolute -translate-x-1/2 whitespace-nowrap', labelVisibility(index, hours.length, wettest))}
          style={{ left: labelPosition(index, hours.length) }}
        >
          {children(hour, index)}
        </span>
      ))}
    </div>
  );
}

export function NextHoursSkeleton() {
  return (
    <div className={cn('w-full animate-pulse rounded-lg bg-white/5', STRIP_HEIGHT)} aria-hidden="true" />
  );
}

/** The next 24 hours as one picture: temperature line above, rain bars below, on a shared time axis. */
export default function NextHours({
  hours: allHours,
  now,
  timeZone = DEFAULT_TIME_ZONE,
  sunrise = null,
  sunset = null,
}: {
  hours: HourlyPoint[];
  now: number;
  timeZone?: string;
  sunrise?: number | null;
  sunset?: number | null;
}) {
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const stripRef = useRef<HTMLElement>(null);
  const isPicked = active != null;

  // A finger neither leaves the strip nor focuses the slider, so only the next tap elsewhere says that it is done.
  useEffect(() => {
    if (!isPicked) return undefined;
    const release = (event: Event) => {
      if (!stripRef.current?.contains(event.target as Node)) setActive(null);
    };
    document.addEventListener('pointerdown', release);
    return () => document.removeEventListener('pointerdown', release);
  }, [isPicked]);

  const hours = useMemo(() => upcomingHours(allHours, now), [allHours, now]);
  const count = hours.length;
  const hasRain = hours.some(isWetHour);
  const { y, min, max, crossesZero } = temperatureScale(hours, hasRain ? LINE_WITH_RAIN : LINE_ALONE);
  if (count < MIN_HOURS) return null;

  const center = (index: number) => ((index + 0.5) / count) * 100;
  const midnight = hours.findIndex((hour) => hour.dayKey !== hours[0].dayKey);
  const rainScale = Math.max(MIN_RAIN_SCALE_MM, ...hours.map((hour) => hour.precipMm ?? 0));
  const barHeight = (hour: HourlyPoint) => Math.max(3, (hour.precipMm! / rainScale) * MAX_BAR_HEIGHT);
  const peak = hours.reduce((best, hour, index) => (isWetHour(hour) && hour.precipMm! >= MIN_LABELLED_MM && (best < 0 || hour.precipMm! > hours[best].precipMm!) ? index : best), -1);
  const chances = hours.map((hour) => (hour.precipProb != null && Math.round(hour.precipProb) >= MIN_LABELLED_PERCENT ? narrowPercent(hour.precipProb) : ''));
  const points = hours.map((hour, index) => (hour.temperature == null ? null : { x: index + 0.5, y: y(hour.temperature) }));
  const [first, last] = [points[0], points[count - 1]];
  // Drawn on to both edges, or the coloured area would end in two walls inside the picture.
  const runs = contiguousRuns([first && { ...first, x: 0 }, ...points, last && { ...last, x: count }]);
  const line = runs.map(monotonePath).join('');
  const area = runs.map((run) => (run.length > 1 ? `${monotonePath(run)}V100H${run[0].x}Z` : '')).join('');
  const stops = temperatureStops(max, min);
  /** Labels are wider than their hour, so they stand above the highest point of the line under them. */
  const labelY = (index: number) => Math.min(...points.slice(Math.max(0, index - 1), index + 2).flatMap((point) => (point ? [point.y] : [])));
  const activeHour = active == null ? null : hours[active];
  const marked = active ?? 0;

  const pick = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const index = Math.floor(((event.clientX - box.left) / box.width) * count);
    setActive(Math.min(count - 1, Math.max(0, index)));
  };

  return (
    <section ref={stripRef} aria-label={`Dalších ${count} hodin`}>
      <h2 className="sr-only">Dalších {count} hodin</h2>
      <div className="@container relative rounded-lg outline-ring has-[:focus-visible]:outline-2">
        <div aria-hidden="true" className={cn('relative flex flex-col', STRIP_HEIGHT)}>
          <div className="absolute inset-0 rounded-lg bg-black/15" style={{ backgroundImage: nightGradient(nightSpans(hours, timeZone, sunrise, sunset), count) }} />

          {/* The reading of the touched hour takes over the day names, so nothing below it moves. */}
          <div className="relative h-7 text-xs leading-7 text-muted-foreground">
            {activeHour ? (
              <p className="truncate px-2 text-sm leading-7 text-foreground tabular-nums">
                <span className="font-semibold">{formatHour(activeHour.time, timeZone)}</span> {hourText(activeHour)}
              </p>
            ) : (
              <>
                {midnight < 0 || midnight > MIN_HOURS_FOR_DAY_NAME ? <span className="absolute left-2">Dnes</span> : null}
                {midnight > 0 && midnight < count - MIN_HOURS_FOR_DAY_NAME ? (
                  <span className="absolute border-l border-foreground/30 pl-1.5" style={{ left: percent((midnight / count) * 100) }}>Zítra</span>
                ) : null}
              </>
            )}
          </div>

          <LabelRow hours={hours} wettest={peak} className="h-8">
            {(hour) => {
              const { Icon } = getWeatherInfo(hourWeatherCode(hour), {
                night: isNightHour(hourOfDay(hour.time, timeZone), sunrise, sunset),
              });
              return <Icon className={cn('size-7 sm:size-8', hour.rain === 'unsure' && 'opacity-60')} />;
            }}
          </LabelRow>

          <div className="relative min-h-0 flex-1 border-b border-foreground/20">
            <svg className="absolute inset-0 size-full" viewBox={`0 0 ${count} 100`} preserveAspectRatio="none">
              <defs>
                {/* A height is a temperature, so the same steps colour the line and fade out under it. */}
                <linearGradient id={`${id}line`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={y(max)} y2={y(min)}>
                  {stops.map(({ offset, color }, index) => <stop key={index} offset={offset} stopColor={color} />)}
                </linearGradient>
                <linearGradient id={`${id}area`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={y(max)} y2="100">
                  <stop offset="0" stopColor={temperatureColor(max)} stopOpacity="0.3" />
                  <stop offset="1" stopColor={temperatureColor(min)} stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={area} fill={`url(#${id}area)`} />
              {crossesZero ? (
                <line x1="0" x2={count} y1={y(0)} y2={y(0)} className="stroke-foreground/45" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
              ) : null}
              <path d={line} fill="none" stroke={`url(#${id}line)`} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
            {crossesZero ? (
              <span className="absolute right-1 -translate-y-full text-[0.6875rem] leading-tight text-muted-foreground" style={{ top: percent(y(0)) }}>0°</span>
            ) : null}
            {activeHour?.temperature == null ? null : (
              <span className="absolute bottom-0 w-px -translate-x-1/2 bg-foreground/50" style={{ left: percent(center(marked)), top: percent(y(activeHour.temperature)) }} />
            )}
            <div className="absolute inset-0 flex items-end">
              {hours.map((hour) => (
                <span key={hour.key} className="flex h-full flex-1 items-end justify-center px-px">
                  {isWetHour(hour) ? (
                    <span className={cn('w-full max-w-6 rounded-t-[3px] bg-info', hour.rain === 'unsure' && 'opacity-45')} style={{ height: percent(barHeight(hour)) }} />
                  ) : null}
                </span>
              ))}
            </div>
            {peak >= 0 ? (
              <span
                className="absolute -translate-x-1/2 pb-0.5 text-xs font-medium whitespace-nowrap tabular-nums"
                style={{ left: percent(Math.min(92, Math.max(8, center(peak)))), bottom: percent(barHeight(hours[peak])) }}
              >
                {formatDecimal(hours[peak].precipMm)} mm
              </span>
            ) : null}
            {hours.map((hour, index) =>
              hour.temperature == null ? null : (
                <span
                  key={hour.key}
                  className={cn('absolute -translate-x-1/2 -translate-y-full pb-1.5 text-sm font-semibold tabular-nums', labelVisibility(index, count, peak))}
                  style={{ left: labelPosition(index, count), top: percent(labelY(index)) }}
                >
                  {formatDegrees(hour.temperature)}
                </span>
              ),
            )}
            {/* The hour in progress, or the touched one. */}
            {hours[marked].temperature == null ? null : (
              <span
                className="absolute size-3 -translate-1/2 rounded-full border-2 border-card transition-[left,top] duration-150 motion-reduce:transition-none"
                style={{ left: percent(center(marked)), top: percent(y(hours[marked].temperature!)), backgroundColor: temperatureColor(hours[marked].temperature!) }}
              />
            )}
          </div>

          {chances.some(Boolean) ? (
            <LabelRow hours={hours} wettest={peak} className="mt-1.5 h-4 text-xs">
              {(hour, index) => (
                <span className={isWetHour(hour) && hour.rain !== 'unsure' ? 'font-medium text-info-foreground' : 'text-muted-foreground'}>{chances[index]}</span>
              )}
            </LabelRow>
          ) : null}
          <LabelRow hours={hours} wettest={peak} className="mt-1 mb-1.5 h-4 text-xs text-muted-foreground">
            {(hour) => formatHour(hour.time, timeZone)}
          </LabelRow>
        </div>

        {/* A native slider gives keyboard and screen-reader access to every hour; the picture stays decorative. */}
        <input
          type="range"
          min={0}
          max={count - 1}
          value={active ?? 0}
          aria-label="Hodina předpovědi"
          aria-valuetext={`${formatHour(hours[active ?? 0].time, timeZone)}: ${hourText(hours[active ?? 0])}`}
          className="absolute inset-0 m-0 size-full cursor-crosshair touch-pan-y opacity-0"
          onChange={(event) => setActive(Number(event.target.value))}
          onPointerDown={pick}
          onPointerMove={pick}
          onPointerLeave={(event) => event.pointerType === 'mouse' && setActive(null)}
          // The browser took the finger over to scroll the page: nobody meant to pick an hour.
          onPointerCancel={() => setActive(null)}
          onBlur={() => setActive(null)}
        />
      </div>
    </section>
  );
}
