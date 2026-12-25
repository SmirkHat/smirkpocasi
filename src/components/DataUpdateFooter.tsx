import { Link } from '@tanstack/react-router'
import { formatClock, formatDateTime } from '@/utils/formatters'
import { cn } from '@/lib/utils'

const OLD_AFTER_MS = 30 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

function agoText(ageMs: number) {
  const minutes = Math.round(ageMs / 60_000)
  if (minutes < 90) return `před ${minutes} minutami`
  const hours = Math.round(minutes / 60)
  return hours === 1 ? 'před hodinou' : `před ${hours} hodinami`
}

/** How current the page and the measurement behind its temperature are; the exact stamps are in the nerd zone. */
export function DataUpdateFooter({
  updatedAt,
  offline = false,
  now,
  measured = null,
  className,
}: {
  updatedAt?: string | null
  offline?: boolean
  now: number
  measured?: string | null
  className?: string
}) {
  const age = updatedAt ? now - Date.parse(updatedAt) : null
  const old = offline || (age != null && age > OLD_AFTER_MS)
  const at = age != null && age < DAY_MS ? formatClock(updatedAt) : formatDateTime(updatedAt)

  return (
    <footer className={cn('mt-4 pb-1 text-center text-sm text-muted-foreground', className)}>
      {age == null ? null : old ? (
        <p className="font-medium text-warning-foreground">
          Data jsou z {at}, {agoText(age)}.{offline ? ' Nová se nepodařilo načíst.' : ''}
        </p>
      ) : (
        <p>Aktualizováno v {at}</p>
      )}
      {measured ? <p>{measured}</p> : null}
      <Link to="/benchmark" className="inline-flex min-h-11 items-center px-3 text-foreground underline underline-offset-4">
        Jak přesné jsou předpovědi
      </Link>
    </footer>
  )
}
