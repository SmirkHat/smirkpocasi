import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { IconChevronDownFilled, IconExternalLinkFilled, IconFlaskFilled } from '@/components/ui/icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { FieldSources, type FieldSourceEntry } from './FieldSources';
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
import { getWeatherInfo } from '../utils/weatherCodes';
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

function statusVariant(source) {
  if (source.status === 'pending') return 'secondary';
  if (source.status !== 'ok') return source.status === 'error' ? 'error' : 'secondary';
  return source.included ? 'success' : 'secondary';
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

function sourceFaviconUrl(url) {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    if (!host) return null;
    return `https://icons.duckduckgo.com/ip3/${host}.ico`;
  } catch {
    return null;
  }
}

function SourceFavicon({ url, name }) {
  const [failed, setFailed] = useState(false);
  const src = sourceFaviconUrl(url);
  if (!src || failed) {
    return (
      <span
        className="inline-flex size-4 shrink-0 items-center justify-center rounded-sm bg-muted text-[0.5rem] font-bold text-muted-foreground"
        aria-hidden="true"
      >
        {(name || '?').slice(0, 1).toUpperCase()}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt=""
      width={16}
      height={16}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className="size-4 shrink-0 rounded-sm"
      onError={() => setFailed(true)}
    />
  );
}

function NerdStat({ label, value, detail }) {
  return (
    <div className="rounded-lg bg-background p-3">
      <div className="text-[0.6875rem] font-medium text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums text-foreground">{value}</div>
      {detail ? <div className="mt-1 text-xs text-muted-foreground">{detail}</div> : null}
    </div>
  );
}

function ApiValue({ source, label, value, field, fields }) {
  return (
    <div className="min-w-0">
      <div className="text-[0.6875rem] font-medium text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-sm font-medium text-foreground">
        <DerivedValue field={field} fields={fields} source={source}>
          {value}
        </DerivedValue>
      </div>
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
    <div className="grid gap-3 sm:grid-cols-2">
      {expertMetrics.map((metric) => (
        <div key={metric.key} className="rounded-lg bg-background p-3">
          <div className="flex items-center gap-1.5">
            <span className="text-[0.6875rem] font-medium text-muted-foreground">{metric.label}</span>
            <Badge variant="secondary">odhad</Badge>
          </div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-foreground">
            {metric.format(consensusValues?.[metric.key])}
          </div>
          <FieldSources label={metric.label} formatValue={metric.format} sources={fieldSources?.[metric.key]} />
          <p className="mt-1 text-xs leading-snug text-muted-foreground">{metric.description}</p>
        </div>
      ))}
    </div>
  );
}

function SourceValuesPanel({ source }) {
  const Icon = source.ConditionIcon;
  const details = derivedSummary(source);
  const distance = formatDistance(source.distanceKm);

  return (
    <div className="flex flex-col gap-3 py-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
          {source.condition}
        </span>
        {distance ? <span>{distance}</span> : null}
        {source.symbol ? <span className="truncate">{source.symbol}</span> : null}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {apiPrimaryFields.map((item) => (
          <ApiValue
            field={item.field}
            fields={item.fields}
            key={item.label}
            label={item.label}
            source={source}
            value={item.value(source)}
          />
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2 border-t border-border pt-3 sm:grid-cols-3 lg:grid-cols-4">
        {apiSecondaryFields.map((item) => (
          <ApiValue
            field={item.field}
            fields={item.fields}
            key={item.label}
            label={item.label}
            source={source}
            value={item.value(source)}
          />
        ))}
      </div>

      {details !== '—' ? <p className="text-xs leading-snug text-muted-foreground">{details}</p> : null}
      {source.error ? <p className="text-xs leading-snug text-destructive-foreground" title={source.error}>{sourceFailure(source.error)}</p> : null}
      {source.attribution ? <p className="text-xs leading-snug text-muted-foreground">{source.attribution}</p> : null}
    </div>
  );
}

function SourceTableRows({ source }) {
  const [open, setOpen] = useState(false);
  const detailId = `source-detail-${source.id}`;

  return (
    <>
      <TableRow className={cn(source.status !== 'ok' && source.status !== 'pending' && 'opacity-70')}>
        <TableCell className="py-2 whitespace-normal">
          <div className="flex min-w-0 items-center gap-2">
            <span className={cn('size-1.5 shrink-0 rounded-full', statusDotClass(source))} aria-hidden="true" />
            <SourceFavicon name={source.name} url={source.url} />
            <span className="min-w-0">
              <span className="font-medium text-foreground">{source.name}</span>
              {/* On a phone the state goes under the name, a column of its own would cut the name off. */}
              <span className="block text-xs text-muted-foreground sm:hidden">{statusLabel(source)}</span>
            </span>
            {source.url ? (
              <a
                aria-label={`Otevřít ${formatSourceHost(source.url) || source.name}`}
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                href={source.url}
                rel="noreferrer"
                target="_blank"
                title={formatSourceHost(source.url) || source.url}
              >
                <IconExternalLinkFilled className="size-3.5" aria-hidden="true" />
              </a>
            ) : null}
          </div>
        </TableCell>
        <TableCell className="py-1.5 max-sm:p-0">
          <Badge className="max-w-full truncate max-sm:hidden" variant={statusVariant(source)}>
            {statusLabel(source)}
          </Badge>
        </TableCell>
        <TableCell className="py-1.5 text-right">
          <Button
            aria-controls={detailId}
            aria-expanded={open}
            className="px-2"
            onClick={() => setOpen((value) => !value)}
            size="sm"
            type="button"
            variant="ghost"
          >
            <span className="max-sm:sr-only">Detaily</span>
            <span className="sr-only">{source.name}</span>
            {open ? <IconChevronDownFilled className="rotate-180" aria-hidden="true" /> : <IconChevronDownFilled aria-hidden="true" />}
          </Button>
        </TableCell>
      </TableRow>
      {open ? (
        <TableRow>
          <TableCell className="motion-panel whitespace-normal border-t border-border py-3" colSpan={3} id={detailId}>
            <SourceValuesPanel source={source} />
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}

function ApiSourcesTable({ rows }) {
  return (
    <Table className="table-fixed">
      <TableHeader>
        <TableRow>
          <TableHead>Zdroj</TableHead>
          {/* Empty on a phone but still there: the details of a source span three columns, and with two the table made up a third. */}
          <TableHead className="w-0 max-sm:p-0 sm:w-[30%]">
            <span className="max-sm:hidden">Stav</span>
          </TableHead>
          <TableHead className="w-14 text-right sm:w-28">Data</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 ? (
          <TableRow>
            <TableCell className="text-muted-foreground" colSpan={3}>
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

/** When the server got the data, when they reached this device, and how far apart the two are. */
function DataStamps({ updatedAt, clientMeta }) {
  const serverAt = clientMeta?.serverUpdatedAt || updatedAt || clientMeta?.serverHttpDate;
  const deviceAt = clientMeta?.receivedAt;
  if (!serverAt && !deviceAt) return null;
  const seconds = Math.round((Date.parse(deviceAt) - Date.parse(serverAt)) / 1000);

  return (
    <dl className="grid gap-x-4 gap-y-1 text-sm tabular-nums sm:grid-cols-[auto_1fr]">
      <dt className="text-muted-foreground">Server získal data</dt>
      <dd>{formatDateTimeDetailed(serverAt)}</dd>
      <dt className="text-muted-foreground">Do zařízení dorazila</dt>
      <dd>
        {formatDateTimeDetailed(deviceAt)}
        {Number.isFinite(seconds) ? ` (Δ ${seconds < 0 ? '−' : '+'}${Math.abs(seconds)} s)` : ''}
      </dd>
    </dl>
  );
}

/**
 * Expertní data (rozptyl zdrojů, VPD, dopočtené metriky) — inline dropdown dolů.
 */
export default function NerdZone({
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
    <div className="overflow-hidden bg-card sm:rounded-2xl">
      <Button
        type="button"
        variant="ghost"
        size="lg"
        className="h-auto w-full justify-between rounded-none border-0 px-4 py-4 hover:bg-foreground/7 sm:h-auto sm:px-6"
        aria-controls={panelId}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="flex min-w-0 items-center gap-2 text-left">
          <IconFlaskFilled className="size-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block font-semibold text-foreground">Nerd zóna</span>
            <span className="block truncate text-sm font-normal text-muted-foreground">
              {includedCount ? `Výpočet z ${includedCount} zdrojů` : 'Zdroje a výpočet'}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <Badge variant={confidence.variant}>{confidence.label}</Badge>
          {open ? <IconChevronDownFilled className="size-5 rotate-180" aria-hidden="true" /> : <IconChevronDownFilled className="size-5" aria-hidden="true" />}
        </span>
      </Button>

      {open ? (
        <div id={panelId} className="motion-panel border-t border-border px-4 py-5">
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <p className="text-sm text-muted-foreground">
              Předpovědi ze všech zdrojů se skládají do jedné. Aktuální teplotu, vlhkost a rosný bod pak upřesní čerstvá měření z blízkých stanic.
              {offline ? ' Zobrazena jsou uložená data.' : ''}
            </p>
            {onShowFieldSourcesChange || onShowHourlyCalculationsChange ? (
              <div className="flex shrink-0 flex-col gap-2.5 sm:items-end">
                {onShowFieldSourcesChange ? (
                  <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
                    <span>Zdroje u hodnot</span>
                    <Switch
                      checked={showFieldSources}
                      onCheckedChange={onShowFieldSourcesChange}
                      aria-label="Zdroje u hodnot"
                    />
                  </label>
                ) : null}
                {onShowHourlyCalculationsChange ? (
                  <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
                    <span>Výpočty v grafu</span>
                    <Switch
                      checked={showHourlyCalculations}
                      onCheckedChange={onShowHourlyCalculationsChange}
                      aria-label="Výpočty v grafu"
                    />
                  </label>
                ) : null}
              </div>
            ) : null}
          </div>
          {fieldSourcesError ? (
            <p className="mb-5 text-sm text-warning-foreground" role="status">
              Výpočty u hodin v grafu se nepodařilo načíst. {fieldSourcesError}
            </p>
          ) : null}

          <div className="flex flex-col gap-5">
            <DataStamps updatedAt={updatedAt} clientMeta={clientMeta} />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <NerdStat label="Celkem" value={rows.length} detail="zapojených zdrojů" />
              <NerdStat label="Dostupné" value={okCount} detail={unavailableCount ? `${unavailableCount} bez dat` : 'vše běží'} />
              <NerdStat label="Ve výpočtu" value={includedCount} detail="pro hlavní hodnoty" />
              <NerdStat label={confidence.label} value={divergence} detail="rozptyl teploty" />
            </div>

            <section aria-label="Expertní metriky" className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-foreground">Expertní metriky</h3>
              <ExpertMetricsGrid consensusValues={consensusValues} fieldSources={fieldSources} />
            </section>

            <section aria-label="Zdroje počasí" className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-foreground">Zdroje počasí</h3>
              <p className="text-xs text-muted-foreground">
                Stav zahrnuje i to, jestli zdroj vstupuje do konsensu. Detaily se otevřou pod řádkem zdroje.{' '}
                <Link to="/benchmark" className="font-medium text-foreground underline underline-offset-2">
                  Přesnost zdrojů proti stanicím ČHMÚ
                </Link>
              </p>
              <ApiSourcesTable rows={rows} />
              <p className="text-xs text-muted-foreground">
                Obvyklé teploty v předpovědi na týden jsou normály ČHMÚ za roky 1991 až 2020 ({CC_BY}), přepočtené z okolních stanic na výšku místa.
                Slova ČHMÚ pod grafem jsou doslovný výňatek z jeho předpovědí pro kraje a pohoří ({CC_BY}), bez větru, tlaku a rozptylových podmínek.
              </p>
            </section>
          </div>
        </div>
      ) : null}
    </div>
  );
}
