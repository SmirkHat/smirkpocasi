import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { DEFAULT_TIME_ZONE, type HourlyPoint } from '../utils/hourlyForecast';
import { formatDecimal, formatDegrees, formatHour, formatPercent, formatWind, hourOfDay } from '../utils/formatters';
import { hourWeatherCode, isWetHour, upcomingHours } from '../utils/rainOutlook';
import { nightTemperatureColor, temperatureColor } from '../utils/temperatureColor';
import { getWeatherInfo, isNightHour } from '../utils/weatherCodes';

const MIN_HOURS = 3;
/** The same with and without rain and before the numbers come, so nothing under the strip ever moves. */
const STRIP_HEIGHT = 'h-64';
/** Fixed floors keep a calm day looking calm instead of stretching noise over the full height. */
const MIN_TEMPERATURE_SPAN = 7;
const MIN_RAIN_SCALE_MM = 2;
/** Less would read "0,0 mm". */
const MIN_LABELLED_MM = 0.05;
const MIN_HOURS_FOR_DAY_NAME = 3;
/** Below this a percentage is noise: eight times "3 %" says no more than nothing, and touching the hour still tells it. */
const MIN_LABELLED_PERCENT = 10;
/** Heights of the coldest and the warmest column, in percent. The number needs the room above. */
const COLUMN_HEIGHT = { from: 22, to: 82 };
/** The rest of the lane belongs to the label of the wettest hour. */
const MAX_RAIN_HEIGHT = 58;

const percent = (value: number) => `${value.toFixed(2)}%`;

function temperatureScale(hours: HourlyPoint[]) {
  const values = hours.map((hour) => hour.temperature).filter((value): value is number => value != null);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 0;
  const span = Math.max(max - min, MIN_TEMPERATURE_SPAN);
  const bottom = (max + min) / 2 - span / 2;
  const height = (value: number) => COLUMN_HEIGHT.from + ((value - bottom) / span) * (COLUMN_HEIGHT.to - COLUMN_HEIGHT.from);
  return { height, crossesZero: min < 0 && max > 0 };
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

function rainText(hour: HourlyPoint) {
  const amount = isWetHour(hour) ? `${formatDecimal(hour.precipMm)} mm` : null;
  const probability = hour.precipProb == null ? null : formatPercent(hour.precipProb);
  if (!amount) return probability ? `srážky ${probability}` : 'beze srážek';
  return probability ? `${amount} (${probability})` : amount;
}

function hourText(hour: HourlyPoint) {
  if (hour.temperature == null) return 'zatím bez předpovědi';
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

/**
 * The next 24 hours as one picture on a shared time axis: a column for the temperature of each hour, in the colour of
 * that temperature and darker at night, and rain hanging down from the same line.
 */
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
  const count = hours.length;
  if (count < MIN_HOURS) return null;

  const { height, crossesZero } = temperatureScale(hours);
  const isNight = (hour: HourlyPoint) => isNightHour(hourOfDay(hour.time, timeZone), sunrise, sunset);
  const midnight = hours.findIndex((hour) => hour.dayKey !== hours[0].dayKey);
  const rainScale = Math.max(MIN_RAIN_SCALE_MM, ...hours.map((hour) => hour.precipMm ?? 0));
  const rainHeight = (hour: HourlyPoint) => Math.max(8, (hour.precipMm! / rainScale) * MAX_RAIN_HEIGHT);
  const peak = hours.reduce((best, hour, index) => (isWetHour(hour) && hour.precipMm! >= MIN_LABELLED_MM && (best < 0 || hour.precipMm! > hours[best].precipMm!) ? index : best), -1);
  const chances = hours.map((hour) => (hour.precipProb != null && Math.round(hour.precipProb) >= MIN_LABELLED_PERCENT ? narrowPercent(hour.precipProb) : ''));
  /** Labels are wider than their hour, so they stand above the highest of the columns under them. */
  const labelHeight = (index: number) =>
    Math.max(...hours.slice(Math.max(0, index - 1), index + 2).flatMap((hour) => (hour.temperature == null ? [] : [height(hour.temperature)])));
  const activeHour = active == null ? null : hours[active];

  const pick = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const index = Math.floor(((event.clientX - box.left) / box.width) * count);
    setActive(Math.min(count - 1, Math.max(0, index)));
  };

  return (
    <section ref={stripRef} aria-label={`Dalších ${count} hodin`}>
      <h2 className="sr-only">Dalších {count} hodin</h2>
      <div className="@container relative outline-ring has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-4">
        <div aria-hidden="true" className={cn('relative flex flex-col', STRIP_HEIGHT)}>
          {/* The reading of the touched hour takes over the day names, so nothing below it moves. */}
          <div className="relative h-7 text-sm leading-7">
            {activeHour ? (
              <p key={activeHour.key} className="motion-fade truncate tabular-nums">
                <span className="font-semibold">{formatHour(activeHour.time, timeZone)}</span> {hourText(activeHour)}
              </p>
            ) : (
              <>
                {midnight < 0 || midnight > MIN_HOURS_FOR_DAY_NAME ? <span className="absolute left-0 font-semibold">Dnes</span> : null}
                {midnight > 0 && midnight < count - MIN_HOURS_FOR_DAY_NAME ? (
                  <span className="absolute font-semibold" style={{ left: percent((midnight / count) * 100) }}>Zítra</span>
                ) : null}
              </>
            )}
          </div>

          <LabelRow hours={hours} wettest={peak} className="h-8">
            {(hour) => {
              if (hour.weatherCode == null) return null;
              const { Icon } = getWeatherInfo(hourWeatherCode(hour), { night: isNight(hour) });
              return <Icon className={hour.rain === 'unsure' ? 'size-7 opacity-60 sm:size-8' : 'size-7 sm:size-8'} />;
            }}
          </LabelRow>

          <div className="relative min-h-0 flex-1">
            <div className="absolute inset-0 flex items-end gap-px sm:gap-0.5">
              {hours.map((hour, index) => (
                <span
                  key={hour.key}
                  className={cn(
                    'min-w-0 flex-1 transition-[height,background-color] duration-(--t-base) ease-(--ease-out)',
                    hour.temperature == null && 'bg-foreground/15',
                  )}
                  style={
                    hour.temperature == null
                      ? { height: '2px' }
                      : {
                          height: percent(height(hour.temperature)),
                          backgroundColor: index === active ? 'var(--foreground)' : (isNight(hour) ? nightTemperatureColor : temperatureColor)(hour.temperature),
                        }
                  }
                />
              ))}
            </div>
            {crossesZero ? (
              <span className="absolute inset-x-0 border-t border-foreground/70 transition-[bottom,opacity] duration-(--t-base) ease-(--ease-out)" style={{ bottom: percent(height(0)) }}>
                <span className="absolute right-1 -translate-y-full bg-background px-1 pb-0.5 text-xs leading-tight">0°</span>
              </span>
            ) : null}
            {hours.map((hour, index) =>
              hour.temperature == null ? null : (
                <span
                  key={hour.key}
                  className={cn('absolute -translate-x-1/2 text-base leading-none font-semibold tabular-nums transition-[bottom,opacity] duration-(--t-base) ease-(--ease-out)', labelVisibility(index, count, peak))}
                  style={{ left: labelPosition(index, count), bottom: percent(labelHeight(index)) }}
                >
                  {/* On its own ground, because the line of zero runs behind it. */}
                  <span className="mb-1 block bg-background px-0.5">{formatDegrees(hour.temperature)}</span>
                </span>
              ),
            )}
          </div>

          {peak >= 0 ? (
            <div className="relative h-8">
              <div className="absolute inset-0 flex items-start gap-px sm:gap-0.5">
                {hours.map((hour) => (
                  <span key={hour.key} className="flex h-full min-w-0 flex-1">
                    {isWetHour(hour) ? (
                      <span className={cn('w-full transition-[height,background-color] duration-(--t-base) ease-(--ease-out)', hour.rain === 'unsure' ? 'bg-info/45' : 'bg-info')} style={{ height: percent(rainHeight(hour)) }} />
                    ) : null}
                  </span>
                ))}
              </div>
              <span
                className="absolute -translate-x-1/2 pt-0.5 text-xs leading-none font-semibold whitespace-nowrap text-info-foreground tabular-nums transition-[top,left,opacity] duration-(--t-base) ease-(--ease-out)"
                style={{ left: percent(Math.min(92, Math.max(8, ((peak + 0.5) / count) * 100))), top: percent(rainHeight(hours[peak])) }}
              >
                {formatDecimal(hours[peak].precipMm)} mm
              </span>
            </div>
          ) : null}

          {chances.some(Boolean) ? (
            <LabelRow hours={hours} wettest={peak} className="mt-1.5 h-4 text-xs">
              {(hour, index) => (
                <span className={isWetHour(hour) && hour.rain !== 'unsure' ? 'font-semibold text-info-foreground' : 'text-muted-foreground'}>{chances[index]}</span>
              )}
            </LabelRow>
          ) : null}
          <LabelRow hours={hours} wettest={peak} className="mt-1.5 h-4 text-xs text-muted-foreground">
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
