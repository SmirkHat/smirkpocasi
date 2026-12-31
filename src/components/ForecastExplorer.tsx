import { useMemo, useState, type ReactNode } from 'react';
import { useHeldRow } from '../hooks/useHeldRow';
import { Tabs, TabsList, TabsPanel, TabsTab } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import {
  DAILY_EXTREME_MARGIN,
  DEFAULT_TIME_ZONE,
  type ForecastDay,
  type HourlyCalculation,
  type HourlyCalculations,
  type HourlyPoint,
} from '../utils/hourlyForecast';
import { againstNormal } from '../utils/againstNormal';
import { rainAxisTop } from '../utils/chartScale';
import { dayRainTotal, type DayOutlook, type DayRain } from '../utils/dayOutlook';
import { MIN_SHOWN_MM } from '../utils/fallenRain';
import { hasWetAmount } from '../utils/rainOutlook';
import { ROBUST_FIELD } from '../utils/robustAggregate';
import {
  formatClock,
  formatDay,
  formatDecimal,
  formatDegrees,
  formatHour,
  formatPercent,
  formatPrecipitation,
  formatRainAmount,
  formatTemperature,
  formatWind,
  formatWindDirection,
} from '../utils/formatters';
import { temperatureColor } from '../utils/temperatureColor';
import { wordsForDay, type WrittenForecast } from '../utils/writtenForecast';
import { HourlyChart } from './charts/HourlyChart';
import { SourceFavicon } from './FieldSources';
import { sourcePublisher } from './sourceMarks';
import { WeekList } from './WeekList';
import { WrittenWords } from './WrittenWords';

type TabId = 'temp' | 'precip' | 'wind';

type CalculationKey = keyof HourlyCalculations;

type ForecastSourceMeta = {
  id: string;
  name?: string;
  url?: string | null;
};

const EMPTY_SERIES_NAMES: Record<string, string> = {};
const EMPTY_SOURCE_META: ForecastSourceMeta[] = [];
const NO_WORDS: WrittenForecast[] = [];
const HOUR_MS = 60 * 60 * 1000;
/** Below this the axis would stretch hundredths of a millimetre over the full height. */
const MIN_PRECIP_SCALE_MM = 2;
/** The same for all three, so that nothing under the chart moves when another is chosen. */
const CHART_HEIGHT = 176;
const CHART_MARGIN = { top: 24, right: 34, left: 0 };
const BARS = { type: 'bars', radius: 4, maxWidth: 40 } as const;
/** Closer peaks of rain are one spell. */
const HOURS_BETWEEN_PEAKS = 3;

const calculationConfig: Record<
  TabId,
  Array<{
    key: CalculationKey;
    label: string;
    format: (value: number | null) => string;
  }>
> = {
  temp: [{ key: 'temperature', label: 'Teplota', format: formatTemperature }],
  precip: [
    { key: 'precipMm', label: 'Srážky', format: formatPrecipitation },
    { key: 'precipProb', label: 'Pravděpodobnost', format: formatPercent },
  ],
  wind: [
    { key: 'windSpeed', label: 'Rychlost', format: formatWind },
    { key: 'windDirection', label: 'Směr', format: formatWindDirection },
  ],
};

const calculationMethodLabel = {
  'robust-mean': 'robustní vážený průměr',
  'weighted-mean': 'vážený průměr',
  'circular-mean': 'kruhový vážený průměr',
};

function chartRows(hours: HourlyPoint[], timeZone: string) {
  return hours.map((hour) => ({
    key: hour.key,
    label: formatHour(hour.time, timeZone),
    fullLabel: `${formatDay(hour.time, timeZone)} ${formatHour(hour.time, timeZone)}`,
    temperature: hour.temperature,
    precipMm: hour.precipMm,
    isMeasured: hour.isMeasured,
    precipProb: hour.precipProb,
    windSpeed: hour.windSpeed,
    windDirection: hour.windDirection,
    calculations: hour.calculations,
    precipLabel: hasWetAmount(hour) ? formatDecimal(hour.precipMm, hour.precipMm! >= 10 ? 0 : 1) : '',
  }));
}

function formatShift(shift: number) {
  return `${shift < 0 ? '' : '+'}${formatDecimal(shift)} °C`;
}

function formatWeight(weight: number) {
  return Number(weight).toLocaleString('cs-CZ', { maximumFractionDigits: 2 });
}

function ForecastCalculationSection({
  calculation,
  label,
  formatValue,
  sourceNames,
}: {
  calculation?: HourlyCalculation;
  label: string;
  formatValue: (value: number | null) => string;
  sourceNames: Record<string, string>;
}) {
  if (!calculation?.inputs.length) return null;

  return (
    <section className="border-t border-border pt-2 first:border-0 first:pt-0">
      <div className="flex items-baseline justify-between gap-3 font-semibold">
        <span>{label}</span>
        <span>{formatValue(calculation.result)}</span>
      </div>
      <p className="mt-0.5 text-muted-foreground">
        {calculation.isMeasured ? 'naměřeno radarem a srážkoměry ČHMÚ, modely čekaly:' : calculationMethodLabel[calculation.method]}
        {calculation.withRadar ? ', upravený podle radaru' : null}
        {calculation.observedShift ? `, z toho měření stanic ${formatShift(calculation.observedShift)}` : null}
        {calculation.isCurrent ? ', přepočteno na tuto chvíli' : null}
      </p>
      <div className="mt-1.5 flex flex-col gap-y-1">
        {calculation.inputs.map((input, index) => (
          <div
            className={cn('flex min-w-0 items-baseline justify-between gap-3', !input.included && 'text-muted-foreground')}
            key={`${input.source}-${index}`}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              {sourcePublisher(input.source) ? <SourceFavicon sourceId={input.source} className="size-4" /> : null}
              <span className={cn('truncate', !input.included && 'line-through')}>{sourceNames[input.source] || input.source}</span>
            </span>
            <span className="shrink-0">
              {input.exclusionReason === 'outlier' ? 'odlehlé · ' : ''}
              {input.exclusionReason === 'invalid' ? 'mimo rozsah · ' : ''}
              <span className="text-muted-foreground">váha {formatWeight(input.weight)} · </span>
              <span className={cn(!input.included && 'line-through')}>{formatValue(input.value)}</span>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function ForecastCalculationTooltip({
  row,
  tab,
  sourceNames,
}: {
  row: ChartRow;
  tab: TabId;
  sourceNames: Record<string, string>;
}) {
  const calculations = row.calculations();

  return (
    <div className="max-h-[50vh] w-80 max-w-[calc(100vw-4rem)] overflow-y-auto overscroll-contain rounded-lg border border-input bg-popover px-3 py-2 text-xs text-popover-foreground tabular-nums sm:max-h-[70vh]">
      <div className="mb-2 font-semibold">{row.fullLabel}</div>
      <div className="flex flex-col gap-2">
        {calculationConfig[tab].map((metric) => (
          <ForecastCalculationSection
            calculation={calculations[metric.key]}
            formatValue={metric.format}
            key={metric.key}
            label={metric.label}
            sourceNames={sourceNames}
          />
        ))}
      </div>
    </div>
  );
}

type ChartRow = ReturnType<typeof chartRows>[number];

function showHour(index: number, spacing: number) {
  const step = spacing >= 14 ? 3 : spacing >= 10.5 ? 4 : 6;
  return index % step === 0;
}

/** The wettest hour of each spell: a number on every third hour named random ones and stood on their neighbours. */
function rainPeaks(rows: ChartRow[]) {
  const peaks: number[] = [];
  const wettestFirst = rows.map((row, index) => ({ index, mm: row.precipLabel ? row.precipMm : 0 })).filter(({ mm }) => mm > 0).sort((a, b) => b.mm - a.mm);
  for (const { index, mm } of wettestFirst) {
    const isHighest = [rows[index - 1], rows[index + 1]].every((beside) => !beside || (beside.precipMm ?? 0) <= mm);
    if (isHighest && peaks.every((peak) => Math.abs(peak - index) >= HOURS_BETWEEN_PEAKS)) peaks.push(index);
  }
  return peaks;
}

function rainReading(rows: ChartRow[], rain: DayRain | null, timeZone: string) {
  if (!rain) return { value: '—', caption: 'bez údajů' };
  const { total, measured, past } = rain;
  const value = formatRainAmount(total);
  if (measured) {
    const until = formatClock(new Date(measured.until), timeZone);
    const amount = measured.mm < MIN_SHOWN_MM ? 'téměř bez srážek' : `asi ${formatRainAmount(measured.mm)}`;
    return { value, caption: 'za den', detail: `Do ${until} ${amount}`, source: 'Radar a srážkoměry ČHMÚ' };
  }
  const peak = rows.reduce<ChartRow | null>((best, row) => (row.precipMm ?? 0) > (best?.precipMm ?? 0) ? row : best, null);
  const detail = past >= MIN_SHOWN_MM
    ? `Zbývá ${formatRainAmount(Math.max(0, total - past))}`
    : peak?.precipLabel ? `Nejvíc kolem ${peak.label}` : undefined;
  return { value, caption: 'za den', detail };
}

function dayReading(day: ForecastDay, rows: ChartRow[], tab: TabId, now: number, timeZone: string) {
  if (tab === 'precip') return rainReading(rows, dayRainTotal(day, now), timeZone);
  const field = tab === 'wind' ? 'windSpeed' : 'temperature';
  const values = rows.flatMap((row) => row[field] ?? []);
  if (!values.length) return { value: '—', caption: 'bez údajů' };
  const max = Math.max(...values);
  const min = Math.min(...values);
  const hour = rows.find((row) => row[field] === max)?.label;
  const varies = Math.round(max) !== Math.round(min);
  if (tab === 'wind') {
    return {
      value: varies ? `${Math.round(min)}–${formatWind(max)}` : formatWind(max),
      caption: 'za den',
      detail: varies ? `Nejsilnější kolem ${hour}` : undefined,
    };
  }
  const low = formatDegrees(day.tempMin ?? min);
  const high = formatDegrees(day.tempMax ?? max);
  return {
    value: low === high ? high : `${low} až ${high}`,
    caption: 'za den',
    detail: varies ? `Nejtepleji kolem ${hour}` : undefined,
  };
}

function hourReading(row: ChartRow, tab: TabId) {
  const caption = row.label;
  if (tab === 'temp') return { value: formatTemperature(row.temperature), caption };
  if (tab === 'wind') return { value: formatWind(row.windSpeed), caption, detail: formatWindDirection(row.windDirection) };
  return {
    value: formatPrecipitation(row.precipMm),
    caption,
    detail: row.isMeasured ? 'Měření ČHMÚ' : row.precipProb == null ? undefined : `Šance ${formatPercent(row.precipProb)}`,
  };
}

function DayChart({ day, rows, now, showCalculations, sourceNames, tab, timeZone }: {
  day: ForecastDay;
  rows: ChartRow[];
  now: number;
  showCalculations: boolean;
  sourceNames: Record<string, string>;
  tab: TabId;
  timeZone: string;
}) {
  const summary = dayReading(day, rows, tab, now, timeZone);
  const nowIndex = day.hours.findIndex((hour) => hour.time.getTime() <= now && now < hour.time.getTime() + HOUR_MS);
  const common = {
    height: CHART_HEIGHT,
    margin: CHART_MARGIN,
    labels: rows.map((row) => row.label),
    nowIndex,
    showLabel: showHour,
    reading: (index: number | null) => index == null ? summary : hourReading(rows[index], tab),
    tooltip: showCalculations ? (index: number) => (
      <ForecastCalculationTooltip row={rows[index]} sourceNames={sourceNames} tab={tab} />
    ) : undefined,
    interactiveTooltip: showCalculations,
  };

  if (tab === 'temp') {
    return (
      <HourlyChart
        {...common}
        label="Hodinová teplota"
        values={rows.map((row) => row.temperature)}
        formatTick={formatDegrees}
        color={temperatureColor}
        mark={BARS}
        valueLabels={rows.map((row) => formatDegrees(row.temperature))}
        showValue={showHour}
      />
    );
  }
  if (tab === 'precip') {
    const peak = Math.max(...rows.map((row) => row.precipMm ?? 0));
    const peaks = rainPeaks(rows);
    return (
      <HourlyChart
        {...common}
        label="Hodinové srážky v milimetrech"
        values={rows.map((row) => row.precipMm)}
        max={rainAxisTop(peak, MIN_PRECIP_SCALE_MM)}
        formatTick={(value) => formatDecimal(value, 1, { trim: true })}
        color="var(--info)"
        mark={BARS}
        valueLabels={rows.map((row) => row.precipLabel)}
        showValue={(index) => peaks.includes(index)}
      />
    );
  }
  return (
    <HourlyChart
      {...common}
      label="Hodinový vítr v kilometrech za hodinu"
      values={rows.map((row) => row.windSpeed)}
      formatTick={(value) => `${Math.round(value)}`}
      color="var(--foreground)"
      mark={{ type: 'line', width: 2 }}
      valueLabels={rows.map((row) => (row.windSpeed == null ? '' : `${Math.round(row.windSpeed)}`))}
      showValue={showHour}
      windFrom={rows.map((row) => row.windDirection)}
    />
  );
}

type ForecastSourceStat = {
  id: string;
  name: string;
  url: string | null;
  weight: number;
  included: number;
  total: number;
  excluded: number;
};

function summarizeForecastSources(
  day: ForecastDay,
  tab: TabId,
  sourceNames: Record<string, string>,
  sourceUrls: Record<string, string | null>,
): ForecastSourceStat[] {
  const stats = new Map<string, ForecastSourceStat>();

  for (const hour of day.hours) {
    const calculations = hour.calculations();
    for (const metric of calculationConfig[tab]) {
      for (const input of calculations[metric.key].inputs) {
        const current = stats.get(input.source) || {
          id: input.source,
          name: sourceNames[input.source] || input.source,
          url: sourceUrls[input.source] || null,
          weight: input.weight,
          included: 0,
          total: 0,
          excluded: 0,
        };
        current.total += 1;
        current.included += input.included ? 1 : 0;
        current.excluded += input.included ? 0 : 1;
        stats.set(input.source, current);
      }
    }
  }

  return [...stats.values()].sort(
    (a, b) => b.included - a.included || b.weight - a.weight || a.name.localeCompare(b.name, 'cs'),
  );
}

function dailyCalculationCopy(day: ForecastDay, tab: TabId) {
  if (tab === 'temp') {
    const count = day.hours.filter((hour) => hour.temperature != null).length;
    return `Denní ${formatTemperature(day.tempMin)} / ${formatTemperature(day.tempMax)} = minimum / maximum z ${count} hodinových výsledků, rozšířené na obou koncích o ${formatPercent(DAILY_EXTREME_MARGIN * 100)} denního rozpětí. Skutečné extrémy totiž přijdou mezi celými hodinami a každý model je čeká jindy.`;
  }
  if (tab === 'precip') {
    const amounts = day.hours.flatMap((hour) => hour.precipMm ?? []);
    // With the radar, the hour in progress holds only the rain that is still to come.
    const past = (day.precipSum ?? 0) - amounts.reduce((sum, mm) => sum + mm, 0);
    const measured = day.hours.filter((hour) => hour.isMeasured).length;
    return `Denní úhrn ${formatPrecipitation(day.precipSum)} = součet ${amounts.length} hodinových výsledků${measured ? ` (${measured} naměřených)` : ''}${past >= 0.05 ? ` a ${formatPrecipitation(past)} za uplynulou část této hodiny` : ''}.`;
  }
  return null;
}

/** Written when somebody opens it: formatting a number for it at module scope held the first weather up by 100 ms on a phone. */
function calculationExplanation(tab: TabId) {
  const texts: Record<TabId, string> = {
    temp: `Teploty modelů vážíme podle zdroje. Od čtyř hodnot vyřazujeme odlehlé teploty s tolerancí nejméně ${ROBUST_FIELD.temperature.tolerance} °C. Pro nejbližší hodiny průměr upravujeme podle měření stanic. Vliv měření postupně klesá.`,
    precip: `Množství srážek i jejich pravděpodobnost počítáme váženým průměrem. Od čtyř hodnot vyřazujeme odlehlé údaje s tolerancí nejméně ${ROBUST_FIELD.precipitation.tolerance} mm a ${ROBUST_FIELD.precipitationProbability.tolerance} procentních bodů. Pod ${formatPrecipitation(ROBUST_FIELD.precipitation.floor)} počítáme hodinu jako suchou. Pravděpodobnost upravujeme podle měření. Při předpovědi 50 % pršelo asi ve 30 % hodin.`,
    wind: `Rychlost větru počítáme váženým průměrem. Filtr odlehlých hodnot má toleranci nejméně ${ROBUST_FIELD.windSpeed.tolerance} km/h. Při výpočtu směru má silnější vítr větší váhu.`,
  };
  return texts[tab];
}

export function HourlyComparison({ day, source, tab, timeZone, now }: {
  day: ForecastDay;
  source: { id: string; name: string };
  tab: TabId;
  timeZone: string;
  now: number;
}) {
  const metrics = calculationConfig[tab];
  const rows = day.hours.flatMap((hour) => {
    if (hour.time.getTime() < now) return [];
    const calculations = hour.calculations();
    const values = metrics.map(({ key }) => {
      const input = calculations[key].inputs.find((entry) => entry.source === source.id);
      return input?.exclusionReason === 'invalid' ? null : input?.value ?? null;
    });
    if (!values.some((value, i) => value != null && hour[metrics[i].key] != null)) return [];
    return [{ hour, values }];
  });
  if (!rows.length) return <p role="status">Pro zbývající hodiny nemá tento zdroj srovnatelná data.</p>;

  return (
    <div className="max-h-60 overflow-auto rounded-xl bg-background/60 px-3" tabIndex={0} role="region" aria-label="Hodinové srovnání">
      <table className="w-full table-fixed text-right tabular-nums">
        <caption className="sr-only">{metrics.map(({ label }) => label).join(', ')} po hodinách</caption>
        <thead className="sticky top-0 bg-background text-foreground">
          <tr>
            <th className="w-12 py-2 text-left font-medium" scope="col">Čas</th>
            <th className="font-medium" scope="col">SmirkPočasí</th>
            <th className="wrap-anywhere py-2 pl-2 font-medium" scope="col">{source.name}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ hour, values }) => (
            <tr key={hour.key} className="border-t border-border">
              <th className="py-2 text-left font-normal" scope="row">{formatHour(hour.time, timeZone)}</th>
              <td className="text-foreground">{metrics.map(({ key, format }) => format(hour[key])).join(' · ')}</td>
              <td>{metrics.map(({ format }, i) => format(values[i])).join(' · ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ForecastCalculationPanel({
  day,
  tab,
  sourceNames,
  sourceUrls,
  timeZone,
  now,
}: {
  day: ForecastDay;
  tab: TabId;
  sourceNames: Record<string, string>;
  sourceUrls: Record<string, string | null>;
  timeZone: string;
  now: number;
}) {
  const stats = useMemo(
    () => summarizeForecastSources(day, tab, sourceNames, sourceUrls),
    [day, tab, sourceNames, sourceUrls],
  );
  const dailyCopy = dailyCalculationCopy(day, tab);
  const [compared, setCompared] = useState('');
  const source = stats.find((entry) => entry.id === compared);

  return (
    <section className="border-t border-foreground/12 pt-4 text-xs text-muted-foreground" aria-label="Zdroje a výpočet předpovědi">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h4 className="text-sm font-semibold text-foreground">Výpočet předpovědi</h4>
        {stats.length > 0 ? (
          <select
            aria-label="Porovnat předpověď se zdrojem"
            className="min-h-10 max-w-full rounded-lg bg-background px-2 text-sm text-foreground focus-visible:outline-ring sm:max-w-60"
            value={source?.id ?? ''}
            onChange={(event) => setCompared(event.target.value)}
          >
            <option value="">Porovnat se zdrojem</option>
            {stats.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
        ) : null}
      </div>
      {source ? (
        <div className="my-3">
          <HourlyComparison day={day} source={source} tab={tab} timeZone={timeZone} now={now} />
        </div>
      ) : null}
      <p className="mt-1 leading-relaxed text-pretty">
        {calculationExplanation(tab)} Hranicí je vyšší ze základní tolerance a čtyřnásobku MAD.
        Pokud by filtr vyřadil většinu hodnot, ponecháme všechny.
      </p>
      {dailyCopy ? <p className="mt-2 leading-relaxed text-pretty">{dailyCopy}</p> : null}

      <ul className="mt-3 tabular-nums sm:columns-2 sm:gap-x-6" aria-label="Modely použité ve vybraném dni">
        {stats.map((source) => (
          <li key={source.id} className="flex break-inside-avoid items-baseline justify-between gap-3 border-t border-foreground/12 py-1.5">
            <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
              <SourceFavicon sourceId={source.id} url={source.url} name={source.name} className="size-4" />
              {source.url ? (
                <a className="min-w-0 wrap-anywhere underline underline-offset-4" href={source.url} rel="noreferrer" target="_blank">
                  {source.name}
                </a>
              ) : (
                <span className="min-w-0 wrap-anywhere">{source.name}</span>
              )}
            </span>
            <span className="shrink-0">
              váha {formatWeight(source.weight)} · {source.included}/{source.total} vstupů
              {source.excluded ? <span className="text-foreground"> · vyřazeno {source.excluded}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-pretty">
        Přesné hodnoty, váhy a případně vyřazené vstupy se zobrazí po najetí nebo klepnutí na bod grafu.
      </p>
    </section>
  );
}

/** The same numbers as in the row: 8° ±3° is "between 5° and 11°". */
function maximumRange({ tempMax, tempMaxError }: DayOutlook) {
  if (tempMax == null || tempMaxError == null) return null;
  const max = Math.round(tempMax);
  return `S 80% pravděpodobností bude maximum mezi ${formatDegrees(max - tempMaxError)} a ${formatDegrees(max + tempMaxError)}.`;
}

function ChartNote({ children }: { children: ReactNode }) {
  return children ? <p className="mt-2 text-sm text-pretty text-muted-foreground">{children}</p> : null;
}

/** Equal thirds. The invisible edge makes up the 44 px a finger needs. */
const TAB_CLASS = 'h-10 min-w-0 flex-1 basis-0 text-sm sm:h-9';

function DayDetail({
  day,
  outlook,
  label,
  now,
  timeZone,
  tab,
  onTabChange,
  normalNote,
  words,
  showCalculations,
  sourceNames,
  sourceUrls,
}: {
  day: ForecastDay;
  outlook: DayOutlook;
  label: string;
  now: number;
  timeZone: string;
  tab: TabId;
  onTabChange: (tab: TabId) => void;
  normalNote: string | null;
  words: WrittenForecast[];
  showCalculations: boolean;
  sourceNames: Record<string, string>;
  sourceUrls: Record<string, string | null>;
}) {
  const rows = useMemo(() => chartRows(day.hours, timeZone), [day, timeZone]);

  return (
    <div className="flex flex-col gap-4">
      <Tabs className="gap-3" value={tab} onValueChange={(value) => onTabChange(value as TabId)}>
        <TabsList aria-label={`Co ukázat: ${label}`} className="w-full bg-background/80 p-1 [&>[data-slot=tab-indicator]]:bg-input/80">
          <TabsTab className={TAB_CLASS} value="temp">Teplota</TabsTab>
          <TabsTab className={TAB_CLASS} value="precip">Srážky</TabsTab>
          <TabsTab className={TAB_CLASS} value="wind">Vítr</TabsTab>
        </TabsList>

        {(['temp', 'precip', 'wind'] as const).map((metric) => (
          <TabsPanel key={metric} value={metric}>
            <DayChart day={day} rows={rows} now={now} showCalculations={showCalculations} sourceNames={sourceNames} tab={metric} timeZone={timeZone} />
            {metric === 'temp' ? <ChartNote>{[normalNote, maximumRange(outlook)].filter(Boolean).join(' ')}</ChartNote> : null}
          </TabsPanel>
        ))}
      </Tabs>

      <WrittenWords words={words} />

      {showCalculations ? (
        <ForecastCalculationPanel day={day} sourceNames={sourceNames} sourceUrls={sourceUrls} tab={tab} now={now} timeZone={timeZone} />
      ) : null}
    </div>
  );
}

/** The week as a list; a day opens its hourly charts right where it was tapped. */
export default function ForecastExplorer({
  days,
  now,
  timeZone = DEFAULT_TIME_ZONE,
  isEvening = false,
  normalMaxima = null,
  writtenForecast = NO_WORDS,
  notes = [],
  footer = null,
  seriesNames = EMPTY_SERIES_NAMES,
  sourceMeta = EMPTY_SOURCE_META,
  showCalculations = false,
}: {
  /** From today on. */
  days: ForecastDay[];
  now: number;
  timeZone?: string;
  /** The rest of today is night. */
  isEvening?: boolean;
  /** Normal daily maximum of the twelve months, where it is known. */
  normalMaxima?: number[] | null;
  /** What ČHMÚ's meteorologists wrote for the place. */
  writtenForecast?: WrittenForecast[];
  /** What is worth knowing before reading the list; nothing on an ordinary day. */
  notes?: Array<string | null>;
  footer?: ReactNode;
  seriesNames?: Record<string, string>;
  sourceMeta?: ForecastSourceMeta[];
  showCalculations?: boolean;
}) {
  const sourceNames = useMemo(
    () => ({
      ...seriesNames,
      ...Object.fromEntries(sourceMeta.map((source) => [source.id, source.name || source.id])),
    }),
    [seriesNames, sourceMeta],
  );
  const sourceUrls = useMemo(
    () => ({
      openmeteo: 'https://open-meteo.com/en/docs',
      ...Object.fromEntries(sourceMeta.map((source) => [source.id, source.url || null])),
    }),
    [sourceMeta],
  );
  const [chosenTab, setChosenTab] = useState<TabId | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const holdRow = useHeldRow(openKey);

  return (
    <WeekList
      days={days}
      now={now}
      timeZone={timeZone}
      isEvening={isEvening}
      notes={notes}
      footer={footer}
      openKey={openKey}
      onToggle={(key) => {
        holdRow(key);
        setOpenKey((current) => (current === key ? null : key));
      }}
      renderDay={(day, outlook, label) => (
        <DayDetail
          day={day}
          outlook={outlook}
          label={label}
          now={now}
          timeZone={timeZone}
          // An empty rain chart answers nothing, so a dry day opens on temperature.
          tab={chosenTab ?? (outlook.amount == null ? 'temp' : 'precip')}
          onTabChange={setChosenTab}
          normalNote={againstNormal({ day, normalMaxima, now, timeZone })}
          words={wordsForDay(writtenForecast, day.key, now)}
          showCalculations={showCalculations}
          sourceNames={sourceNames}
          sourceUrls={sourceUrls}
        />
      )}
    />
  );
}
