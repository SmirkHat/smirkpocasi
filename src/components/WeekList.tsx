import type { ReactNode } from 'react';
import { IconChevronDownFilled } from '@/components/ui/icons';
import { cn } from '@/lib/utils';
import { dayOutlook, type DayOutlook } from '../utils/dayOutlook';
import { formatDay, formatDegrees, formatPercent, formatRainAmount, formatTime } from '../utils/formatters';
import type { ForecastDay } from '../utils/hourlyForecast';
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
    <span className="text-right text-sm leading-tight tabular-nums">
      {probability == null ? null : <span className="sr-only">šance na srážky v jedné hodině až </span>}
      {probability == null ? null : (
        <span className={amount == null ? 'text-muted-foreground' : 'font-semibold text-info-foreground'}>
          {formatPercent(probability)}
        </span>
      )}
      {amount == null ? null : (
        <span className="block text-xs whitespace-nowrap text-info-foreground">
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

/** One cell for each degree between the lowest and the highest temperature, in the colour of that degree. */
function DegreeBar({ day, scale }: { day: DayOutlook; scale: Scale }) {
  if (day.tempMin == null || day.tempMax == null) return null;
  const min = Math.round(day.tempMin);
  const cells = Array.from({ length: Math.round(day.tempMax) - min + 1 }, (_, index) => min + index);
  const share = (degrees: number) => `${((degrees / scale.degrees) * 100).toFixed(2)}%`;
  return (
    <span className="flex h-full transition-[margin-left,width] duration-(--t-base) ease-(--ease-out)" style={{ marginLeft: share(min - scale.from), width: share(cells.length) }}>
      {cells.map((degrees) => <span key={degrees} className="flex-1" style={{ backgroundColor: temperatureColor(degrees) }} />)}
    </span>
  );
}

function TemperatureRange({ day, scale }: { day: DayOutlook; scale: Scale }) {
  return (
    // Beside the bar on wide screens, above it on a phone, where the bar needs the whole width to be readable.
    <span className="flex min-w-0 flex-wrap items-center justify-between gap-y-1.5 pl-2 tabular-nums sm:flex-nowrap sm:gap-x-3 sm:pl-0">
      <span className="text-base leading-tight text-muted-foreground sm:w-9 sm:text-right">
        <span className="sr-only">nejníž </span>
        {formatDegrees(day.tempMin)}
      </span>
      <span className="order-last h-2 w-full bg-foreground/10 sm:order-none sm:w-auto sm:flex-1" aria-hidden="true">
        <DegreeBar day={day} scale={scale} />
      </span>
      {/* On a phone the error stands before the maximum: a third line would make the rows of the week uneven. */}
      <span className="flex flex-row-reverse items-baseline gap-1.5 text-base leading-tight font-semibold sm:block sm:w-9">
        <span>
          <span className="sr-only">, nejvýš </span>
          {formatDegrees(day.tempMax)}
        </span>
        {day.tempMaxError == null ? null : (
          <span className="block text-xs font-normal text-muted-foreground">
            <span aria-hidden="true">±{day.tempMaxError}°</span>
            <span className="sr-only">, s chybou do {day.tempMaxError}°</span>
          </span>
        )}
      </span>
    </span>
  );
}

function DayRow({ id, outlook, label, night, scale, open, onToggle, children }: {
  id: string;
  outlook: DayOutlook;
  label: string;
  night: boolean;
  scale: Scale;
  open: boolean;
  onToggle?: () => void;
  children: ReactNode;
}) {
  const info = getWeatherInfo(outlook.weatherCode, { night });
  const { label: condition } = getWeatherInfo(outlook.briefRainCode ?? outlook.weatherCode);
  const panelId = `${DAY_PANEL_PREFIX}${id}`;
  const isKnown = outlook.weatherCode != null;

  return (
    <li className="border-t border-border first:border-0">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="press-row grid min-h-15 grid-cols-[5.375rem_2rem_2.75rem_minmax(0,1fr)_1rem] items-center gap-x-2 text-left sm:grid-cols-[8rem_2.25rem_3.5rem_minmax(0,1fr)_1.25rem] sm:gap-x-3"
        >
          <span className="min-w-0">
            <span className="block text-base leading-tight font-semibold">{label}</span>
            <span className="line-clamp-3 text-xs leading-tight text-muted-foreground">{isKnown ? conditionText(condition, outlook.rainPart) : '\u00a0'}</span>
          </span>
          {isKnown ? <info.Icon className="size-8" aria-hidden="true" /> : <span />}
          <RainCell probability={outlook.probability} amount={outlook.amount} />
          <TemperatureRange day={outlook} scale={scale} />
          <IconChevronDownFilled className={cn('size-4 text-muted-foreground transition-transform duration-(--t-base) ease-(--ease-out) sm:size-5', open && 'rotate-180')} aria-hidden="true" />
        </button>
      </h3>
      {open ? <div id={panelId} className="motion-panel pt-1 pb-4">{children}</div> : null}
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

  return (
    <div data-slot="card" className="relative bg-card px-4 pt-5 pb-2 text-card-foreground sm:rounded-2xl sm:px-6 sm:pt-6">
      <h2 className="text-xl leading-none font-semibold">
        Týden
        {clocksDiffer(now, timeZone) ? <span className="text-sm font-normal text-muted-foreground"> v místním čase</span> : null}
      </h2>
      {note ? <p className="mt-2 text-sm text-pretty">{note}</p> : null}
      <ul className="mt-2">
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
              open={openKey === day.key}
              onToggle={onToggle && (() => onToggle(day.key))}
            >
              {renderDay?.(day, outlook, label)}
            </DayRow>
          );
        })}
      </ul>
      {footer}
    </div>
  );
}
