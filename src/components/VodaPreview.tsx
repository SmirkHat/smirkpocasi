import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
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
/** Beside the longer column of a wide screen there is room for more. */
const WIDE_PREVIEW_LIMIT = 5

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
  isAllowed = true,
}: {
  location: { lat?: number; lon?: number; name?: string } | null
  now: number
  /** False while the weather itself is still loading, which comes first. */
  isAllowed?: boolean
}) {
  const hydro = useHydro(isAllowed ? location : null)
  const marine = useMarine(isAllowed ? location : null)

  const oldSince = oldRiverTime(hydro.data?.updatedAt, hydro.offline, now)

  const preview = useMemo(() => {
    const rivers = rankStations(hydro.data?.profiles || [], hydro.data?.mapStations || [], location, oldSince).slice(0, WIDE_PREVIEW_LIMIT)
    const seas = (marine.data?.spots || []).slice(0, WIDE_PREVIEW_LIMIT)
    const nearestRiverKm = nearestDistanceKm(rivers.slice(0, PREVIEW_LIMIT).map(riverStationDistance))
    const nearestSeaKm = nearestDistanceKm([
      marine.data?.nearest?.distanceKm,
      ...seas.slice(0, PREVIEW_LIMIT).map((spot) => spot.distanceKm),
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

  if (loading || !isAllowed) {
    return (
      <Card className="min-h-72" aria-busy="true">
        <CardHeader>
          <CardTitle render={<h2 />}>Voda v okolí</CardTitle>
        </CardHeader>
        <CardPanel className="text-sm text-muted-foreground">Načítají se stavy řek a teplota moře.</CardPanel>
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
    <Card>
      <CardHeader>
        <CardTitle render={<h2 />}>{preview.mode === 'rivers' ? 'Řeky v okolí' : 'Teplota moře'}</CardTitle>
        <CardAction>
          <Button render={<Link to="/hydro" />} variant="secondary" size="sm" className="-my-1.5">
            {preview.mode === 'rivers' ? 'Všechny stanice' : 'Všechny pláže'}
          </Button>
        </CardAction>
      </CardHeader>
      <CardPanel>
        {oldSince && preview.mode === 'rivers' ? (
          <p className="mb-3 rounded-lg bg-warning/12 px-3 py-2.5 text-sm text-pretty text-warning-foreground">{oldRiverText(oldSince, hydro.offline)}</p>
        ) : null}
        <ul className="divide-y divide-border">
          {rows.map((row, index) => (
            <li key={row.id} className={cn('py-3 first:pt-0 last:pb-0', index === PREVIEW_LIMIT - 1 && 'max-lg:pb-0', index >= PREVIEW_LIMIT && 'max-lg:hidden')}>
              <p className="flex items-baseline justify-between gap-4">
                <span className="truncate font-medium">{row.name}</span>
                <span className="shrink-0 font-semibold tabular-nums">{row.value}</span>
              </p>
              <p className="flex items-baseline justify-between gap-4 text-sm">
                <span className="truncate text-muted-foreground">{row.detail.filter(Boolean).join(', ')}</span>
                {row.state ? <span className={cn('shrink-0', row.stateClass)}>{row.state}</span> : null}
              </p>
            </li>
          ))}
        </ul>
        {preview.secondary ? (
          <p className="mt-3 border-t border-border pt-3 text-sm text-muted-foreground">
            {preview.secondary.kind === 'seas' ? 'Nejbližší moře' : 'Nejbližší řeka'}
            {preview.secondary.label ? `: ${preview.secondary.label}` : ''}
            {preview.secondary.distanceKm != null ? `, ${formatKm(preview.secondary.distanceKm)}` : ''}
          </p>
        ) : null}
      </CardPanel>
    </Card>
  )
}
