import { ChevronRight } from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { isFromYesterday, yesterdaySentence, type YesterdayCheck } from '../utils/yesterdayCheck'

/** Under the week's promises, how the last one turned out. Leads to the whole comparison. */
export function YesterdayLine({ check, now }: { check: YesterdayCheck | null; now: number }) {
  if (!check || !isFromYesterday(check, now)) return null
  return (
    <Link
      to="/benchmark"
      className="group mt-1 flex items-center gap-2 border-t border-border/70 py-3 text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="min-w-0 flex-1 text-pretty">
        {yesterdaySentence(check)} <span className="whitespace-nowrap">Stanice {check.station}.</span>
        <span className="sr-only"> Jak přesné jsou předpovědi</span>
      </span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 group-hover:text-foreground" />
    </Link>
  )
}
