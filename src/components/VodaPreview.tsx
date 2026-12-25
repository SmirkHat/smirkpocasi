import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { useHydro } from '../hooks/useHydro'
import { useMarine } from '../hooks/useMarine'
import { floodStateClass, floodStateText, oldRiverText, oldRiverTime, rankStations } from '../utils/riverStations'
import { formatDecimal, formatFlow, formatHydroName } from '../utils/formatters'
import {
  nearestDistanceKm,
  resolveWaterPriority,
  riverStationDistance,
} from '../utils/waterPriority'

/** The nearest few answer "is the river up"; the rest is one tap away. */
const PREVIEW_LIMIT = 3

function formatKm(km: number | null | undefined) {
  if (km == null || !Number.isFinite(km)) return null
  return `${Math.round(km)} km`
}

function formatSeaTemp(value: number | null | undefined) {
  if (!Number.isFinite(Number(value))) return '—'
  return `${formatDecimal(value)} °C`
}

function riverValue(profile) {
  if (profile.height != null) return `${Math.round(profile.height)} cm`
  if (profile.flow != null) return `${formatFlow(profile.flow)} m³/s`
  return formatSeaTemp(profile.waterTemperature)
}

/**
 * Home teaser for /hydro — rivers win unless the nearest sea is strictly closer.
 */
export default function VodaPreview({
  location,
  now,
}: {
  location: { lat?: number; lon?: number; name?: string } | null
  now: number
}) {
  const hydro = useHydro(PREVIEW_LIMIT, location, '')
  const marine = useMarine(location, PREVIEW_LIMIT)

  const oldSince = oldRiverTime(hydro.data?.updatedAt, hydro.offline, now)

  const preview = useMemo(() => {
    const rivers = rankStations(hydro.data?.profiles || [], hydro.data?.mapStations || [], location, oldSince).slice(0, PREVIEW_LIMIT)
    const seas = (marine.data?.spots || []).slice(0, PREVIEW_LIMIT)
    const nearestRiverKm = nearestDistanceKm(rivers.map(riverStationDistance))
    const nearestSeaKm = nearestDistanceKm([
      marine.data?.nearest?.distanceKm,
      ...seas.map((spot) => spot.distanceKm),
    ])

    const hasRivers = rivers.length > 0
    const hasSeas = seas.length > 0
    const mode = resolveWaterPriority({
      nearestRiverKm,
      nearestSeaKm,
      hasRivers,
      hasSeas,
    })

    return {
      mode,
      rivers,
      seas,
      nearestRiverKm,
      nearestSeaKm,
      secondary:
        mode === 'rivers' && hasSeas
          ? {
              label: marine.data?.nearest?.name || seas[0]?.name,
              distanceKm: nearestSeaKm,
              kind: 'seas' as const,
            }
          : mode === 'seas' && hasRivers
            ? {
                label: formatHydroName(rivers[0]?.river || rivers[0]?.name),
                distanceKm: nearestRiverKm,
                kind: 'rivers' as const,
              }
            : null,
    }
  }, [hydro.data, marine.data, location, oldSince])

  const hydroPending = hydro.available && hydro.loading && !hydro.data
  const marinePending = marine.loading && !marine.data
  const loading = hydroPending || marinePending

  if (loading) {
    return (
      <Card className="h-full" aria-busy="true" aria-label="Načítání stavu vody v okolí">
        <CardHeader className="px-4 sm:px-6">
          <CardTitle>Voda</CardTitle>
        </CardHeader>
        <CardPanel className="space-y-3 px-4 sm:px-6">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </CardPanel>
      </Card>
    )
  }

  if (!preview.mode) return null

  const rows =
    preview.mode === 'rivers'
      ? preview.rivers.map((profile) => ({
          id: profile.id,
          name: formatHydroName(profile.name),
          detail: [
            formatHydroName(profile.river),
            formatKm(riverStationDistance(profile)),
            profile.country && profile.country !== 'CZ' ? profile.country : null,
          ],
          value: riverValue(profile),
          state: floodStateText(profile),
          stateClass: floodStateClass(profile),
        }))
      : preview.seas.map((spot) => ({
          id: spot.id,
          name: spot.name,
          detail: [spot.region, formatKm(spot.distanceKm)],
          value: formatSeaTemp(spot.temperature),
          state: null,
          stateClass: null,
        }))

  return (
    <Card className="h-full">
      <CardHeader className="px-4 sm:px-6">
        <CardTitle render={<h2 />}>{preview.mode === 'rivers' ? 'Řeky v okolí' : 'Teplota moře'}</CardTitle>
        <CardAction>
          <Button render={<Link to="/hydro" />} variant="ghost" size="sm" className="-my-2 -mr-2">
            Všechny stanice
          </Button>
        </CardAction>
      </CardHeader>
      <CardPanel className="px-4 sm:px-6">
        {oldSince && preview.mode === 'rivers' ? (
          <p className="pb-2.5 text-sm font-medium text-warning-foreground">{oldRiverText(oldSince, hydro.offline)}</p>
        ) : null}
        <ul className="divide-y divide-border/70">
          {rows.map((row) => (
            <li key={row.id} className="flex items-baseline justify-between gap-3 py-2.5 first:pt-0">
              <span className="min-w-0">
                <span className="block truncate font-medium">{row.name}</span>
                <span className="block truncate text-sm text-muted-foreground">{row.detail.filter(Boolean).join(', ')}</span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-lg font-semibold tabular-nums">{row.value}</span>
                {row.state ? <span className={cn('block text-sm', row.stateClass)}>{row.state}</span> : null}
              </span>
            </li>
          ))}
        </ul>
        {preview.secondary ? (
          <p className="border-t border-border/70 pt-2.5 text-sm text-muted-foreground">
            {preview.secondary.kind === 'seas' ? 'Nejbližší moře' : 'Nejbližší řeka'}
            {preview.secondary.label ? `: ${preview.secondary.label}` : ''}
            {preview.secondary.distanceKm != null ? `, ${formatKm(preview.secondary.distanceKm)}` : ''}
          </p>
        ) : null}
      </CardPanel>
    </Card>
  )
}
