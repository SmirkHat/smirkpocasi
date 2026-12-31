import { useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { IconChevronDownFilled, IconExternalLinkFilled, IconFlaskFilled } from '@/components/ui/icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { FieldSources, SourceFavicon, type FieldSourceEntry } from './FieldSources';
import WeatherDetails from './WeatherDetails';
import {
  formatAbsoluteHumidity,
  formatCloudCover,
  formatDateTimeDetailed,
  formatDecimal,
  formatPercent,
  formatPrecipitation,
  formatPressure,
  formatTemperature,
  formatTime,
  formatUvIndex,
  formatVaporPressureDeficit,
  formatVisibility,
  formatWind,
  formatWindDirection
} from '../utils/formatters';
import { sourceFailure } from '../utils/sourceFailure';
import { getWeatherInfo, isCalmWeather } from '../utils/weatherCodes';
import { pragueMinutesInZone } from '../utils/weatherMath';
import { icons } from './WeatherIcons';

const observationSourceIds = new Set([
  'opensensemap',
  'sensorcommunity',
  'chmi',
  'aviation',
  'brightsky',
  'shmu',
  'geosphere',
  'imgw',
  'netatmo',
  'wunderground',
  'inpocasi',
]);

const confidenceCopy = {
  high: { label: 'Shoda zdrojů', variant: 'success' },
  medium: { label: 'Mírná nejistota', variant: 'warning' },
  low: { label: 'Nejistý výhled', variant: 'error' }
};

const derivedFieldLabels = {
  apparentTemperature: 'pocitově',
  absoluteHumidity: 'abs. vlhkost',
  dewPoint: 'rosný bod',
  vaporPressureDeficit: 'VPD',
  weatherCode: 'stav',
  wetBulbTemperature: 'mokrá t.'
};

function sourceSortRank(source) {
  // 1) used in consensus → 2) ok control / unused → 3) pending → 4) errors → 5) no-data / out of region
  if (source.status === 'ok' && source.included) return 0;
  if (source.status === 'ok') return 1;
  if (source.status === 'pending') return 2;
  if (source.status === 'error') return 3;
  return 4;
}

function getApiRows(consensus) {
  const sources = consensus?.sources || [];
  const okSources = sources.filter((source) => source.status === 'ok');
  const forecastSources = okSources.filter((source) => !observationSourceIds.has(source.id));
  const includedIds = new Set(consensus?.includedSourceIds || (forecastSources.length ? forecastSources : okSources).map((source) => source.id));

  return sources
    .map((source) => {
      const weatherInfo = source.weatherCode == null ? null : getWeatherInfo(source.weatherCode);
      return {
        ...source,
        condition: source.status === 'ok' ? weatherInfo?.label || '—' : '—',
        ConditionIcon: weatherInfo?.Icon || icons.unknown,
        included: source.included ?? includedIds.has(source.id),
        role: source.type || (observationSourceIds.has(source.id) ? 'Pozorování' : 'Model/API'),
        symbol: source.symbolCode || source.iconName || (source.weatherCode == null ? null : `WMO ${source.weatherCode}`)
      };
    })
    .sort((a, b) => {
      const rank = sourceSortRank(a) - sourceSortRank(b);
      if (rank !== 0) return rank;
      return String(a.name || a.id).localeCompare(String(b.name || b.id), 'cs');
    });
}

function DerivedValue({ source, field, fields, children }) {
  const fieldNames = fields || [field];
  const derived = fieldNames.some((name) => source.derivedFields?.[name]);
  return <span className={derived ? 'italic' : undefined}>{children}</span>;
}

function statusLabel(source) {
  if (source.status === 'pending') return 'Načítá se';
  if (source.status === 'no-data') return 'Bez dat';
  if (source.status === 'not-applicable') return 'Mimo oblast';
  if (source.status === 'error') return 'Chyba';
  if (source.status !== 'ok') return source.status;
  if (source.included) return 'Ve výpočtu';
  return observationSourceIds.has(source.id) ? 'Kontrolní data' : 'Mimo výpočet';
}

function statusDotClass(source) {
  if (source.status === 'pending') return 'bg-warning';
  if (source.status === 'error') return 'bg-destructive';
  if (source.status !== 'ok') return 'bg-muted-foreground/50';
  if (source.included) return 'bg-success';
  return 'bg-info';
}

function derivedSummary(source) {
  const fields = Object.entries(source.derivedFields || {})
    .filter(([, derived]) => derived)
    .map(([field]) => derivedFieldLabels[field])
    .filter(Boolean);
  const qualityIssues = source.qualityIssues || [];

  if (!fields.length && !qualityIssues.length) return '—';

  return [
    fields.length ? `Dopočteno: ${fields.join(', ')}` : null,
    qualityIssues.length ? `Mimo výpočet: ${qualityIssues.join(', ')}` : null
  ]
    .filter(Boolean)
    .join(' · ');
}

function formatDistance(value) {
  if (value === null || value === undefined || value === '') return null;
  const distance = Number(value);
  if (!Number.isFinite(distance)) return null;
  return distance < 10 ? `${formatDecimal(distance)} km od místa` : `${Math.round(distance)} km od místa`;
}

function formatPrecipitationRange(source) {
  if (source.precipitationMin == null && source.precipitationMax == null) return '—';
  return `${formatPrecipitation(source.precipitationMin)} / ${formatPrecipitation(source.precipitationMax)}`;
}

function formatCloudLayers(source) {
  const layers = [source.cloudCoverLow, source.cloudCoverMedium, source.cloudCoverHigh].map(formatCloudCover);
  return layers.every((value) => value === '—') ? '—' : layers.join(' / ');
}

function formatSourceHost(url) {
  if (!url) return null;
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** The same edges for everything in the panel, so that one line runs down from its title to the last source. */
const EDGE_CLASS = 'px-4 sm:px-5';
/** Hairlines are the ground seen between the cells. */
const CELLS_CLASS = 'grid gap-px border-t border-border bg-border';
const CELL_CLASS = 'flex min-w-0 flex-col bg-card py-3.5';

function GroupHeader({ title, aside }: { title: string; aside?: ReactNode }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-3 border-t border-border bg-foreground/4 py-2.5', EDGE_CLASS)}>
      <h3 className="text-sm font-semibold">{title}</h3>
      {aside == null ? null : <span className="text-xs text-muted-foreground tabular-nums">{aside}</span>}
    </div>
  );
}

function NerdStat({ label, value, detail }) {
  return (
    <div className={cn(CELL_CLASS, EDGE_CLASS)}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd>
        <span className="block text-xl font-semibold tabular-nums">{value}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </dd>
    </div>
  );
}

function SettingRow({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (enabled: boolean) => void }) {
  return (
    <label className={cn('flex cursor-pointer items-center justify-between gap-4 bg-card py-3 transition-colors duration-(--t-fast) hover:bg-popover', EDGE_CLASS)}>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{description}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}

function ApiValue({ source, label, value, field, fields }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium tabular-nums">
        <DerivedValue field={field} fields={fields} source={source}>
          {value}
        </DerivedValue>
      </dd>
    </div>
  );
}

type ApiField = { label: string; field?: string; fields?: string[]; value: (source) => string };

const apiPrimaryFields: ApiField[] = [
  { label: 'Teplota', field: 'temperature', value: (source) => formatTemperature(source.temperature) },
  { label: 'Pocitově', field: 'apparentTemperature', value: (source) => formatTemperature(source.apparentTemperature) },
  { label: 'Srážky', field: 'precipitation', value: (source) => formatPrecipitation(source.precipitation) },
  { label: 'Vítr', field: 'windSpeed', value: (source) => formatWind(source.windSpeed) },
  { label: 'Vlhkost', field: 'humidity', value: (source) => formatPercent(source.humidity) },
  { label: 'Tlak', field: 'pressure', value: (source) => formatPressure(source.pressure) }
];

const apiSecondaryFields: ApiField[] = [
  { label: 'Rosný bod', field: 'dewPoint', value: (source) => formatTemperature(source.dewPoint) },
  { label: 'Mokrá teplota', field: 'wetBulbTemperature', value: (source) => formatTemperature(source.wetBulbTemperature) },
  { label: 'Prav. srážek', field: 'precipitationProbability', value: (source) => formatPercent(source.precipitationProbability) },
  { label: 'Rozsah srážek', fields: ['precipitationMin', 'precipitationMax'], value: formatPrecipitationRange },
  { label: 'Nárazy', field: 'windGust', value: (source) => formatWind(source.windGust) },
  { label: 'Směr', field: 'windDirection', value: (source) => formatWindDirection(source.windDirection) },
  { label: 'Oblačnost', field: 'cloudCover', value: (source) => formatCloudCover(source.cloudCover) },
  { label: 'Vrstvy oblaků', fields: ['cloudCoverLow', 'cloudCoverMedium', 'cloudCoverHigh'], value: formatCloudLayers },
  { label: 'Mlha', field: 'fogArea', value: (source) => formatPercent(source.fogArea) },
  { label: 'Viditelnost', field: 'visibility', value: (source) => formatVisibility(source.visibility) },
  { label: 'UV', field: 'uvIndex', value: (source) => formatUvIndex(source.uvIndex) },
  { label: 'Východ', field: 'sunrise', value: (source) => formatTime(source.sunrise) },
  { label: 'Západ', field: 'sunset', value: (source) => formatTime(source.sunset) },
  { label: 'VPD', field: 'vaporPressureDeficit', value: (source) => formatVaporPressureDeficit(source.vaporPressureDeficit) },
  { label: 'Abs. vlhkost', field: 'absoluteHumidity', value: (source) => formatAbsoluteHumidity(source.absoluteHumidity) },
  { label: 'Nejistota', field: 'temperatureSpread', value: (source) => formatTemperature(source.temperatureSpread) }
];

const CC_BY = (
  <a href="https://creativecommons.org/licenses/by/4.0/deed.cs" rel="noreferrer" target="_blank" className="underline underline-offset-2">
    CC BY 4.0
  </a>
);

const expertMetrics = [
  {
    key: 'dewPoint',
    label: 'Rosný bod',
    format: formatTemperature,
    description: 'Teplota, při které vzduch dosáhne nasycení vodní párou.'
  },
  {
    key: 'wetBulbTemperature',
    label: 'Mokrá teplota',
    format: formatTemperature,
    description: 'Chladicí efekt odpařování. Počítá se z výsledné teploty a vlhkosti.'
  },
  {
    key: 'vaporPressureDeficit',
    label: 'Deficit páry (VPD)',
    format: formatVaporPressureDeficit,
    description: 'Vyšší hodnota znamená sušší vzduch a rychlejší vysušování. Počítá se z výsledné teploty a vlhkosti.'
  },
  {
    key: 'absoluteHumidity',
    label: 'Absolutní vlhkost',
    format: formatAbsoluteHumidity,
    description: 'Kolik gramů vodní páry je v metru krychlovém vzduchu. Počítá se z výsledné teploty a vlhkosti.'
  }
];

function ExpertMetricsGrid({
  consensusValues,
  fieldSources = null,
}: {
  consensusValues?: any
  fieldSources?: Record<string, FieldSourceEntry[] | undefined> | null
}) {
  return (
    <dl className={cn(CELLS_CLASS, 'sm:grid-cols-2 lg:grid-cols-4')}>
      {expertMetrics.map((metric) => (
        <div key={metric.key} className={cn(CELL_CLASS, EDGE_CLASS)}>
          <dt className="text-sm text-muted-foreground">{metric.label}</dt>
          <dd className="flex grow flex-col">
            <span className="text-xl font-semibold tabular-nums">{metric.format(consensusValues?.[metric.key])}</span>
            <span className="text-xs text-pretty text-muted-foreground">{metric.description}</span>
            <div className="mt-auto">
              <FieldSources label={metric.label} formatValue={metric.format} sources={fieldSources?.[metric.key]} className="mt-1 -mb-1.5" />
            </div>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ApiValues({ source, items }: { source: any; items: ApiField[] }) {
  return items.map((item) => (
    <ApiValue key={item.label} field={item.field} fields={item.fields} label={item.label} source={source} value={item.value(source)} />
  ));
}

const VALUES_CLASS = 'grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-6';

function SourceValuesPanel({ source }) {
  const Icon = source.ConditionIcon;
  const details = derivedSummary(source);
  const distance = formatDistance(source.distanceKm);

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
          <Icon face={isCalmWeather(source.weatherCode) || 'serious'} className="size-5 shrink-0" aria-hidden="true" />
          {source.condition}
        </span>
        {distance ? <span className="tabular-nums">{distance}</span> : null}
        {source.symbol ? <span className="truncate">{source.symbol}</span> : null}
      </div>

      <dl className={VALUES_CLASS}>
        <ApiValues source={source} items={apiPrimaryFields} />
      </dl>
      <dl className={cn(VALUES_CLASS, 'border-t border-border pt-3.5')}>
        <ApiValues source={source} items={apiSecondaryFields} />
      </dl>

      {details !== '—' || source.error || source.attribution ? (
        <div className="space-y-1 text-xs text-pretty text-muted-foreground">
          {details !== '—' ? <p>{details}</p> : null}
          {source.error ? <p className="text-destructive-foreground" title={source.error}>{sourceFailure(source.error)}</p> : null}
          {source.attribution ? <p>{source.attribution}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function SourceStatus({ source, className }) {
  return (
    <span className={cn('items-center gap-2 text-muted-foreground', className)}>
      <span className={cn('size-1.5 shrink-0 rounded-full', statusDotClass(source))} aria-hidden="true" />
      {statusLabel(source)}
    </span>
  );
}

function SourceTableRows({ source }) {
  const [open, setOpen] = useState(false);
  const detailId = `source-detail-${source.id}`;
  const host = formatSourceHost(source.url);
  const isSilent = source.status !== 'ok' && source.status !== 'pending';

  return (
    <>
      {/* The whole row opens the details. The button in it is there for the keyboard and for screen readers; its click ends up here too. */}
      <TableRow className={cn('cursor-pointer', open && 'border-b-0 bg-foreground/4')} onClick={() => setOpen((value) => !value)}>
        <TableCell className="py-2 pl-4 leading-tight whitespace-normal sm:pl-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <SourceFavicon sourceId={source.id} name={source.name} url={source.url} className={cn('size-4', isSilent && 'opacity-60')} />
            <span className="min-w-0">
              <span className={cn('font-medium', isSilent && 'text-muted-foreground')}>{source.name}</span>
              {/* On a phone the state goes under the name, a column of its own would cut the name off. */}
              <SourceStatus source={source} className="mt-0.5 flex text-xs sm:hidden" />
            </span>
          </div>
        </TableCell>
        <TableCell className="py-2 max-sm:p-0">
          <SourceStatus source={source} className="flex max-sm:hidden" />
        </TableCell>
        <TableCell className="py-1 pr-2 text-right sm:pr-3">
          <span className="inline-flex items-center gap-1 text-muted-foreground pointer-coarse:gap-3">
            {source.url ? (
              <Button
                render={<a href={source.url} rel="noreferrer" target="_blank" />}
                aria-label={`Otevřít ${host || source.name}`}
                title={host || source.url}
                variant="ghost"
                size="icon-sm"
                className="text-inherit hover:text-foreground"
                onClick={(event) => event.stopPropagation()}
              >
                <IconExternalLinkFilled className="size-3.5" aria-hidden="true" />
              </Button>
            ) : null}
            <Button aria-controls={detailId} aria-expanded={open} variant="ghost" size="icon-sm" className="text-inherit hover:text-foreground">
              <span className="sr-only">Detaily {source.name}</span>
              <Chevron open={open} />
            </Button>
          </span>
        </TableCell>
      </TableRow>
      {open ? (
        <TableRow className="bg-foreground/4 hover:bg-foreground/4">
          <TableCell className="p-0 leading-normal whitespace-normal" colSpan={3} id={detailId}>
            <div className="motion-panel px-4 pt-1.5 pb-4 sm:pr-5 sm:pl-11.5">
              <SourceValuesPanel source={source} />
            </div>
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}

function ApiSourcesTable({ rows }) {
  return (
    <Table className="table-fixed border-t border-border">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="h-9 pl-4 text-xs sm:pl-5">Zdroj</TableHead>
          {/* Empty on a phone but still there: the details of a source span three columns, and with two the table made up a third. */}
          <TableHead className="h-9 w-0 text-xs max-sm:p-0 sm:w-[30%]">
            <span className="max-sm:hidden">Stav</span>
          </TableHead>
          <TableHead className="h-9 w-24 pr-4 text-right text-xs pointer-coarse:w-26 sm:pr-5">Data</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 ? (
          <TableRow className="hover:bg-transparent">
            <TableCell className="py-4 pl-4 text-muted-foreground sm:pl-5" colSpan={3}>
              Zatím žádné zdroje.
            </TableCell>
          </TableRow>
        ) : (
          rows.map((source) => <SourceTableRows key={source.id} source={source} />)
        )}
      </TableBody>
    </Table>
  );
}

function Chevron({ open, className }: { open: boolean; className?: string }) {
  return (
    <IconChevronDownFilled
      className={cn('size-4 shrink-0 transition-transform duration-(--t-base) ease-(--ease-out)', open && 'rotate-180', className)}
      aria-hidden="true"
    />
  );
}

function StampRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

/** When the server got the data, when they reached this device, and how far apart the two are. */
function DataStamps({ updatedAt, clientMeta }) {
  const serverAt = clientMeta?.serverUpdatedAt || updatedAt || clientMeta?.serverHttpDate;
  const deviceAt = clientMeta?.receivedAt;
  if (!serverAt && !deviceAt) return null;
  const seconds = Math.round((Date.parse(deviceAt) - Date.parse(serverAt)) / 1000);

  return (
    <dl className="space-y-1 text-sm max-[22rem]:text-xs">
      <StampRow label="Server získal data">{formatDateTimeDetailed(serverAt)}</StampRow>
      <StampRow label="Do zařízení dorazila">{formatDateTimeDetailed(deviceAt)}</StampRow>
      {Number.isFinite(seconds) ? <StampRow label="Rozdíl">Δ {seconds < 0 ? '−' : '+'}{Math.abs(seconds)} s</StampRow> : null}
    </dl>
  );
}

/**
 * Expertní data (rozptyl zdrojů, VPD, dopočtené metriky) — inline dropdown dolů.
 */
export default function NerdZone({
  location,
  consensus,
  updatedAt,
  offline,
  clientMeta,
  showFieldSources = true,
  onShowFieldSourcesChange,
  showHourlyCalculations = false,
  onShowHourlyCalculationsChange,
  fieldSourcesError = null,
  timeZone,
  now,
}: {
  consensus?: any
  location?: { lat: number; lon: number }
  updatedAt?: string | null
  offline?: boolean
  clientMeta?: { receivedAt?: string | null; serverHttpDate?: string | null; serverUpdatedAt?: string | null } | null
  showFieldSources?: boolean
  onShowFieldSourcesChange?: (enabled: boolean) => void
  showHourlyCalculations?: boolean
  onShowHourlyCalculationsChange?: (enabled: boolean) => void
  /** Set when hourly calculations are on but the full answer did not come. */
  fieldSourcesError?: string | null
  timeZone: string
  now: number
}) {
  const [open, setOpen] = useState(false);
  const onLocalClock = (minutes) => (typeof minutes === 'number' ? pragueMinutesInZone(minutes, timeZone, now) : minutes);
  const rows = getApiRows(consensus).map((source) => ({
    ...source,
    sunrise: onLocalClock(source.sunrise),
    sunset: onLocalClock(source.sunset),
  }));
  const okCount = rows.filter((source) => source.status === 'ok').length;
  const includedCount = rows.filter((source) => source.included).length;
  const unavailableCount = rows.filter((source) => source.status !== 'ok' && source.status !== 'pending').length;
  const confidence = confidenceCopy[consensus?.confidence] || confidenceCopy.low;
  const divergence = Number.isFinite(consensus?.divergence) ? `±${formatDecimal(consensus.divergence)}°` : '—';
  const consensusValues = consensus?.consensus;
  const fieldSources = showFieldSources ? consensus?.fieldSources : null;
  const panelId = 'nerd-zone-panel';

  return (
    <div className="overflow-hidden rounded-2xl bg-card">
      <button
        type="button"
        className={cn('flex w-full items-center gap-3 py-4 text-left outline-none hover:bg-foreground/4 active:bg-foreground/8 focus-visible:rounded-2xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset', EDGE_CLASS)}
        aria-controls={panelId}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <IconFlaskFilled className="size-5 shrink-0 text-muted-foreground max-[22rem]:hidden" aria-hidden="true" />
        <span className="min-w-0 grow">
          <span className="block text-lg leading-tight font-semibold tracking-tight">Nerd zóna</span>
          <span className="block truncate text-sm text-muted-foreground">
            {includedCount ? `Výpočet z ${includedCount} zdrojů` : 'Zdroje a výpočet'}
          </span>
        </span>
        <Badge variant={confidence.variant}>{confidence.label}</Badge>
        <Chevron open={open} className="text-muted-foreground" />
      </button>

      {open ? (
        <div id={panelId} className="motion-panel">
          <div className={cn('grid gap-x-12 gap-y-4 border-t border-border py-4 sm:grid-cols-[1fr_auto]', EDGE_CLASS)}>
            <p className="max-w-prose text-sm text-pretty text-muted-foreground">
              Předpovědi modelů porovnáváme s měřením okolních stanic.
              {offline ? ' Teď vidíš uložená data.' : ''}
            </p>
            <DataStamps updatedAt={updatedAt} clientMeta={clientMeta} />
          </div>

          <dl className={cn(CELLS_CLASS, 'grid-cols-2 sm:grid-cols-4')}>
            <NerdStat label="Celkem" value={rows.length} detail="zapojených zdrojů" />
            <NerdStat label="Dostupné" value={okCount} detail={unavailableCount ? `${unavailableCount} bez dat` : 'vše běží'} />
            <NerdStat label="Ve výpočtu" value={includedCount} detail="pro hlavní hodnoty" />
            <NerdStat label={confidence.label} value={divergence} detail="rozptyl teploty" />
          </dl>

          {onShowFieldSourcesChange || onShowHourlyCalculationsChange ? (
            <div className={cn(CELLS_CLASS, onShowFieldSourcesChange && onShowHourlyCalculationsChange && 'sm:grid-cols-2')}>
              {onShowFieldSourcesChange ? (
                <SettingRow label="Zdroje u hodnot" description="U každé hodnoty zobrazit zdroje a jejich měření nebo odhady." checked={showFieldSources} onChange={onShowFieldSourcesChange} />
              ) : null}
              {onShowHourlyCalculationsChange ? (
                <SettingRow label="Výpočty v grafu" description="Porovnat předpověď po hodinách s vybraným zdrojem a zobrazit výpočet." checked={showHourlyCalculations} onChange={onShowHourlyCalculationsChange} />
              ) : null}
            </div>
          ) : null}
          {fieldSourcesError ? (
            <p className={cn('border-t border-border bg-warning/12 py-3 text-sm text-warning-foreground', EDGE_CLASS)} role="status">
              Výpočty se nepodařilo načíst. {fieldSourcesError}
            </p>
          ) : null}

          {location && !offline ? <WeatherDetails lat={location.lat} lon={location.lon} now={now} timeZone={timeZone} /> : null}
          <section aria-label="Expertní metriky">
            <GroupHeader title="Expertní metriky" aside="odhady" />
            <ExpertMetricsGrid consensusValues={consensusValues} fieldSources={fieldSources} />
          </section>

          <section aria-label="Zdroje počasí">
            <GroupHeader title="Zdroje počasí" aside={rows.length} />
            <p className={cn('border-t border-border py-3 text-xs text-pretty text-muted-foreground', EDGE_CLASS)}>
              <Link to="/benchmark" className="font-medium text-foreground underline underline-offset-2">
                Přesnost zdrojů proti stanicím ČHMÚ
              </Link>
            </p>
            <ApiSourcesTable rows={rows} />
            <p className={cn('border-t border-border py-4 text-xs text-pretty text-muted-foreground', EDGE_CLASS)}>
              Obvyklé teploty: normály ČHMÚ 1991–2020, přepočtené na výšku místa ({CC_BY}).
              Slovní předpověď: zkrácený výňatek z ČHMÚ ({CC_BY}).
              {' '}Modely přes Open-Meteo zahrnují data © Deutscher Wetterdienst a © European Centre for Medium-Range Weather Forecasts (ECMWF).
              {' '}Ikony pocházejí z webů jednotlivých zdrojů.
            </p>
          </section>
        </div>
      ) : null}
    </div>
  );
}
