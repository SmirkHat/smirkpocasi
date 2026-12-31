import { useState } from 'react';
import { IconRefresh } from '@/components/ui/icons';
import { Alert, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from '@/components/ui/card';
import { monotonePath } from '../utils/chartScale';
import { formatClock, formatDecimal } from '../utils/formatters';
import { temperatureColor } from '../utils/temperatureColor';
import { EmptyNote } from './StatusScreen';

/** "2026-12-24" → "čt". The day belongs to the date itself, whatever the zone of the phone. */
function weekday(date) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('cs-CZ', { weekday: 'short', timeZone: 'UTC' });
}

function seaColor(temperature) {
  return Number.isFinite(temperature) ? temperatureColor(temperature) : undefined;
}

const CALM_WAVE_M = 0.1;

function formatTrend(trend) {
  if (trend == null || !Number.isFinite(trend) || Math.abs(trend) < 0.3) return null;
  const arrow = trend > 0 ? '↑' : '↓';
  return `${arrow} ${formatDecimal(Math.abs(trend))} °C za 7 dní`;
}

/** Room above and below the line in degrees, so that a sea cooling by one does not seem to freeze. */
const ROOM_C = 1;

/** Every day says its temperature, so the line needs no axis and nothing hides behind a touch. */
function WeekAhead({ forecast }) {
  const days = (forecast || []).filter((row) => Number.isFinite(row.temperature));
  if (days.length < 2) return null;
  const temperatures = days.map((day) => day.temperature);
  const top = Math.max(...temperatures) + ROOM_C;
  const range = top - Math.min(...temperatures) + ROOM_C;
  const points = temperatures.map((temperature, index) => ({
    x: ((index + 0.5) / days.length) * 100,
    y: ((top - temperature) / range) * 100,
  }));
  const spoken = days.map((day) => `${weekday(day.date)} ${formatDecimal(day.temperature)} °C`).join(', ');

  return (
    <div className="mt-4 text-xs tabular-nums" role="img" aria-label={`Předpověď teploty vody na 7 dní: ${spoken}`}>
      <div className="relative mt-3 h-18">
        <svg className="absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d={monotonePath(points)} fill="none" stroke="var(--input)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        </svg>
        {points.map(({ x, y }, index) => (
          <span key={days[index].date} className="absolute" style={{ left: `${x}%`, top: `${y}%` }}>
            <span className="absolute size-2 -translate-1/2 rounded-full" style={{ background: seaColor(temperatures[index]) }} />
            <span className="absolute bottom-1.5 -translate-x-1/2 font-medium">{formatDecimal(temperatures[index])}°</span>
          </span>
        ))}
      </div>
      <div className="flex text-muted-foreground">
        {days.map((day) => (
          <span key={day.date} className="flex-1 text-center">{weekday(day.date)}</span>
        ))}
      </div>
    </div>
  );
}

function seaState(spot) {
  if (!Number.isFinite(spot.waveHeight)) return null;
  if (spot.waveHeight < CALM_WAVE_M) return 'moře klidné';

  const parts = [`vlny ${formatDecimal(spot.waveHeight)}\u00a0m${spot.waveDirectionLabel ? ` od\u00a0${spot.waveDirectionLabel}` : ''}`];
  if (spot.wavePeriod != null) parts.push(`perioda ${formatDecimal(spot.wavePeriod)}\u00a0s`);
  if (spot.windWaveHeight >= CALM_WAVE_M) parts.push(`od\u00a0větru ${formatDecimal(spot.windWaveHeight)}\u00a0m`);
  if (spot.swellWaveHeight >= CALM_WAVE_M) parts.push(`mrtvé vlny ${formatDecimal(spot.swellWaveHeight)}\u00a0m`);
  return parts.join(', ');
}

function spotPlace(spot) {
  return [spot.region?.replaceAll(' · ', ', '), spot.distanceKm == null ? null : `${spot.distanceKm}\u00a0km`].filter(Boolean).join(', ');
}

function Temperature({ value, className }) {
  if (!Number.isFinite(value)) return <span className={className}>—</span>;
  return (
    <span className={className} style={{ color: seaColor(value) }}>
      {formatDecimal(value)} °C
    </span>
  );
}

function SeaMeasurement({ observation }) {
  if (!observation) return null;
  const { station, measuredAt, temperature } = observation;
  const date = new Date(measuredAt).toLocaleDateString('cs-CZ', { timeZone: 'Europe/Zagreb', day: 'numeric', month: 'numeric' });
  return (
    <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 text-sm text-muted-foreground">
      <span>Naměřeno · {station} · <time dateTime={measuredAt}>{date} v {formatClock(measuredAt, 'Europe/Zagreb')}</time></span>
      <span className="font-medium text-foreground tabular-nums">{formatDecimal(temperature)} °C</span>
    </div>
  );
}

function NearestSpot({ spot }) {
  const state = seaState(spot);
  const trend = formatTrend(spot.trend);
  return (
    <>
      <div className="flex items-baseline justify-between gap-4">
        <p className="min-w-0 text-lg font-semibold">{spot.name}</p>
        <span className="shrink-0">
          {spot.observation ? <span className="text-xs text-muted-foreground">Model </span> : null}
          <Temperature value={spot.temperature} className="text-3xl leading-9 font-semibold tracking-tight" />
        </span>
      </div>
      <div className="flex items-baseline justify-between gap-3 text-sm text-muted-foreground">
        <p className="min-w-0 text-pretty">{spotPlace(spot)}</p>
        {trend ? <p className="shrink-0 tabular-nums">{trend}</p> : null}
      </div>
      {state ? <p className="text-sm text-pretty text-muted-foreground">{state}</p> : null}
      <SeaMeasurement observation={spot.observation} />
      <WeekAhead forecast={spot.forecast} />
    </>
  );
}

function SpotRow({ spot }) {
  const state = seaState(spot);
  const trend = formatTrend(spot.trend);
  return (
    <li className="border-t border-border py-3 text-sm text-muted-foreground first:border-0 first:pt-0 last:pb-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 text-base font-medium text-foreground">{spot.name}</span>
        <span className="shrink-0">
          {spot.observation ? <span className="text-xs">Model </span> : null}
          <Temperature value={spot.temperature} className="text-lg leading-6 font-semibold tabular-nums" />
        </span>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 text-pretty">{spotPlace(spot)}</span>
        {trend ? <span className="shrink-0 tabular-nums">{trend}</span> : null}
      </div>
      {state ? <p className="text-pretty">{state}</p> : null}
      <SeaMeasurement observation={spot.observation} />
    </li>
  );
}

const FIRST_SHOWN = 5;

export default function MarinePanel({ data, loading, error }) {
  const [showAll, setShowAll] = useState(false);
  const nearest = data?.nearest;
  // The nearest beach has its own card.
  const spots = (data?.spots || []).filter((spot) => spot.id !== nearest?.id);

  if (loading && !data) return <p className="text-sm text-muted-foreground">Načítá se teplota moře…</p>;
  if (error && !data) return <EmptyNote title="Teplotu moře se nepodařilo načíst" description={error} />;
  if (!nearest && !spots.length) return <EmptyNote title="Teploty moře teď chybí" />;

  const shown = showAll ? spots : spots.slice(0, FIRST_SHOWN);
  const credit = data?.attribution ? (
    <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
      Model · {data.attribution}
      {data.observationAttribution ? (
        <>
          <br />Měření v místním čase · <a className="underline underline-offset-2" href="https://meteo.hr/podaci.php?section=podaci_vrijeme&param=more_n">{data.observationAttribution}</a>
          {' · '}<a className="underline underline-offset-2" href="https://data.gov.hr/open-licence-republic-croatia">Open Licence RH</a>
        </>
      ) : null}
    </p>
  ) : null;

  return (
    <div className="grid items-start gap-3 sm:gap-4 lg:grid-cols-2">
      {error ? (
        <Alert role="status" variant="warning" className="lg:col-span-2">
          <IconRefresh stroke={2.25} aria-hidden="true" />
          <AlertTitle className="font-medium">{error} Data jsou z&nbsp;{formatClock(data.updatedAt)}.</AlertTitle>
        </Alert>
      ) : null}
      {nearest ? (
        <Card>
          <CardHeader>
            <CardTitle render={<h2 />}>Teplota moře</CardTitle>
            <CardDescription>Nejbližší pláž</CardDescription>
          </CardHeader>
          <CardPanel>
            <NearestSpot spot={nearest} />
            {spots.length ? null : credit}
          </CardPanel>
        </Card>
      ) : null}
      {spots.length ? (
        <Card>
          <CardHeader>
            <CardTitle render={<h2 />}>{nearest ? 'Další pláže' : 'Teplota moře'}</CardTitle>
          </CardHeader>
          <CardPanel>
            <ul>
              {shown.map((spot) => (
                <SpotRow key={spot.id} spot={spot} />
              ))}
            </ul>
            {shown.length < spots.length ? (
              <Button type="button" variant="secondary" size="lg" className="mt-4 w-full tabular-nums" onClick={() => setShowAll(true)}>
                Další pláže ({spots.length - shown.length})
              </Button>
            ) : null}
            {credit}
          </CardPanel>
        </Card>
      ) : null}
    </div>
  );
}
