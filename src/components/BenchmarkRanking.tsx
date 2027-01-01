import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { BenchmarkSource } from '../hooks/useBenchmark'
import type { BenchmarkField } from '../server/benchmark/config'
import { BASELINE_COLOR, BASELINE_SOURCE, FULL_CONSENSUS_SOURCE, SERIES_COLORS, sourceName, type Highlight } from '../utils/benchmarkFormat'
import { gapText, scoreText, type Standing } from '../utils/benchmarkStanding'
import { SourceFavicon } from './FieldSources'
import { sourcePublisher } from './sourceMarks'

const SHOWN_AT_FIRST = 8
/** A gap this big fills its side of the scale. One hopeless source must not flatten all the others. */
const WIDEST = 0.5
/** The side of the better ones, never so narrow that the line in the middle would stand at the edge. */
const NARROWEST = 0.12

/** The full forecast needs the commercial sources, so it is measured only where they are. */
const isMeasuredAtTwo = ({ id, restricted }: BenchmarkSource) => restricted || id === FULL_CONSENSUS_SOURCE

/** Left of the line is better than this app, right of it worse. */
function GapBar({ gap, middle, perUnit, color }: { gap: number; middle: number; perUnit: number; color?: string }) {
  const width = Math.min(Math.abs(gap), WIDEST) * perUnit
  return (
    <span className="relative block h-full" aria-hidden="true">
      <span
        className={cn('absolute top-1/2 h-2 -translate-y-1/2', gap < 0 ? 'rounded-l-full' : 'rounded-r-full', color ? '' : 'bg-foreground/28')}
        style={{ width: `${width}%`, left: `${gap < 0 ? middle - width : middle}%`, background: color }}
      />
    </span>
  )
}

/** Everybody against this app, which is the line that all bars start from. */
export function BenchmarkRanking({ place, sources, field, group, highlights, onToggleHighlight }: {
  place: Standing
  sources: BenchmarkSource[]
  field: BenchmarkField
  group: string
  highlights: Highlight[]
  onToggleHighlight: (id: string) => void
}) {
  const [showsAll, setShowsAll] = useState(false)
  const { ranked, own, gaps } = place
  const baseline = sources.find(({ id }) => id === BASELINE_SOURCE)
  const shown = ranked.filter((source, index) => showsAll || index < SHOWN_AT_FIRST || source === own)
  const rows = baseline && gaps.get(baseline.id) != null ? [...shown, baseline] : shown
  const slotOf = new Map(highlights.map(({ id, slot }) => [id, slot]))

  const best = Math.max(NARROWEST, ...ranked.map(({ id }) => -(gaps.get(id) ?? 0)))
  const perUnit = 100 / (Math.min(best, WIDEST) + WIDEST)
  const middle = Math.min(best, WIDEST) * perUnit
  const columns = 'grid grid-cols-[1.5rem_minmax(0,1fr)_28%_3.25rem] items-center gap-x-2 max-[22rem]:grid-cols-[1.25rem_minmax(0,1fr)_18%_3rem] sm:grid-cols-[2rem_minmax(0,15rem)_minmax(0,1fr)_4.5rem] sm:gap-x-4'

  return (
    <>
      <div className={cn(columns, 'pb-1.5 text-xs text-muted-foreground')} aria-hidden="true">
        <span className="col-span-2" />
        <span className="relative h-4">
          <span className="absolute right-0 whitespace-nowrap">{'horší\u00a0→'}</span>
          <span className="absolute -translate-x-full pr-1.5 whitespace-nowrap" style={{ left: `${middle}%` }}>{'←\u00a0lepší'}</span>
        </span>
      </div>
      <ol className="text-sm sm:text-base">
        {rows.map((source) => {
          const isOwn = source === own
          const isBaseline = source === baseline
          const slot = slotOf.get(source.id)
          const gap = gaps.get(source.id) ?? null
          return (
            <li key={source.id}>
              <button
                type="button"
                aria-pressed={slot !== undefined}
                onClick={() => onToggleHighlight(source.id)}
                className={cn(columns, 'relative -mx-2 w-[calc(100%+1rem)] rounded-lg px-2 text-left outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring', isOwn && 'bg-foreground/9 font-semibold hover:bg-foreground/12')}
              >
                <span className="text-right text-muted-foreground tabular-nums">{isBaseline ? '' : `${ranked.indexOf(source) + 1}.`}</span>
                <span className="flex min-h-11 min-w-0 items-center gap-2 py-1.5 leading-tight">
                  {isOwn ? <img src="/logo.svg" alt="" className="h-3.5 w-auto shrink-0 max-[22rem]:hidden" /> : sourcePublisher(source.id) ? <SourceFavicon decorative sourceId={source.id} className="size-4 max-sm:hidden" /> : null}
                  <span className={cn('min-w-0 break-words', isBaseline && 'text-muted-foreground')}>
                    {sourceName(source)}
                    {isMeasuredAtTwo(source) ? <span className="text-muted-foreground" title="Měřeno jen na 2 stanicích">*</span> : null}
                  </span>
                </span>
                <span className="relative h-11 self-center">
                  <span className={cn('absolute inset-y-0 w-px', isOwn ? 'w-0.5 bg-foreground' : 'bg-input')} style={{ left: `${middle}%` }} aria-hidden="true" />
                  {isOwn || gap === null ? null : <GapBar gap={gap} middle={middle} perUnit={perUnit} color={slot === undefined ? (isBaseline ? BASELINE_COLOR : undefined) : SERIES_COLORS[slot]} />}
                </span>
                <span className={cn('text-right whitespace-nowrap tabular-nums', isOwn ? '' : 'text-muted-foreground')}>
                  {isOwn ? scoreText(own, field, group) : gapText(gap, field)}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      {ranked.length > shown.length || showsAll ? (
        <Button variant="secondary" className="mt-2 w-full" aria-expanded={showsAll} onClick={() => setShowsAll(!showsAll)}>
          {showsAll ? 'Jen nejlepší' : `Všech ${ranked.length} zdrojů`}
        </Button>
      ) : null}
      {rows.some(isMeasuredAtTwo) ? <p className="mt-3 text-xs text-muted-foreground">* Měřeno jen na 2 stanicích.</p> : null}
    </>
  )
}
