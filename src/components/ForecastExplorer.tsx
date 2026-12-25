import { useMemo, useState, type ReactNode } from 'react';
import { HiChevronDown } from 'react-icons/hi2';
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from '@/components/ui/card';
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
import { dayOutlook, dayRainTotal, type DayOutlook, type DayRain } from '../utils/dayOutlook';
import { MIN_SHOWN_MM, fallenText } from '../utils/fallenRain';
import { hasWetAmount } from '../utils/rainOutlook';
import { ROBUST_FIELD } from '../utils/robustAggregate';
import {
  formatDay,
  formatDecimal,
  formatRainAmount,
  formatDegrees,
  formatHour,
  formatPercent,
  formatPrecipitation,
  formatTemperature,
  formatTime,
  formatWind,
  formatWindDirection,
} from '../utils/formatters';
import { temperatureColor, temperatureStops } from '../utils/temperatureColor';
import { getWeatherInfo } from '../utils/weatherCodes';
import { wordsForDay, type WrittenForecast } from '../utils/writtenForecast';
import { ChartTooltip } from './charts/ChartTooltip';
import { HourlyChart } from './charts/HourlyChart';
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
const CHART_HEIGHT = 200;
const CHART_MARGIN = { top: 28, right: 12, left: 28 };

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

function temperatureGradient(min: number | null, max: number | null) {
  if (min == null || max == null) return undefined;
  return `linear-gradient(90deg, ${temperatureStops(min, max).map(({ offset, color }) => `${color} ${offset * 100}%`).join(', ')})`;
}

function TemperatureRange({ day, weekMin, weekSpan }: { day: DayOutlook; weekMin: number; weekSpan: number }) {
  const start = Number.isFinite(day.tempMin) ? (day.tempMin! - weekMin) / weekSpan : 0;
  const end = Number.isFinite(day.tempMax) ? (day.tempMax! - weekMin) / weekSpan : 1;
  const width = Math.min(1 - start, Math.max(0.08, end - start));

  return (
    // Beside the bar on wide screens, above it on a phone, where the bar needs the whole width to be readable.
    <span className="flex min-w-0 flex-wrap items-center justify-between gap-y-1.5 pl-2 tabular-nums sm:flex-nowrap sm:gap-x-3 sm:pl-0">
      <span className="text-base leading-tight text-muted-foreground sm:w-9 sm:text-right">
        <span className="sr-only">nejníž </span>
        {formatDegrees(day.tempMin)}
      </span>
      <span className="order-last h-1.5 w-full rounded-full bg-foreground/10 sm:order-none sm:w-auto sm:flex-1" aria-hidden="true">
        <span
          className="block h-full rounded-full"
          style={{ marginLeft: `${start * 100}%`, width: `${width * 100}%`, backgroundImage: temperatureGradient(day.tempMin, day.tempMax) }}
        />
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

function DayRow({
  id,
  outlook,
  label,
  weekMin,
  weekSpan,
  open,
  onToggle,
  children,
}: {
  id: string;
  outlook: DayOutlook;
  label: string;
  weekMin: number;
  weekSpan: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const info = getWeatherInfo(outlook.weatherCode);
  const { label: condition } = getWeatherInfo(outlook.briefRainCode ?? outlook.weatherCode);
  const panelId = `den-${id}`;

  return (
    <li className="border-t border-border/70 first:border-0">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="press-row grid min-h-14 grid-cols-[4.75rem_2rem_2.75rem_minmax(0,1fr)_1rem] items-center gap-x-2 text-left sm:grid-cols-[8rem_2.25rem_3.5rem_minmax(0,1fr)_1.25rem] sm:gap-x-3"
        >
          <span className="min-w-0">
            <span className="block text-sm font-semibold sm:text-base">{label}</span>
            <span className="line-clamp-3 text-xs leading-tight text-muted-foreground">{conditionText(condition, outlook.rainPart)}</span>
          </span>
          <info.Icon className="size-8 text-foreground/90" aria-hidden="true" />
          <RainCell probability={outlook.probability} amount={outlook.amount} />
          <TemperatureRange day={outlook} weekMin={weekMin} weekSpan={weekSpan} />
          <HiChevronDown className={cn('size-4 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none sm:size-5', open && 'rotate-180')} aria-hidden="true" />
        </button>
      </h3>
      {open ? (
        <div id={panelId} className="anim-unfold">
          <div className="pt-1 pb-4">{children}</div>
        </div>
      ) : null}
    </li>
  );
}

function chartRows(hours: HourlyPoint[], timeZone: string) {
  return hours.map((hour) => ({
    key: hour.key,
    label: formatHour(hour.time, timeZone),
    fullLabel: `${formatDay(hour.time, timeZone)} ${formatHour(hour.time, timeZone)}`,
    temperature: hour.temperature,
    precipMm: hour.precipMm ?? 0,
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
    <section className="border-t border-border/70 pt-2 first:border-0 first:pt-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-semibold text-foreground">{label}</span>
        <span className="font-semibold tabular-nums text-foreground">{formatValue(calculation.result)}</span>
      </div>
      <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
        {calculation.isMeasured ? 'naměřeno radarem a srážkoměry ČHMÚ, modely čekaly:' : calculationMethodLabel[calculation.method]}
        {calculation.withRadar ? ', upravený podle radaru' : null}
        {calculation.observedShift ? `, z toho měření stanic ${formatShift(calculation.observedShift)}` : null}
        {calculation.isCurrent ? ', přepočteno na tuto chvíli' : null}
      </p>
      <div className="mt-1.5 grid gap-x-4 gap-y-1 sm:grid-cols-2">
        {calculation.inputs.map((input, index) => (
          <div
            className={cn(
              'flex min-w-0 items-baseline justify-between gap-2 tabular-nums',
              input.included ? 'text-muted-foreground' : 'text-destructive-foreground line-through',
            )}
            key={`${input.source}-${index}`}
          >
            <span className="min-w-0 truncate">{sourceNames[input.source] || input.source}</span>
            <span className="shrink-0">
              {formatValue(input.value)} · váha {formatWeight(input.weight)}
              {input.exclusionReason === 'outlier' ? ' · odlehlé' : ''}
              {input.exclusionReason === 'invalid' ? ' · mimo rozsah' : ''}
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
    <div className="max-h-[50vh] w-80 max-w-[calc(100vw-3rem)] overflow-y-auto overscroll-contain rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-md sm:max-h-[70vh] sm:w-[36rem]">
      <div className="mb-2 font-medium text-foreground">{row.fullLabel}</div>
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

type ChartProps = {
  rows: ChartRow[];
  /** Position of the hour in progress, -1 on other days. */
  nowIndex: number;
  showCalculations: boolean;
  sourceNames: Record<string, string>;
};

/** "0, 3, 6" because "0:00 3:00 6:00" collide on a phone. */
function axisLabels(rows: ChartRow[]) {
  return rows.map((row) => row.label.split(':')[0]);
}

/** Google-style density. */
function isEvery3h(index: number) {
  return index % 3 === 0;
}

function WindArrow({ degrees }: { degrees: number | null | undefined }) {
  if (degrees == null || !Number.isFinite(degrees)) {
    return <span className="inline-block size-3 rounded-full bg-muted-foreground/30" aria-hidden="true" />;
  }
  return (
    <span
      className="inline-flex size-4 items-center justify-center text-muted-foreground"
      // Degrees say where the wind comes from, so an arrow that points down at 0° already points downwind.
      style={{ transform: `rotate(${degrees}deg)` }}
      aria-hidden="true"
    >
      ↓
    </span>
  );
}

function hourTooltip({ rows, showCalculations, sourceNames }: ChartProps, tab: TabId, color: (row: ChartRow) => string | undefined, text: (row: ChartRow) => string | null) {
  return function HourTooltip(index: number) {
    const row = rows[index];
    if (showCalculations) return <ForecastCalculationTooltip row={row} sourceNames={sourceNames} tab={tab} />;
    const formatted = text(row);
    return <ChartTooltip active label={row.label} payload={[{ value: formatted, color: color(row) }]} formatter={() => formatted} />;
  };
}

function TempChart(props: ChartProps) {
  const { rows, nowIndex, showCalculations } = props;
  return (
    <HourlyChart
      label="Hodinová teplota"
      height={CHART_HEIGHT}
      margin={CHART_MARGIN}
      labels={axisLabels(rows)}
      nowIndex={nowIndex}
      showLabel={isEvery3h}
      values={rows.map((row) => row.temperature)}
      formatTick={formatDegrees}
      color={temperatureColor}
      mark={{ type: 'line', width: 2.5, filled: true, dotStroke: 'var(--card)' }}
      // The first label would sit on the axis numbers.
      valueLabels={rows.map((row, index) => (index ? formatDegrees(row.temperature) : ''))}
      tooltip={hourTooltip(props, 'temp', (row) => (row.temperature == null ? undefined : temperatureColor(row.temperature)), (row) =>
        row.temperature == null ? null : `Teplota: ${formatTemperature(row.temperature)}`,
      )}
      interactiveTooltip={showCalculations}
    />
  );
}

function PrecipChart(props: ChartProps) {
  const { rows, nowIndex, showCalculations } = props;
  const peak = Math.max(...rows.map((row) => row.precipMm));

  return (
    <HourlyChart
      label="Hodinové srážky v milimetrech"
      height={CHART_HEIGHT}
      margin={CHART_MARGIN}
      labels={axisLabels(rows)}
      nowIndex={nowIndex}
      showLabel={isEvery3h}
      values={rows.map((row) => row.precipMm)}
      max={rainAxisTop(peak, MIN_PRECIP_SCALE_MM)}
      formatTick={(value) => formatDecimal(value, 1, { trim: true })}
      color="var(--info)"
      mark={{ type: 'bars', radius: 3, maxWidth: 18, opacity: () => 1 }}
      valueLabels={rows.map((row) => row.precipLabel)}
      valueLabelGap={6}
      tooltip={hourTooltip(props, 'precip', () => 'var(--info)', (row) =>
        row.isMeasured
          ? `Spadlo: ${formatPrecipitation(row.precipMm)}`
          : `Srážky: ${formatPrecipitation(row.precipMm)}, pravděpodobnost ${formatPercent(row.precipProb)}`,
      )}
      interactiveTooltip={showCalculations}
    />
  );
}

function WindChart(props: ChartProps) {
  const { rows, nowIndex, showCalculations } = props;

  return (
    <div className="space-y-3">
      <HourlyChart
        label="Hodinový vítr"
        height={160}
        margin={CHART_MARGIN}
        labels={axisLabels(rows)}
      nowIndex={nowIndex}
        showLabel={isEvery3h}
        values={rows.map((row) => row.windSpeed)}
        formatTick={(value) => `${Math.round(value)}`}
        // Colours stand for temperature and rain, so wind has none.
        color="var(--foreground)"
        mark={{ type: 'line', width: 2.25, dotStroke: 'var(--card)' }}
        tooltip={hourTooltip(props, 'wind', () => 'var(--foreground)', (row) =>
          row.windSpeed == null ? null : `Vítr: ${formatWind(row.windSpeed)}`,
        )}
        interactiveTooltip={showCalculations}
      />

      <div className="grid grid-cols-8 gap-1 sm:grid-cols-8" aria-hidden="true">
        {rows
          .filter((_, index) => index % 3 === 0)
          .slice(0, 8)
          .map((row) => (
            <div key={row.key} className="flex flex-col items-center gap-1 text-center">
              <span className="text-xs font-semibold tabular-nums text-foreground">
                {row.windSpeed == null ? '—' : `${Math.round(row.windSpeed)}`}
              </span>
              <WindArrow degrees={row.windDirection} />
              <span className="text-xs text-muted-foreground">{row.label}</span>
            </div>
          ))}
      </div>
    </div>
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
    temp: `Hodinový bod je robustní vážený průměr: vzdálené hodnoty se přitáhnou k ostatním, takže jeden model výsledek neodtáhne. V nejbližších hodinách se přičte slábnoucí rozdíl mezi tím, co právě měří stanice, a tím, co pro tuto chvíli čekaly modely. Při alespoň 4 vstupech se odlehlé teploty vyřadí s minimální tolerancí ${ROBUST_FIELD.temperature.tolerance} °C.`,
    precip: `Srážky i pravděpodobnost jsou vážené průměry. Při alespoň 4 vstupech se vyřadí jen odlehlé hodnoty, s minimální tolerancí ${ROBUST_FIELD.precipitation.tolerance} mm, respektive ${ROBUST_FIELD.precipitationProbability.tolerance} procentních bodů. Hodina, na kterou po zprůměrování zbude méně než ${formatPrecipitation(ROBUST_FIELD.precipitation.floor)}, platí za suchou. Pravděpodobnost se nakonec sníží, protože zdroje slibují déšť častěji, než přijde: z hodin, kterým daly 50 %, jich ve skutečnosti pršelo asi 30 %.`,
    wind: `Rychlost je robustní vážený průměr s minimální tolerancí filtru ${ROBUST_FIELD.windSpeed.tolerance} km/h. Směr je kruhový průměr vážený rychlostí větru, takže slabý vítr ho skoro neovlivní.`,
  };
  return texts[tab];
}

function ForecastCalculationPanel({
  day,
  tab,
  sourceNames,
  sourceUrls,
}: {
  day: ForecastDay;
  tab: TabId;
  sourceNames: Record<string, string>;
  sourceUrls: Record<string, string | null>;
}) {
  const stats = useMemo(
    () => summarizeForecastSources(day, tab, sourceNames, sourceUrls),
    [day, tab, sourceNames, sourceUrls],
  );
  const dailyCopy = dailyCalculationCopy(day, tab);

  return (
    <section
      className="rounded-lg border border-border/70 bg-muted/25 p-3"
      aria-label="Zdroje a výpočet předpovědi"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground">Výpočet předpovědi</h3>
        <span className="text-[0.6875rem] text-muted-foreground">Zdroje: {stats.length}</span>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        {calculationExplanation(tab)} Odlehlost = max(základní tolerance, 4× MAD); pokud by po filtru
        zůstala menšina vstupů, filtr se nepoužije.
      </p>
      {dailyCopy ? <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{dailyCopy}</p> : null}

      <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Modely použité ve vybraném dni">
        {stats.map((source) => {
          const content = (
            <>
              <span className="font-medium text-foreground">{source.name}</span>
              <span>váha {formatWeight(source.weight)}</span>
              <span>{source.included}/{source.total} vstupů</span>
              {source.excluded ? <span className="text-destructive-foreground">−{source.excluded}</span> : null}
            </>
          );
          const className =
            'inline-flex flex-wrap items-center gap-x-1.5 rounded-md border border-border/65 bg-background/60 px-2 py-1 text-[0.6875rem] text-muted-foreground';
          const title =
            `${source.name}: váha ${formatWeight(source.weight)}, ve výpočtu ${source.included} z ${source.total} vstupů` +
            (source.excluded ? `, vyřazeno ${source.excluded}` : '');

          return (
            <li key={source.id}>
              {source.url ? (
                <a
                  className={cn(className, 'transition-colors hover:border-foreground/30 hover:bg-muted/70')}
                  href={source.url}
                  rel="noreferrer"
                  target="_blank"
                  title={title}
                >
                  {content}
                </a>
              ) : (
                <span className={className} title={title}>
                  {content}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[0.6875rem] text-muted-foreground">
        Přesné hodnoty, váhy a případně vyřazené vstupy se zobrazí po najetí nebo klepnutí na bod grafu.
      </p>
    </section>
  );
}

/** A visitor whose clock differs from the place's has to know which one the chart follows. */
function clocksDiffer(date: Date, timeZone: string) {
  return formatTime(date, timeZone) !== formatTime(date);
}

function rainTotalText({ total, past, measured }: DayRain, timeZone: string) {
  const whole = `celý den ${formatPrecipitation(total)}`;
  if (measured) return `${whole}, ${fallenText(measured, timeZone)} podle radaru a srážkoměrů ČHMÚ`;
  return past >= MIN_SHOWN_MM ? `${whole}, z toho ${formatPrecipitation(past)} už je za námi` : whole;
}

/** The same numbers as in the row: 8° ±3° is "between 5° and 11°". */
function MaximumRange({ tempMax, tempMaxError }: DayOutlook) {
  if (tempMax == null || tempMaxError == null) return null;
  const max = Math.round(tempMax);
  return (
    <p className="mt-1 text-center text-xs text-pretty text-muted-foreground">
      Nejvyšší teplota vyjde v 8 případech z 10 mezi {formatDegrees(max - tempMaxError)} a {formatDegrees(max + tempMaxError)}.
    </p>
  );
}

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
  const nowIndex = day.hours.findIndex((hour) => hour.time.getTime() <= now && now < hour.time.getTime() + HOUR_MS);
  const chart = { rows, nowIndex, showCalculations, sourceNames };
  const rain = dayRainTotal(day, now);

  return (
    <div className="flex flex-col gap-3">
      <Tabs value={tab} onValueChange={(value) => onTabChange(value as TabId)}>
        <TabsList aria-label={`Co ukázat: ${label}`} className="w-full sm:w-fit">
          <TabsTab className="h-10" value="temp">Teplota</TabsTab>
          <TabsTab className="h-10" value="precip">Srážky</TabsTab>
          <TabsTab className="h-10" value="wind">Vítr</TabsTab>
        </TabsList>

        <TabsPanel value="temp">
          <TempChart {...chart} />
          {normalNote ? <p className="mt-1 text-center text-xs text-pretty text-muted-foreground">{normalNote}</p> : null}
          <MaximumRange {...outlook} />
        </TabsPanel>
        <TabsPanel value="precip">
          <PrecipChart {...chart} />
          <p className="mt-1 text-center text-xs text-muted-foreground">
            mm za hodinu{rain ? `, ${rainTotalText(rain, timeZone)}` : ''}
          </p>
        </TabsPanel>
        <TabsPanel value="wind">
          <WindChart {...chart} />
          <p className="mt-2 text-center text-xs text-muted-foreground">km/h, šipka ukazuje, kam vítr fouká</p>
        </TabsPanel>
      </Tabs>

      <WrittenWords words={words} />

      {showCalculations ? (
        <ForecastCalculationPanel day={day} sourceNames={sourceNames} sourceUrls={sourceUrls} tab={tab} />
      ) : null}
    </div>
  );
}

/** The week as a list; a day opens its hourly charts right where it was tapped. */
export default function ForecastExplorer({
  days,
  now,
  timeZone = DEFAULT_TIME_ZONE,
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

  if (!days.length) return null;

  const note = notes.filter(Boolean).join(' ');
  const outlooks = days.map((day) => dayOutlook(day, now, timeZone));
  const temperatures = outlooks.flatMap((day) => [day.tempMin, day.tempMax]).filter((value): value is number => value != null);
  const weekMin = temperatures.length ? Math.min(...temperatures) : 0;
  const weekSpan = temperatures.length ? Math.max(Math.max(...temperatures) - weekMin, 1) : 1;

  return (
    <Card>
      <CardHeader className="px-4 pb-1! sm:px-6">
        <CardTitle render={<h2 />}>
          Týden
          {clocksDiffer(new Date(now), timeZone) ? <span className="text-sm font-normal text-muted-foreground"> v místním čase</span> : null}
        </CardTitle>
        {note ? <CardDescription render={<p />} className="text-pretty text-foreground/90">{note}</CardDescription> : null}
      </CardHeader>
      <CardPanel className="px-4 pb-2 sm:px-6">
        <ul>
          {days.map((day, index) => {
            const outlook = outlooks[index];
            const label = dayLabel(day, index, timeZone, outlook.partial);
            return (
              <DayRow
                key={day.key}
                id={day.key}
                outlook={outlook}
                label={label}
                weekMin={weekMin}
                weekSpan={weekSpan}
                open={openKey === day.key}
                onToggle={() => setOpenKey((current) => (current === day.key ? null : day.key))}
              >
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
              </DayRow>
            );
          })}
        </ul>
        {footer}
      </CardPanel>
    </Card>
  );
}
