import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import type { BenchmarkField } from '../server/benchmark/config'
import type { BenchmarkSource } from '../hooks/useBenchmark'
import {
  BASELINE_SOURCE,
  FIELD_META,
  FULL_CONSENSUS_SOURCE,
  REFERENCE_SOURCE,
  SERIES_COLORS,
  formatCount,
  formatHorizon,
  formatNumber,
  formatPercent,
  formatSigned,
  formatSignedPercent,
  sourceName,
} from '../utils/benchmarkFormat'
import type { Highlight } from '../utils/benchmarkFormat'
import { hasEnoughData, rankedSources } from '../utils/benchmarkSummary'
import { SourceFavicon } from './FieldSources'
import { sourcePublisher } from './sourceMarks'

function HighlightButton({ source, slot, onToggle }: { source: BenchmarkSource; slot: number | undefined; onToggle: (id: string) => void }) {
  return (
    <button
      type="button"
      aria-pressed={slot !== undefined}
      aria-label={`Zvýraznit v grafech: ${sourceName(source)}`}
      onClick={() => onToggle(source.id)}
      className="relative -ml-1.5 flex size-6 shrink-0 items-center justify-center rounded-full after:absolute hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:after:-inset-2.5"
    >
      <span
        className={cn('size-3 rounded-full border-[1.5px] transition-colors duration-(--t-fast)', slot === undefined ? 'border-muted-foreground/60' : 'border-transparent')}
        style={slot === undefined ? undefined : { background: SERIES_COLORS[slot] }}
      />
    </button>
  )
}

/**
 * Stays at the edge while the numbers scroll under it, so it needs a ground of its own, also under the pointer. The
 * line at its side is there only where a table can be wider than the screen.
 */
export const STICKY_CELL =
  'sticky left-0 z-1 bg-card pl-4 font-medium after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-border sm:pl-5 lg:after:hidden [tr:hover>&]:bg-[color-mix(in_srgb,var(--foreground)_4%,var(--card))]'

/** Lines belong to the cells: those of rows disappear under a cell that stays. */
export const TABLE_CLASS =
  'border-separate border-spacing-0 tabular-nums [&_td]:py-1.5 [&_td:last-child]:pr-4 [&_th]:border-b [&_th:last-child]:pr-4 [&_tr:not(:last-child)>td]:border-b sm:[&_td:last-child]:pr-5 sm:[&_th:last-child]:pr-5'

export default function BenchmarkTable({
  sources,
  field,
  group,
  highlights,
  onToggleHighlight,
}: {
  sources: BenchmarkSource[]
  field: BenchmarkField
  group: string
  highlights: Highlight[]
  onToggleHighlight: (id: string) => void
}) {
  const meta = FIELD_META[field]
  const ranked = rankedSources(sources, field, group)
  const slotOf = new Map(highlights.map((entry) => [entry.id, entry.slot]))
  const isRain = field === 'rain'
  const hasAvailability = ranked.some((source) => source.availability !== null)
  // Second, right after the number the table is sorted by: a phone shows only the first columns,
  // and the plain error next to the names made the order look wrong.
  const errorHeading = `Chyba (${meta.unit}${isRain ? '/6 h' : ''})`
  let rank = 0

  return (
    <Table className={cn(TABLE_CLASS, 'text-muted-foreground')}>
      <TableHeader>
        <TableRow>
          <TableHead className={STICKY_CELL}>
            <span className="flex">
              <span className="mr-9 hidden w-5 text-right sm:block" aria-hidden="true">#</span>
              Zdroj
            </span>
          </TableHead>
          {isRain ? (
            <>
              <TableHead className="text-right">ETS</TableHead>
              <TableHead className="text-right">{errorHeading}</TableHead>
              <TableHead className="text-right">Zachycené deště</TableHead>
              <TableHead className="text-right">Plané poplachy</TableHead>
            </>
          ) : (
            <>
              <TableHead className="text-right">Proti otevřeným</TableHead>
              <TableHead className="text-right">{errorHeading}</TableHead>
              <TableHead className="text-right">Zkreslení</TableHead>
              <TableHead className="text-right">{meta.withinLabel}</TableHead>
            </>
          )}
          <TableHead className="text-right">Dohled</TableHead>
          <TableHead className="text-right">Dosah</TableHead>
          {hasAvailability ? <TableHead className="text-right">Dostupnost</TableHead> : null}
          <TableHead className="text-right">Párů</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {ranked.map((source) => {
          const stats = source.groups[group]
          const counted = hasEnoughData(source, group)
          if (counted) rank += 1
          // The table is sorted by this one, the rest only explains it.
          const mainCell = cn('text-right font-medium', counted && 'text-foreground')
          const errorCell = <TableCell className="text-right">{formatNumber(stats.mae, field === 'wind' ? 1 : 2)}</TableCell>
          return (
            <TableRow key={source.id}>
              <TableCell className={STICKY_CELL}>
                {/* On a phone a long name would push every number out of view. */}
                <span className="flex w-36 items-center gap-1.5 sm:w-auto">
                  <span className="hidden w-5 shrink-0 text-right font-normal sm:block">{counted ? rank : '–'}</span>
                  <span className="ml-1.5 max-sm:contents"><HighlightButton source={source} slot={slotOf.get(source.id)} onToggle={onToggleHighlight} /></span>
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 leading-tight whitespace-normal sm:whitespace-nowrap">
                    <span className={cn('inline-flex items-center gap-1.5', counted && 'text-foreground', (source.id === REFERENCE_SOURCE || source.id === FULL_CONSENSUS_SOURCE) && 'font-semibold')}>
                      {sourcePublisher(source.id) ? <SourceFavicon sourceId={source.id} className="size-4" /> : null}
                      {sourceName(source)}
                    </span>
                    {source.id === BASELINE_SOURCE ? <Badge variant="secondary">srovnání</Badge> : null}
                    {source.restricted ? <Badge variant="secondary">2 stanice</Badge> : null}
                    {counted ? null : <Badge variant="secondary">málo dat</Badge>}
                  </span>
                </span>
              </TableCell>
              {isRain ? (
                <>
                  <TableCell className={mainCell}>{formatNumber(stats.ets, 2)}</TableCell>
                  {errorCell}
                  <TableCell className="text-right">{formatPercent(stats.hitRate)}</TableCell>
                  <TableCell className="text-right">{formatPercent(stats.falseAlarmRatio)}</TableCell>
                </>
              ) : (
                <>
                  <TableCell className={mainCell}>
                    {source.id === REFERENCE_SOURCE ? 'základ' : formatSignedPercent(stats.vsReference)}
                  </TableCell>
                  {errorCell}
                  <TableCell className="text-right">{formatSigned(stats.bias, field === 'wind' ? 1 : 2)}</TableCell>
                  <TableCell className="text-right">{formatPercent(stats.withinShare)}</TableCell>
                </>
              )}
              <TableCell className="text-right">{formatHorizon(source.horizonHours)}</TableCell>
              <TableCell className="text-right">{formatHorizon(source.reachHours)}</TableCell>
              {hasAvailability ? <TableCell className="text-right">{formatPercent(source.availability)}</TableCell> : null}
              <TableCell className="text-right">{formatCount(stats.n)}</TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
