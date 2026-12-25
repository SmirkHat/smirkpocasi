import { useState } from 'react';
import { Waves } from 'lucide-react';
import { Area, AreaChart, ResponsiveContainer, XAxis, YAxis, Tooltip as RechartsTooltip } from 'recharts';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardPanel, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatClock, formatDecimal } from '../utils/formatters';
import { getChartTheme } from './charts/chartTheme';

/** "2026-12-24" → "24. 12." */
function shortDate(date) {
  const [, month, day] = String(date || '').split('-');
  return day ? `${Number(day)}. ${Number(month)}.` : '';
}

function formatSeaTemp(value) {
  if (!Number.isFinite(Number(value))) return '—';
  return `${formatDecimal(value)} °C`;
}

function sstFill(temp) {
  if (!Number.isFinite(temp)) return 'var(--muted-foreground)';
  if (temp < 16) return '#38bdf8';
  if (temp < 20) return '#22d3ee';
  if (temp < 24) return '#2dd4bf';
  if (temp < 27) return '#f59e0b';
  return '#f97316';
}

const CALM_WAVE_M = 0.1;

function formatTrend(trend) {
  if (trend == null || !Number.isFinite(trend) || Math.abs(trend) < 0.3) return null;
  const arrow = trend > 0 ? '↑' : '↓';
  return `${arrow} ${formatDecimal(Math.abs(trend))} °C za 7 dní`;
}

function TempSparkline({ history, temperature }) {
  const theme = getChartTheme();
  const data = (history || []).map((row) => ({ v: row.v }));
  if (data.length < 2) return null;
  const color = sstFill(temperature);

  return (
    <div className="mt-2 h-8 w-full max-w-[200px]" role="img" aria-label="Průběh teploty vody">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
          <Area
            type="monotone"
            dataKey="v"
            stroke={color || theme.info}
            fill={color || theme.info}
            fillOpacity={0.2}
            strokeWidth={1.5}
            isAnimationActive={false}
            dot={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function ForecastStrip({ forecast, temperature }) {
  const theme = getChartTheme();
  const data = (forecast || []).map((row) => ({
    day: shortDate(row.date),
    t: row.temperature,
  }));
  if (data.length < 2) return null;
  const color = sstFill(temperature);

  return (
    <div className="mt-3 h-28 w-full" role="img" aria-label="Předpověď teploty vody na 7 dní">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 26, left: 0, bottom: 0 }}>
          <XAxis dataKey="day" interval={1} tick={{ fill: theme.muted, fontSize: 12 }} axisLine={false} tickLine={false} />
          <YAxis
            domain={['dataMin - 1', 'dataMax + 1']}
            tick={{ fill: theme.muted, fontSize: 12 }}
            tickFormatter={(value) => `${Math.round(value)}°`}
            axisLine={false}
            tickLine={false}
            width={36}
          />
          <RechartsTooltip
            contentStyle={{
              background: theme.card,
              border: `1px solid ${theme.border}`,
              borderRadius: 8,
              fontSize: 12,
            }}
            formatter={(value) => [`${formatDecimal(value)} °C`, 'Voda']}
          />
          <Area
            type="monotone"
            dataKey="t"
            stroke={color || theme.info}
            fill={color || theme.info}
            fillOpacity={0.18}
            strokeWidth={2}
            isAnimationActive={false}
            dot={{ r: 2.5, fill: color || theme.info, strokeWidth: 0 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function waveMeta(spot) {
  if (!Number.isFinite(spot.waveHeight)) return [];
  if (spot.waveHeight < CALM_WAVE_M) return ['moře klidné'];

  const parts = [`vlny ${formatDecimal(spot.waveHeight)} m${spot.waveDirectionLabel ? ` od ${spot.waveDirectionLabel}` : ''}`];
  if (spot.wavePeriod != null) parts.push(`perioda ${formatDecimal(spot.wavePeriod)} s`);
  if (spot.windWaveHeight >= CALM_WAVE_M) parts.push(`od větru ${formatDecimal(spot.windWaveHeight)} m`);
  if (spot.swellWaveHeight >= CALM_WAVE_M) parts.push(`mrtvé vlny ${formatDecimal(spot.swellWaveHeight)} m`);
  return parts;
}

const FIRST_SHOWN = 5;

export default function MarinePanel({ data, loading, error }) {
  const [showAll, setShowAll] = useState(false);
  const nearest = data?.nearest;
  // The nearest beach has its own box above the list.
  const spots = (data?.spots || []).filter((spot) => spot.id !== nearest?.id);

  if (loading && !data) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Moře</CardTitle>
        </CardHeader>
        <CardPanel className="space-y-3">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </CardPanel>
      </Card>
    );
  }

  if (error && !data) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Moře</CardTitle>
        </CardHeader>
        <CardPanel>
          <p className="text-sm text-destructive">Teplotu moře se nepodařilo načíst. {error}</p>
        </CardPanel>
      </Card>
    );
  }

  if (!nearest && !spots.length) {
    return <p className="py-10 text-center text-sm text-muted-foreground">Teploty moře teď chybí.</p>;
  }

  const shown = showAll ? spots : spots.slice(0, FIRST_SHOWN);

  const nearestMeta = nearest ? waveMeta(nearest) : [];
  const nearestTrend = nearest ? formatTrend(nearest.trend) : null;

  return (
    <Card>
      <CardHeader className="gap-1">
        <CardTitle render={<h2 />}>Teplota moře</CardTitle>
        {data?.attribution ? (
          <p className="text-xs text-muted-foreground">{data.attribution}</p>
        ) : null}
        {error ? <p className="text-xs text-warning">{error} Data jsou z {formatClock(data.updatedAt)}.</p> : null}
      </CardHeader>
      <CardPanel>
        {nearest ? (
          <div className="mb-4 rounded-xl border border-border/60 bg-muted/30 px-3 py-3">
            <p className="text-sm text-muted-foreground">
              Nejbližší pláž
              {nearest.distanceKm != null ? ` · ${nearest.distanceKm} km` : ''}
            </p>
            <div className="mt-1 flex items-baseline justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-base font-semibold text-foreground">{nearest.name}</p>
                <p className="truncate text-xs text-muted-foreground">{nearest.region}</p>
              </div>
              <p className="shrink-0 text-2xl font-semibold tabular-nums" style={{ color: sstFill(nearest.temperature) }}>
                {formatSeaTemp(nearest.temperature)}
              </p>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
              {nearestMeta.map((part) => (
                <span key={part}>{part}</span>
              ))}
              {nearestTrend ? (
                <span>{nearestTrend}</span>
              ) : null}
            </div>
            <TempSparkline history={nearest.history} temperature={nearest.temperature} />
            <ForecastStrip forecast={nearest.forecast} temperature={nearest.temperature} />
          </div>
        ) : null}

        <div className="divide-y divide-border">
          {shown.map((spot) => {
            const meta = waveMeta(spot);
            const trend = formatTrend(spot.trend);
            return (
              <div
                key={spot.id}
                className="grid w-full grid-cols-[auto_1fr_auto] items-start gap-3 py-3 text-left first:pt-0 last:pb-0"
              >
                <Waves
                  className="mt-0.5 size-6"
                  style={{ color: sstFill(spot.temperature) }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-foreground">{spot.name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {spot.region}
                    {spot.distanceKm != null ? ` · ${spot.distanceKm} km` : ''}
                  </div>
                  {meta.length || trend ? (
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      {meta.map((part) => (
                        <span key={part}>{part}</span>
                      ))}
                      {trend ? (
                        <span>{trend}</span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <span
                  className="text-sm font-semibold tabular-nums"
                  style={{ color: sstFill(spot.temperature) }}
                >
                  {formatSeaTemp(spot.temperature)}
                </span>
              </div>
            );
          })}
        </div>
        {shown.length < spots.length ? (
          <Button type="button" variant="outline" size="xl" className="mt-3 w-full" onClick={() => setShowAll(true)}>
            Další místa ({spots.length - shown.length})
          </Button>
        ) : null}
      </CardPanel>
    </Card>
  );
}
