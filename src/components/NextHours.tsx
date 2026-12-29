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
/** Below this a percentage is noise: eight times "3 %" says no more than nothing, and touching the hour still tells it. */
const MIN_LABELLED_PERCENT = 10;
/** Heights of the coldest and the warmest column, in percent. The number needs the room above. */
const COLUMN_HEIGHT = { from: 22, to: 82 };
/** The rest of the lane belongs to the label of the wettest hour. */
const MAX_RAIN_HEIGHT = 50;
/** Parts today from tomorrow, also where there is no room for their names. */
const MIDNIGHT_GAP = 'ml-0.5 sm:ml-1';
const FADE = 'transition-opacity duration-(--t-fast) ease-(--ease-out)';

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

/** The middle of an hour, except that a label at the very edge would stick out by a few pixels. */
function labelPosition(index: number, count: number, halfWidth = '1.1rem') {
  return `clamp(${halfWidth}, ${percent(((index + 0.5) / count) * 100)}, 100% - ${halfWidth})`;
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

/** The name of a day needs three hours of room on a phone, four on the narrowest, two on a tablet and one on a wide screen. */
function dayNameVisibility(hours: number) {
  if (hours >= 4) return '';
  if (hours === 3) return '@max-[18rem]:hidden';
  return cn('hidden', hours === 2 && '@min-[560px]:block', hours === 1 && '@min-[960px]:block');
}

/** The line parts two names, so it is there only where the first one is. */
function dayLineVisibility(hoursBefore: number) {
  if (hoursBefore >= 4) return 'border-l pl-2';
  if (hoursBefore === 3) return '@min-[18rem]:border-l @min-[18rem]:pl-2';
  return hoursBefore === 2 ? '@min-[560px]:border-l @min-[560px]:pl-2' : '@min-[960px]:border-l @min-[960px]:pl-2';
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

/** While one hour is picked, the others step back. */
const steppedBack = (index: number, active: number | null) => active != null && index !== active && 'opacity-40';

/** One value per hour, each centred under the hour it belongs to and describing nothing but that hour. */
function LabelRow({ hours, wettest, active, className, children }: { hours: HourlyPoint[]; wettest: number; active: number | null; className: string; children: (hour: HourlyPoint, index: number) => ReactNode }) {
  return (
    <div className={cn('relative tabular-nums', className)}>
      {hours.map((hour, index) => (
        <span
          key={hour.key}
          className={cn('absolute -translate-x-1/2 whitespace-nowrap', FADE, steppedBack(index, active), labelVisibility(index, hours.length, wettest))}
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
    <section ref={stripRef} aria-label={`Dalších ${count} hodin`} className="rounded-2xl bg-card p-4 outline-ring max-[22rem]:px-3 has-[:focus-visible]:outline-2 sm:p-5">
      <h2 className="sr-only">Dalších {count} hodin</h2>
      <div className="@container relative">
        <div aria-hidden="true" className={cn('relative flex flex-col', STRIP_HEIGHT)}>
          {/* The reading of the touched hour takes over the day names, so nothing below it moves. */}
          <div className="relative h-7 text-sm leading-6">
            {activeHour ? (
              <p className="motion-fade truncate tabular-nums">
                <span className="mr-1 font-semibold">{formatHour(activeHour.time, timeZone)}</span> {hourText(activeHour)}
              </p>
            ) : (
              <>
                <span className={cn('absolute left-0 font-semibold', dayNameVisibility(midnight < 0 ? count : midnight))}>Dnes</span>
                {midnight > 0 ? (
                  <span className={cn('absolute border-input font-semibold', dayLineVisibility(midnight), dayNameVisibility(count - midnight))} style={{ left: percent((midnight / count) * 100) }}>Zítra</span>
                ) : null}
              </>
            )}
          </div>

          <LabelRow hours={hours} wettest={peak} active={active} className="h-8">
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
                    'min-w-0 flex-1 transition-[height,background-color,opacity] duration-(--t-base) ease-(--ease-out)',
                    hour.temperature == null ? 'bg-foreground/15' : 'rounded-t-[3px] sm:rounded-t-[5px]',
                    index === midnight && MIDNIGHT_GAP,
                    steppedBack(index, active),
                  )}
                  style={
                    hour.temperature == null
                      ? { height: '2px' }
                      : {
                          height: percent(height(hour.temperature)),
                          backgroundColor: (isNight(hour) && index !== active ? nightTemperatureColor : temperatureColor)(hour.temperature),
                        }
                  }
                />
              ))}
            </div>
            {crossesZero ? (
              <span className="absolute inset-x-0 border-t border-foreground/50 transition-[bottom] duration-(--t-base) ease-(--ease-out)" style={{ bottom: percent(height(0)) }}>
                {/* In the margin of the card, where no column and no other number is in its way. */}
                <span className="absolute left-full -translate-y-1/2 pl-0.5 text-xs leading-none text-muted-foreground">0°</span>
              </span>
            ) : null}
            {hours.map((hour, index) =>
              hour.temperature == null ? null : (
                <span
                  key={hour.key}
                  className={cn('absolute -translate-x-1/2 text-base leading-none font-semibold tabular-nums @max-[18rem]:text-sm/none transition-[bottom] duration-(--t-base) ease-(--ease-out)', labelVisibility(index, count, peak))}
                  style={{ left: labelPosition(index, count), bottom: percent(labelHeight(index)) }}
                >
                  {/* On its own ground, because the line of zero runs behind it. */}
                  <span className="mb-1 block bg-card px-0.5">
                    <span className={cn(FADE, steppedBack(index, active))}>{formatDegrees(hour.temperature)}</span>
                  </span>
                </span>
              ),
            )}
          </div>

          {peak >= 0 ? (
            <div className="relative mt-0.5 h-7">
              <div className="absolute inset-0 flex items-start gap-px sm:gap-0.5">
                {hours.map((hour, index) => (
                  <span key={hour.key} className={cn('flex h-full min-w-0 flex-1', FADE, index === midnight && MIDNIGHT_GAP, steppedBack(index, active))}>
                    {isWetHour(hour) ? (
                      <span className={cn('w-full rounded-b-[3px] transition-[height,background-color] duration-(--t-base) ease-(--ease-out)', hour.rain === 'unsure' ? 'bg-info/45' : 'bg-info')} style={{ height: percent(rainHeight(hour)) }} />
                    ) : null}
                  </span>
                ))}
              </div>
              <span
                className={cn('absolute -translate-x-1/2 pt-1 text-xs leading-none font-semibold whitespace-nowrap text-info-foreground tabular-nums transition-[top,left,opacity] duration-(--t-base) ease-(--ease-out)', steppedBack(peak, active))}
                style={{ left: labelPosition(peak, count, '1.4rem'), top: percent(rainHeight(hours[peak])) }}
              >
                {formatDecimal(hours[peak].precipMm)} mm
              </span>
            </div>
          ) : null}

          {chances.some(Boolean) ? (
            <LabelRow hours={hours} wettest={peak} active={active} className="mt-1.5 h-4 text-xs @max-[18rem]:tracking-tighter">
              {(hour, index) => (
                <span className={isWetHour(hour) && hour.rain !== 'unsure' ? 'font-semibold text-info-foreground' : 'text-muted-foreground'}>{chances[index]}</span>
              )}
            </LabelRow>
          ) : null}
          <LabelRow hours={hours} wettest={peak} active={active} className="mt-1.5 h-4 text-xs text-muted-foreground @max-[18rem]:tracking-tighter">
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
