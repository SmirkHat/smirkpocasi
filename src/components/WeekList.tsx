import type { ReactNode } from 'react';
import { Card, CardHeader, CardPanel, CardTitle } from '@/components/ui/card';
import { IconChevronDownFilled } from '@/components/ui/icons';
import { cn } from '@/lib/utils';
import { dayOutlook, type DayOutlook } from '../utils/dayOutlook';
import { formatDay, formatDegrees, formatPercent, formatRainAmount, formatTime } from '../utils/formatters';
import type { ForecastDay } from '../utils/hourlyForecast';
import { upcomingHours } from '../utils/rainOutlook';
import { temperatureColor } from '../utils/temperatureColor';
import { getWeatherInfo } from '../utils/weatherCodes';

/** Also names the day for a tap that came before the app was there, see src/early/main.tsx. */
export const DAY_PANEL_PREFIX = 'den-';

function dayLabel(day: ForecastDay, index: number, timeZone: string, partial: boolean) {
  if (index === 0) return partial ? 'Zbytek dne' : 'Dnes';
  if (index === 1) return 'Zítra';
  return formatDay(day.date, timeZone);
}

/** "Déšť v noci": when it falls matters more here than "slabý", which the millimetres say as well. */
function conditionText(label: string, rainPart: string | null) {
  if (!rainPart) return label;
  const kind = label.replace(/^Slab[ýé] /u, '');
  return `${kind.charAt(0).toUpperCase()}${kind.slice(1)} ${rainPart}`;
}

function RainCell({ probability, amount }: { probability: number | null; amount: number | null }) {
  return (
    <span className="text-right text-sm leading-5 whitespace-nowrap tabular-nums">
      {probability == null ? null : <span className="sr-only">šance na srážky v jedné hodině až </span>}
      {probability == null ? null : (
        <span className={amount == null ? 'text-muted-foreground' : 'font-semibold text-info-foreground'}>
          {formatPercent(probability)}
        </span>
      )}
      {amount == null ? null : (
        <span className="block text-xs text-info-foreground">
          <span className="sr-only">{probability == null ? '' : ', '}srážky </span>
          {formatRainAmount(amount)}
        </span>
      )}
    </span>
  );
}

/** The same scale for all days, in whole degrees, because the bar is made of them. */
type Scale = { from: number; degrees: number };

function weekScale(outlooks: DayOutlook[]): Scale {
  const temperatures = outlooks.flatMap((day) => [day.tempMin, day.tempMax]).filter((value): value is number => value != null);
  if (!temperatures.length) return { from: 0, degrees: 1 };
  const from = Math.round(Math.min(...temperatures));
  return { from, degrees: Math.round(Math.max(...temperatures)) - from + 1 };
}

/** On a shorter bar the dot would hide what it points at. */
const MIN_DEGREES_FOR_DOT = 4;

/** One cell for each degree between the lowest and the highest temperature, in the colour of that degree. */
function DegreeBar({ day, scale, current }: { day: DayOutlook; scale: Scale; current: number | null }) {
  if (day.tempMin == null || day.tempMax == null) return null;
  const min = Math.round(day.tempMin);
  const cells = Array.from({ length: Math.round(day.tempMax) - min + 1 }, (_, index) => min + index);
  const share = (degrees: number) => `${((degrees / scale.degrees) * 100).toFixed(2)}%`;
  const currentCell = current == null ? -1 : cells.indexOf(Math.round(current));
  return (
    <>
      {/* In a wide week one degree is narrower than the bar is high, so the least it gets is a dot. */}
      <span className="flex h-full min-w-1.5 overflow-hidden rounded-full transition-[margin-left,width] duration-(--t-slow) ease-(--ease-out)" style={{ marginLeft: share(min - scale.from), width: share(cells.length) }}>
        {cells.map((degrees) => <span key={degrees} className="flex-1" style={{ backgroundColor: temperatureColor(degrees) }} />)}
      </span>
      {currentCell >= 0 && cells.length >= MIN_DEGREES_FOR_DOT ? (
        <span className="absolute top-1/2 size-3 -translate-1/2 rounded-full border-2 border-card bg-foreground transition-[left] duration-(--t-slow) ease-(--ease-out)" style={{ left: share(min - scale.from + currentCell + 0.5) }} />
      ) : null}
    </>
  );
}

function TemperatureRange({ day, scale, current }: { day: DayOutlook; scale: Scale; current: number | null }) {
  return (
    // Beside the bar on wide screens, above it on a phone, where the bar needs the whole width to be readable.
    <span className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-1 gap-y-1.5 pl-1 leading-5 tabular-nums min-[24rem]:pl-2.5 sm:flex-nowrap sm:items-center sm:gap-x-3 sm:pl-0">
      <span className="text-muted-foreground sm:w-9 sm:text-right">
        <span className="sr-only">nejníž </span>
        {formatDegrees(day.tempMin)}
      </span>
      <span className="relative order-last h-1.5 w-full rounded-full bg-foreground/7 sm:order-none sm:w-auto sm:flex-1" aria-hidden="true">
        <DegreeBar day={day} scale={scale} current={current} />
      </span>
      {/* On a phone the error stands before the maximum: a third line would make the rows of the week uneven. */}
      <span className="flex flex-row-reverse items-baseline gap-1 font-semibold sm:block sm:w-9">
        <span>
          <span className="sr-only">, nejvýš </span>
          {formatDegrees(day.tempMax)}
        </span>
        {day.tempMaxError == null ? null : (
          <span className="block text-xs leading-4 font-normal text-muted-foreground">
            <span aria-hidden="true">±{day.tempMaxError}°</span>
            <span className="sr-only">, s chybou do {day.tempMaxError}°</span>
          </span>
        )}
      </span>
    </span>
  );
}

function DayRow({ id, outlook, label, night, scale, current, open, hasLine, onToggle, children }: {
  id: string;
  outlook: DayOutlook;
  label: string;
  night: boolean;
  scale: Scale;
  /** Temperature of this moment, today only. */
  current: number | null;
  open: boolean;
  /** Not next to an opened day, whose own surface sets it apart. */
  hasLine: boolean;
  onToggle?: () => void;
  children: ReactNode;
}) {
  const info = getWeatherInfo(outlook.weatherCode, { night });
  const { label: condition } = getWeatherInfo(outlook.briefRainCode ?? outlook.weatherCode);
  const panelId = `${DAY_PANEL_PREFIX}${id}`;
  const isKnown = outlook.weatherCode != null;

  return (
    <li className={cn('-mx-2 rounded-lg px-2', open && 'bg-foreground/5')}>
      <div className={cn('border-t', hasLine ? 'border-border' : 'border-transparent')} />
      <h3 className="text-sm min-[22.5rem]:text-base">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="group press-row grid grid-cols-[4.75rem_1.5rem_2.625rem_minmax(0,1fr)_0.875rem] items-baseline gap-x-1.5 py-3 text-left min-[22.5rem]:grid-cols-[5.375rem_1.75rem_2.625rem_minmax(0,1fr)_0.875rem] min-[22.5rem]:gap-x-2 min-[24rem]:grid-cols-[6rem_2rem_2.75rem_minmax(0,1fr)_0.875rem] sm:grid-cols-[10rem_2.25rem_3.5rem_minmax(0,1fr)_1.25rem] sm:items-center sm:gap-x-3"
        >
          <span className="min-w-0">
            <span className="block leading-5 font-semibold">{label}</span>
            <span className="line-clamp-3 text-xs leading-4 text-muted-foreground">{isKnown ? conditionText(condition, outlook.rainPart) : '\u00a0'}</span>
          </span>
          {isKnown ? <info.Icon className="h-9.5 w-full self-start sm:h-8 sm:self-center" aria-hidden="true" /> : <span />}
          <RainCell probability={outlook.probability} amount={outlook.amount} />
          <TemperatureRange day={outlook} scale={scale} current={current} />
          <IconChevronDownFilled
            className={cn(
              'mt-3 size-3.5 self-start transition-[transform,color] duration-(--t-base) ease-(--ease-out) group-hover:text-foreground sm:mt-0 sm:size-4 sm:self-center sm:justify-self-end',
              open ? 'rotate-180 text-foreground' : 'text-muted-foreground',
            )}
            aria-hidden="true"
          />
        </button>
      </h3>
      {open ? <div id={panelId} className="motion-panel pt-1 pb-3">{children}</div> : null}
    </li>
  );
}

/** A visitor whose clock differs from the place's has to know which one the chart follows. */
function clocksDiffer(now: number, timeZone: string) {
  return formatTime(new Date(now), timeZone) !== formatTime(new Date(now));
}

/** The week as a list. What an opened day shows is up to the page, which loads it only then. */
export function WeekList({ days, now, timeZone, isEvening = false, notes = [], openKey = null, onToggle, renderDay, footer = null }: {
  /** From today on. */
  days: ForecastDay[];
  now: number;
  timeZone: string;
  /** The rest of today is night, so its picture shows the moon. */
  isEvening?: boolean;
  /** What is worth knowing before reading the list; nothing on an ordinary day. */
  notes?: Array<string | null>;
  openKey?: string | null;
  onToggle?: (key: string) => void;
  renderDay?: (day: ForecastDay, outlook: DayOutlook, label: string) => ReactNode;
  footer?: ReactNode;
}) {
  const outlooks = days.map((day) => dayOutlook(day, now, timeZone));
  const scale = weekScale(outlooks);
  const note = notes.filter(Boolean).join(' ');
  const openIndex = openKey == null ? -1 : days.findIndex((day) => day.key === openKey);

  return (
    <Card>
      <CardHeader>
        <CardTitle render={<h2 />}>
          Týden
          {clocksDiffer(now, timeZone) ? <span className="text-sm font-normal tracking-normal text-muted-foreground"> v místním čase</span> : null}
        </CardTitle>
        {note ? <p className="text-sm text-pretty">{note}</p> : null}
      </CardHeader>
      <CardPanel>
        {/* The rows bring their own space, also around their tint. */}
        <ul className="-mt-1 -mb-2">
          {days.map((day, index) => {
            const outlook = outlooks[index];
            const label = dayLabel(day, index, timeZone, outlook.partial);
            return (
              <DayRow
                key={day.key}
                id={day.key}
                outlook={outlook}
                label={label}
                night={isEvening && index === 0}
                scale={scale}
                current={index === 0 ? (upcomingHours(day.hours, now, 1)[0]?.temperature ?? null) : null}
                open={index === openIndex}
                hasLine={index > 0 && index !== openIndex && index - 1 !== openIndex}
                onToggle={onToggle && (() => onToggle(day.key))}
              >
                {renderDay?.(day, outlook, label)}
              </DayRow>
            );
          })}
        </ul>
        {/* What the page puts here may turn out to have nothing to say. */}
        {footer ? <div className={cn('mt-2 -mb-2 border-t empty:hidden', openIndex === days.length - 1 ? 'border-transparent' : 'border-border')}>{footer}</div> : null}
      </CardPanel>
    </Card>
  );
}
