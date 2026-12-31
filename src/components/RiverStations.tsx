import { useId, useState } from 'react'
import { IconChevronDownFilled, IconSearchFilled } from '@/components/ui/icons'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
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
import { keepTogether } from '../utils/typography'
import HydroSparkline from './charts/HydroSparkline'
import { RiverOutlook } from './RiverOutlook'

const FIRST_SHOWN = 5
/** In a big flood every endangered gauge would push the map out of reach. */
const MAX_FIRST_SHOWN = 12
const SHOW_MORE_STEP = 20
/** Centimetres over the recorded day below which the river is not worth calling rising or falling. */
const MIN_TREND_CM = 1

function stationValue(station: RiverStation) {
  if (station.height != null) return [Math.round(station.height), 'cm']
  if (station.flow != null) return [formatFlow(station.flow), 'm³/s']
  if (station.waterTemperature != null) return [formatDecimal(station.waterTemperature), '°C']
  return ['—']
}

function trendText({ trend, history }: RiverStation) {
  if (trend == null || Math.abs(trend) < MIN_TREND_CM || !history?.length) return null
  const hours = Math.round((Date.parse(history.at(-1)!.t) - Date.parse(history[0].t)) / 3_600_000)
  return `${trend > 0 ? 'stouplo' : 'kleslo'} o ${Math.abs(Math.round(trend))}\u00a0cm za\u00a0${hours}\u00a0h`
}

const LEVEL_FILLS = ['bg-level-1', 'bg-level-2', 'bg-level-3']
const LEVEL_TINTS = ['bg-level-1/16', 'bg-level-2/18', 'bg-level-3/25']
/** The stretch below the first level and then one for each level, in a shade that a river has to reach to light up. */
const ZONES = ['bg-foreground/10', 'bg-level-1/25', 'bg-level-2/25', 'bg-level-3/35']

function levelIndex(station: RiverStation) {
  return Math.min(3, Number(station.floodLevel)) - 1
}

function fillColor(station: RiverStation) {
  if (isFlooded(station)) return LEVEL_FILLS[levelIndex(station)]
  return hasKnownFloodLevel(station) ? 'bg-info' : 'bg-muted-foreground'
}

/** One bar for every river: the three levels stand at the same places down the whole list. */
function LevelGauge({ station, className }: { station: RiverStation; className?: string }) {
  const fill = gaugeFill(station)
  if (fill == null) return null
  const isKnown = hasKnownFloodLevel(station)
  const edges = [0, ...(isKnown ? LEVEL_MARKS : LEVEL_MARKS.slice(0, 1)), 1]

  return (
    <span className={cn('flex h-1.5 gap-0.5 overflow-hidden rounded-full', className)} aria-hidden="true">
      {edges.slice(1).map((end, index) => {
        const start = edges[index]
        const share = Math.min(1, Math.max(0, (fill - start) / (end - start)))
        return (
          <span key={end} className={cn('relative', isKnown ? ZONES[index] : 'bg-foreground/10')} style={{ flex: `${end - start} 1 0` }}>
            <span className={cn('absolute inset-y-0 left-0', fillColor(station))} style={{ width: `${share * 100}%` }} />
          </span>
        )
      })}
    </span>
  )
}

function StateLabel({ station }: { station: RiverStation }) {
  const text = floodStateText(station)
  if (isFlooded(station)) return <span className={cn('ml-auto rounded-md px-2 py-0.5', LEVEL_TINTS[levelIndex(station)], floodStateClass(station))}>{text}</span>
  return <span className={cn('ml-auto', hasKnownFloodLevel(station) ? floodStateClass(station) : 'text-muted-foreground/80')}>{text}</span>
}

function StationDetail({ station, now }: { station: RiverStation; now: number }) {
  const levels = [station.spa1, station.spa2, station.spa3]
    .map((height, index) => (height == null ? null : `${index + 1}.\u00a0od\u00a0${Math.round(height)}\u00a0cm`))
    .filter(Boolean)
  const timeZone = station.country === 'CZ' ? DEFAULT_TIME_ZONE : undefined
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
  ].filter(([, value]) => value)

  return (
    <div className="flex flex-col gap-3 pt-1 pb-4 text-sm">
      <p className="text-muted-foreground">Měřeno: {station.time ? formatDateTime(station.time, timeZone) : 'čas zdroj neuvádí'}</p>
      <HydroSparkline history={station.history} forecast={station.forecast} floodLevel={station.floodLevel} timeZone={timeZone} />
      {facts.length ? (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {station.hasFlowOutlook && <RiverOutlook stationId={String(station.id)} now={now} />}
    </div>
  )
}

export function StationRow({ station, now, startOpen = false }: { station: RiverStation; now: number; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const forecast = forecastText(station, now)
  const panelId = useId()
  const [value, unit] = stationValue(station)
  const place = [
    formatHydroName(station.river),
    station.distance == null ? null : `${station.distance}\u00a0km`,
    station.country && station.country !== 'CZ' ? station.country : null,
  ]
    .filter(Boolean)
    .join(', ')

  return (
    <li data-open={open || undefined} className="group/row -mx-2 rounded-lg px-2 data-open:bg-foreground/5">
      {/* Not next to an opened row, whose own surface sets it apart. */}
      <div className="border-t border-border group-first/row:border-transparent group-data-open/row:border-transparent [li[data-open]+li>&]:border-transparent" />
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        // The number, the state and the end of the bar stand on one line down the list; the arrow has a column of its own.
        className="press-row grid grid-cols-[minmax(0,1fr)_1rem] gap-x-3 py-3 text-left"
      >
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 font-medium">{formatHydroName(station.name)}</span>
          <span className="shrink-0">
            <span className="text-lg leading-6 font-semibold tabular-nums">{value}</span>
            {unit ? <span className="text-sm text-muted-foreground"> {unit}</span> : null}
          </span>
        </span>
        <IconChevronDownFilled className={cn('mt-1 size-4 text-muted-foreground transition-transform duration-(--t-base) ease-(--ease-out)', open && 'rotate-180')} aria-hidden="true" />
        {/* Where both do not fit, the state goes below and stays at the right edge. */}
        <span className="col-start-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
          <span className="text-muted-foreground">{place}</span>
          <StateLabel station={station} />
        </span>
        <LevelGauge station={station} className="col-start-1 mt-2.5" />
        {forecast ? <span className={cn('col-start-1 mt-2 text-sm text-pretty', expectedFloodLevel(station) && 'font-medium')}>{keepTogether(forecast)}</span> : null}
      </button>
      {open ? (
        <div id={panelId} className="motion-panel">
          <StationDetail station={station} now={now} />
        </div>
      ) : null}
    </li>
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
      <CardHeader className="gap-3">
        <CardTitle render={<h2 />}>Stanice na řekách</CardTitle>
        <InputGroup className="h-11">
          <InputGroupAddon>
            <IconSearchFilled aria-hidden="true" />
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
      <CardPanel>
        {/* Names the marks that every bar below shares. */}
        <p className="relative mr-7 h-4 text-xs text-muted-foreground" aria-hidden="true">
          Povodňový stupeň
          {LEVEL_MARKS.map((mark, index) => (
            <span key={mark} className="absolute top-0 pl-0.5" style={{ left: `${mark * 100}%` }}>
              {index + 1}.
            </span>
          ))}
        </p>
        {shown.length ? (
          <ul className="mt-1">
            {shown.map((station) => (
              <StationRow key={station.id} station={station} now={now} />
            ))}
          </ul>
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">Žádná taková řeka ani stanice v&nbsp;okolí není.</p>
        )}
        {hidden > 0 ? (
          <Button type="button" variant="secondary" size="lg" className="mt-1 w-full tabular-nums" onClick={() => setExtra((value) => value + SHOW_MORE_STEP)}>
            Další stanice ({hidden})
          </Button>
        ) : null}
        {attribution ? <p className="mt-4 text-xs leading-relaxed text-pretty text-muted-foreground">Data: {attribution}</p> : null}
      </CardPanel>
    </Card>
  )
}
