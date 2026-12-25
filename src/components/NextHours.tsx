import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { DEFAULT_TIME_ZONE, type HourlyPoint } from '../utils/hourlyForecast';
import { formatDecimal, formatDegrees, formatHour, formatPercent, formatWind, hourOfDay } from '../utils/formatters';
import { hourWeatherCode, isWetHour, upcomingHours } from '../utils/rainOutlook';
import { getWeatherInfo, isNightHour } from '../utils/weatherCodes';

const MIN_HOURS = 3;
/** Fixed floors keep a calm day looking calm instead of stretching noise over the full height. */
const MIN_TEMPERATURE_SPAN = 6;
const MIN_RAIN_SCALE_MM = 2;
/** Less would read "0,0 mm". */
const MIN_LABELLED_MM = 0.05;
const MIN_HOURS_FOR_DAY_NAME = 3;
const TEMPERATURE_TOP = 38;
const TEMPERATURE_BOTTOM = 90;

const percent = (value: number) => `${value.toFixed(2)}%`;

function temperatureScale(hours: HourlyPoint[]) {
  const values = hours.map((hour) => hour.temperature).filter((value): value is number => value != null);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 0;
  const span = Math.max(max - min, MIN_TEMPERATURE_SPAN);
  const top = (max + min) / 2 + span / 2;
  const y = (value: number) => TEMPERATURE_TOP + ((top - value) / span) * (TEMPERATURE_BOTTOM - TEMPERATURE_TOP);
  return { y, crossesZero: min < 0 && max > 0 };
}

/** With a full space, "100 %" touches its neighbours on a 360 px phone. */
function narrowPercent(value: number) {
  return `${Math.round(value)}\u202f%`;
}

/** Every third hour is labelled on a phone, every second one from 620 px and every hour from 960 px. */
function labelVisibility(index: number) {
  const phone = index % 3 === 1 ? '' : 'hidden';
  const middle = index % 2 === 1 ? '@min-[620px]:block' : '@min-[620px]:hidden';
  return cn(phone, middle, '@min-[960px]:block');
}

/** [first hour, number of hours] of each stretch of darkness. */
function nightSpans(hours: HourlyPoint[], timeZone: string, sunrise: number | null, sunset: number | null) {
  const spans: Array<[number, number]> = [];
  hours.forEach((hour, index) => {
    if (!isNightHour(hourOfDay(hour.time, timeZone), sunrise, sunset)) return;
    const last = spans.at(-1);
    if (last && last[0] + last[1] === index) last[1] += 1;
    else spans.push([index, 1]);
  });
  return spans;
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
function LabelRow({ hours, className, children }: { hours: HourlyPoint[]; className: string; children: (hour: HourlyPoint) => ReactNode }) {
  return (
    <div className={cn('relative tabular-nums', className)}>
      {hours.map((hour, index) => (
        <span
          key={hour.key}
          className={cn('absolute -translate-x-1/2 whitespace-nowrap', labelVisibility(index))}
          style={{ left: percent(((index + 0.5) / hours.length) * 100) }}
        >
          {children(hour)}
        </span>
      ))}
    </div>
  );
}

export function NextHoursSkeleton() {
  return (
    <div className="h-57 w-full animate-pulse rounded-lg bg-white/5" aria-hidden="true" />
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
  const { y, crossesZero } = useMemo(() => temperatureScale(hours), [hours]);
  if (hours.length < MIN_HOURS) return null;

  const count = hours.length;
  const center = (index: number) => ((index + 0.5) / count) * 100;
  const midnight = hours.findIndex((hour) => hour.dayKey !== hours[0].dayKey);
  const rainScale = Math.max(MIN_RAIN_SCALE_MM, ...hours.map((hour) => hour.precipMm ?? 0));
  const peak = hours.reduce((best, hour, index) => (isWetHour(hour) && hour.precipMm! >= MIN_LABELLED_MM && (best < 0 || hour.precipMm! > hours[best].precipMm!) ? index : best), -1);
  const nights = nightSpans(hours, timeZone, sunrise, sunset);
  const linePoints = hours.flatMap((hour, index) => (hour.temperature == null ? [] : [`${(index + 0.5).toFixed(1)},${y(hour.temperature).toFixed(1)}`]));
  const activeHour = active == null ? null : hours[active];

  const pick = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const index = Math.floor(((event.clientX - box.left) / box.width) * count);
    setActive(Math.min(count - 1, Math.max(0, index)));
  };

  return (
    <section ref={stripRef} aria-label={`Dalších ${count} hodin`}>
      <h2 className="sr-only">Dalších {count} hodin</h2>
      <div className="@container relative rounded-lg outline-ring has-[:focus-visible]:outline-2">
        <div aria-hidden="true">
          {/* Only the shading is clipped to the round corners: the last labels stick out by a pixel or two. */}
          <div className="absolute inset-0 overflow-hidden rounded-lg">
            {nights.map(([start, length]) => (
              <span
                key={hours[start].key}
                className="absolute inset-y-0 bg-black/25"
                style={{ left: percent((start / count) * 100), width: percent((length / count) * 100) }}
              />
            ))}
            {active == null ? null : (
              <span
                className="absolute inset-y-0 rounded-sm bg-foreground/10"
                style={{ left: percent((active / count) * 100), width: percent(100 / count) }}
              />
            )}
            {midnight > 0 ? (
              <span className="absolute inset-y-0 border-l border-foreground/25" style={{ left: percent((midnight / count) * 100) }} />
            ) : null}
          </div>

          {/* The reading of the touched hour takes over the day names, so nothing below it moves. */}
          <div className="relative h-7 text-xs leading-7 text-muted-foreground">
            {activeHour ? (
              <p className="truncate px-1.5 text-sm leading-7 text-foreground tabular-nums">
                <span className="font-semibold">{formatHour(activeHour.time, timeZone)}</span> {hourText(activeHour)}
              </p>
            ) : (
              <>
                {midnight < 0 || midnight > MIN_HOURS_FOR_DAY_NAME ? <span className="absolute left-1.5">Dnes</span> : null}
                {midnight > 0 && midnight < count - MIN_HOURS_FOR_DAY_NAME ? (
                  <span className="absolute pl-1.5" style={{ left: percent((midnight / count) * 100) }}>Zítra</span>
                ) : null}
              </>
            )}
          </div>

          <LabelRow hours={hours} className="h-8">
            {(hour) => {
              const { Icon } = getWeatherInfo(hourWeatherCode(hour), {
                night: isNightHour(hourOfDay(hour.time, timeZone), sunrise, sunset),
              });
              return <Icon className={cn('size-7 text-foreground/90 sm:size-8', hour.rain === 'unsure' && 'opacity-60')} />;
            }}
          </LabelRow>

          <div className="relative h-18">
            <svg className="absolute inset-0 size-full" viewBox={`0 0 ${count} 100`} preserveAspectRatio="none">
              {crossesZero ? (
                <line x1="0" x2={count} y1={y(0)} y2={y(0)} className="stroke-info/60" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
              ) : null}
              <polyline points={linePoints.join(' ')} fill="none" className="stroke-primary" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
            {crossesZero ? (
              <span className="absolute right-0 -translate-y-full text-[0.6875rem] leading-tight text-info-foreground" style={{ top: percent(y(0)) }}>0°</span>
            ) : null}
            {hours.map((hour, index) =>
              hour.temperature == null ? null : (
                <span
                  key={hour.key}
                  className={cn('absolute -translate-x-1/2 -translate-y-full pb-1 text-sm font-semibold tabular-nums', labelVisibility(index))}
                  style={{ left: percent(center(index)), top: percent(y(hour.temperature)) }}
                >
                  {formatDegrees(hour.temperature)}
                </span>
              ),
            )}
          </div>

          <div className="relative flex h-12 items-end border-b border-foreground/20">
            {hours.map((hour) => (
              <span key={hour.key} className="flex h-full flex-1 items-end px-px">
                {isWetHour(hour) ? (
                  <span className={cn('w-full rounded-t-[3px] bg-info', hour.rain === 'unsure' && 'opacity-45')} style={{ height: percent(Math.max(8, (hour.precipMm! / rainScale) * 72)) }} />
                ) : null}
              </span>
            ))}
            {peak >= 0 ? (
              <span
                className="absolute -translate-x-1/2 pb-0.5 text-xs font-medium whitespace-nowrap tabular-nums"
                style={{
                  left: percent(Math.min(92, Math.max(8, center(peak)))),
                  bottom: percent(Math.max(8, (hours[peak].precipMm! / rainScale) * 72)),
                }}
              >
                {formatDecimal(hours[peak].precipMm)} mm
              </span>
            ) : null}
          </div>

          <LabelRow hours={hours} className="mt-1.5 h-4 text-xs">
            {(hour) => (
              <span className={isWetHour(hour) && hour.rain !== 'unsure' ? 'font-medium text-info-foreground' : 'text-muted-foreground'}>
                {hour.precipProb == null ? '' : narrowPercent(hour.precipProb)}
              </span>
            )}
          </LabelRow>
          <LabelRow hours={hours} className="mt-1 mb-1.5 h-4 text-xs text-muted-foreground">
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
