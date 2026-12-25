import { useId, useState } from 'react'
import { HiChevronDown, HiMagnifyingGlass } from 'react-icons/hi2'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { formatDateTime, formatDecimal, formatFlow, formatHydroName, formatPercent } from '../utils/formatters'
import { DEFAULT_TIME_ZONE } from '../utils/hourlyForecast'
import { expectedFloodLevel, forecastSummary, forecastText } from '../utils/riverForecast'
import {
  LEVEL_MARKS,
  floodStateClass,
  floodStateText,
  gaugeFill,
  hasKnownFloodLevel,
  isFlooded,
  isUrgent,
  matchesQuery,
  type RiverStation,
} from '../utils/riverStations'
import HydroSparkline from './charts/HydroSparkline'

const FIRST_SHOWN = 5
/** In a big flood every endangered gauge would push the map out of reach. */
const MAX_FIRST_SHOWN = 12
const SHOW_MORE_STEP = 20
/** Centimetres over the recorded day below which the river is not worth calling rising or falling. */
const MIN_TREND_CM = 1

function stationValue(station: RiverStation) {
  if (station.height != null) return `${Math.round(station.height)} cm`
  if (station.flow != null) return `${formatFlow(station.flow)} m³/s`
  if (station.waterTemperature != null) return `${formatDecimal(station.waterTemperature)} °C`
  return '—'
}

function trendText({ trend, history }: RiverStation) {
  if (trend == null || Math.abs(trend) < MIN_TREND_CM || !history?.length) return null
  const hours = Math.round((Date.parse(history.at(-1)!.t) - Date.parse(history[0].t)) / 3_600_000)
  return `${trend > 0 ? 'stouplo' : 'kleslo'} o ${Math.abs(Math.round(trend))} cm za ${hours} h`
}

function stateColor(station: RiverStation) {
  if (isFlooded(station)) return ['bg-level-1', 'bg-level-2', 'bg-level-3'][Math.min(3, Number(station.floodLevel)) - 1]
  return hasKnownFloodLevel(station) ? 'bg-info' : 'bg-muted-foreground'
}

/** One bar for every river: the three levels stand at the same places down the whole list. */
function LevelGauge({ station }: { station: RiverStation }) {
  const fill = gaugeFill(station)
  if (fill == null) return null
  const marks = hasKnownFloodLevel(station) ? LEVEL_MARKS : LEVEL_MARKS.slice(0, 1)

  return (
    <span className="relative mt-2 block h-2 w-full rounded-full bg-foreground/10" aria-hidden="true">
      <span className={cn('absolute inset-y-0 left-0 rounded-full', stateColor(station))} style={{ width: `${fill * 100}%` }} />
      {marks.map((mark) => (
        <span key={mark} className="absolute -inset-y-0.5 w-0.5 bg-foreground/60" style={{ left: `${mark * 100}%` }} />
      ))}
    </span>
  )
}

function StationDetail({ station, now }: { station: RiverStation; now: number }) {
  const levels = [station.spa1, station.spa2, station.spa3]
    .map((height, index) => (height == null ? null : `${index + 1}.\u00a0od\u00a0${Math.round(height)}\u00a0cm`))
    .filter(Boolean)
  const facts = [
    ['Povodňové stupně', levels.join(', ')],
    ['Sucho', station.dry == null ? null : `do ${Math.round(station.dry)} cm`],
    [
      'Naplnění',
      station.spaPct == null
        ? null
        : `${formatPercent(station.spaPct)} ${hasKnownFloodLevel(station) ? '1. stupně' : `dlouhodobé meze ${station.fillReference ?? ''}`.trim()}`,
    ],
    ['Průtok', station.flow == null ? null : `${formatFlow(station.flow)} m³/s`],
    ['Teplota vody', station.waterTemperature == null ? null : `${formatDecimal(station.waterTemperature)} °C`],
    ['Vývoj', trendText(station)],
    ['Předpověď ČHMÚ', forecastSummary(station, now)],
    ['Měřeno', station.time ? formatDateTime(station.time, station.country === 'CZ' ? DEFAULT_TIME_ZONE : undefined) : 'čas zdroj neuvádí'],
  ].filter(([, value]) => value)

  return (
    <div className="pb-4 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <HydroSparkline history={station.history} forecast={station.forecast} floodLevel={station.floodLevel} className="mt-3 w-full max-w-sm" />
    </div>
  )
}

export function StationRow({ station, now, startOpen = false }: { station: RiverStation; now: number; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const forecast = forecastText(station, now)
  const panelId = useId()
  const place = [
    formatHydroName(station.river),
    station.distance == null ? null : `${station.distance} km`,
    station.country && station.country !== 'CZ' ? station.country : null,
  ]

  return (
    <li className="border-t border-border/70 first:border-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="press-row block py-3 text-left"
      >
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 font-medium">{formatHydroName(station.name)}</span>
          <span className="flex shrink-0 items-center gap-2 text-lg font-semibold tabular-nums">
            {stationValue(station)}
            <HiChevronDown className={cn('size-4 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none', open && 'rotate-180')} aria-hidden="true" />
          </span>
        </span>
        <span className="flex items-baseline justify-between gap-3 text-sm text-muted-foreground">
          <span className="min-w-0 truncate">{place.filter(Boolean).join(', ')}</span>
          <span className={cn('shrink-0', floodStateClass(station))}>{floodStateText(station)}</span>
        </span>
        <LevelGauge station={station} />
        {forecast ? <span className={cn('mt-2 block text-sm', expectedFloodLevel(station) && 'font-medium')}>{forecast}</span> : null}
      </button>
      {open ? (
        <div id={panelId} className="anim-unfold">
          <StationDetail station={station} now={now} />
        </div>
      ) : null}
    </li>
  )
}

export function RiverStationsSkeleton() {
  return (
    <Card aria-busy="true" aria-label="Načítání stanic">
      <CardPanel className="flex flex-col gap-4 px-4 sm:px-6">
        {Array.from({ length: FIRST_SHOWN }, (_, index) => (
          <Skeleton key={index} className="h-14 w-full" />
        ))}
      </CardPanel>
    </Card>
  )
}

/** Gauges in the order of `rankStations`: the first few at once, all of them through the button or the search. */
export default function RiverStations({ stations, now, attribution }: {
  stations: RiverStation[]
  now: number
  attribution?: string | null
}) {
  const [query, setQuery] = useState('')
  const [extra, setExtra] = useState(0)
  const found = stations.filter((station) => matchesQuery(station, query))
  const urgent = found.filter(isUrgent).length
  const shown = found.slice(0, Math.min(MAX_FIRST_SHOWN, Math.max(FIRST_SHOWN, urgent)) + extra)
  const hidden = found.length - shown.length

  return (
    <Card>
      <CardHeader className="gap-3 px-4 sm:px-6">
        <CardTitle render={<h2 />}>Stanice na řekách</CardTitle>
        <InputGroup className="h-11">
          <InputGroupAddon>
            <HiMagnifyingGlass aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Hledat řeku nebo stanici"
            placeholder="Hledat řeku nebo stanici…"
            autoComplete="off"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setExtra(0)
            }}
          />
        </InputGroup>
      </CardHeader>
      <CardPanel className="px-4 sm:px-6">
        {/* Names the marks that every bar below shares. */}
        <p className="relative mb-1 h-5 text-xs text-muted-foreground" aria-hidden="true">
          <span className="absolute left-0">povodňový stupeň</span>
          {LEVEL_MARKS.map((mark, index) => (
            <span key={mark} className="absolute -translate-x-1/2" style={{ left: `${mark * 100}%` }}>
              {index + 1}.
            </span>
          ))}
        </p>
        {shown.length ? (
          <ul>
            {shown.map((station) => (
              <StationRow key={station.id} station={station} now={now} />
            ))}
          </ul>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">Žádná taková řeka ani stanice v okolí není.</p>
        )}
        {hidden > 0 ? (
          <Button type="button" variant="outline" size="xl" className="mt-2 w-full" onClick={() => setExtra((value) => value + SHOW_MORE_STEP)}>
            Další stanice ({hidden})
          </Button>
        ) : null}
        {attribution ? <p className="mt-3 text-xs text-muted-foreground">Data: {attribution}</p> : null}
      </CardPanel>
    </Card>
  )
}
