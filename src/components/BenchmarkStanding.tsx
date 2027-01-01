import { Tabs, TabsPrimitive } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import type { BenchmarkReport } from '../hooks/useBenchmark'
import type { BenchmarkField } from '../server/benchmark/config'
import { scoreText, standing, standingText } from '../utils/benchmarkStanding'
import { keepTogether } from '../utils/typography'

/** The answer before any table: the place of this app at each distance, all three at once. A tap chooses one for the rest of the page. */
export function BenchmarkStanding({ report, field, group, onGroupChange }: {
  report: BenchmarkReport
  field: BenchmarkField
  group: string
  onGroupChange: (group: string) => void
}) {
  const chosen = report.groups.find(({ id }) => id === group)
  const current = standing(report.sources, field, group)
  return (
    <section aria-label="Umístění SmirkPočasí" className="rounded-2xl bg-card p-2">
      <Tabs value={group} onValueChange={onGroupChange}>
        <TabsPrimitive.List aria-label="Předstih" className="grid grid-cols-3 gap-1">
          {report.groups.map(({ id, label }) => {
            const place = standing(report.sources, field, id)
            return (
              <TabsPrimitive.Tab
                key={id}
                value={id}
                className={cn(
                  'flex min-w-0 flex-col items-start rounded-xl px-3 py-3 text-left outline-none transition-[background-color] duration-(--t-fast) ease-(--ease-out) hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring sm:px-4 sm:py-4',
                  'data-active:bg-foreground/9',
                )}
              >
                <span className="text-sm text-muted-foreground">{label}</span>
                {place ? (
                  <>
                    <span className="mt-1 text-[2.5rem] leading-none font-bold tracking-tight tabular-nums sm:text-6xl">
                      {place.rank}.
                      <span className="sr-only"> místo</span>
                      <span className="ml-1.5 text-sm font-medium tracking-normal text-muted-foreground sm:text-base">z&nbsp;{place.ranked.length}</span>
                    </span>
                    <span className="mt-2 text-sm font-medium tabular-nums">{scoreText(place.own, field, id)}</span>
                  </>
                ) : (
                  <span className="mt-1 text-sm text-pretty text-muted-foreground">zatím málo měření</span>
                )}
              </TabsPrimitive.Tab>
            )
          })}
        </TabsPrimitive.List>
      </Tabs>
      {current && chosen ? (
        <p className="px-3 pt-3.5 pb-3 text-base leading-snug text-pretty sm:px-4 sm:text-lg" aria-live="polite">{keepTogether(standingText(current, field, chosen))}</p>
      ) : null}
    </section>
  )
}
