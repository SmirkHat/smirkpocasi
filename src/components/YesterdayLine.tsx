import { IconChevronRightFilled } from '@/components/ui/icons'
import { Link } from '@tanstack/react-router'
import { isFromYesterday, yesterdaySentence, type YesterdayCheck } from '../utils/yesterdayCheck'

/** Under the week's promises, how the last one turned out. Leads to the whole comparison. */
export function YesterdayLine({ check, now }: { check: YesterdayCheck | null; now: number }) {
  if (!check || !isFromYesterday(check, now)) return null
  return (
    <Link to="/benchmark" className="group press-row flex items-center gap-3 py-3 text-sm text-muted-foreground">
      <span className="min-w-0 flex-1 text-pretty">
        {yesterdaySentence(check)} <span className="whitespace-nowrap">Stanice {check.station}.</span>
        <span className="sr-only"> Jak přesné jsou předpovědi</span>
      </span>
      <IconChevronRightFilled aria-hidden="true" className="size-3.5 shrink-0 transition-colors duration-(--t-fast) group-hover:text-foreground sm:size-4" />
    </Link>
  )
}
