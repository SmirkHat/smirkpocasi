import { Link } from '@tanstack/react-router'
import { formatAge, formatClock, formatDateTime } from '@/utils/formatters'
import { cn } from '@/lib/utils'

const OLD_AFTER_MS = 30 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * ECMWF asks services built on its data to show this, prominently and in these words, with its site, the licence, the
 * disclaimer and a note that the data were changed (apps.ecmwf.int/datasets/licences/general).
 */
function EcmwfCredit() {
  const link = 'underline underline-offset-2 hover:text-foreground'
  return (
    <p className="text-xs leading-relaxed text-pretty">
      <span lang="en">This service is based on data and products of the European Centre for Medium-Range Weather Forecasts (ECMWF).</span>{' '}
      Zdroj{' '}
      <a className={link} href="https://www.ecmwf.int/" rel="noreferrer" target="_blank">
        www.ecmwf.int
      </a>
      , licence{' '}
      <a className={cn(link, 'whitespace-nowrap')} href="https://creativecommons.org/licenses/by/4.0/" rel="noreferrer" target="_blank">
        CC BY 4.0
      </a>
      . Data upravujeme. ECMWF neodpovídá za chyby, výpadky ani{'\u00a0'}škody.
    </p>
  )
}

function Signature() {
  return (
    <p className="flex items-center gap-2.5 text-sm">
      <img src="/logo.svg" alt="" width={36} height={22} className="h-5.5 w-auto shrink-0" loading="lazy" decoding="async" />
      <span>
        Dělá{' '}
        <a className="font-medium text-foreground underline underline-offset-4" href="https://smirkhat.org" rel="noreferrer" target="_blank">
          SmirkHat.org
        </a>
        . Za počasí nemůžeme.
      </span>
    </p>
  )
}

/** How current the page and the measurement behind its temperature are; the exact stamps are in the nerd zone. */
export function DataUpdateFooter({
  updatedAt,
  offline = false,
  now,
  measured = null,
  isEstimate = false,
  className,
}: {
  updatedAt?: string | null
  offline?: boolean
  now: number
  measured?: string | null
  /** The first answer of the server, which comes from two sources only. */
  isEstimate?: boolean
  className?: string
}) {
  const age = updatedAt ? now - Date.parse(updatedAt) : null
  const old = offline || (age != null && age > OLD_AFTER_MS)
  const at = age != null && age < DAY_MS ? formatClock(updatedAt) : formatDateTime(updatedAt)

  return (
    <footer className={cn('mt-6 grid gap-x-12 gap-y-5 px-4 pb-4 text-sm text-muted-foreground sm:mt-8 sm:px-5 sm:pb-6 lg:grid-cols-[5fr_7fr]', className)}>
      <div className="space-y-0.5 text-pretty">
        {age == null ? null : old ? (
          <p className="font-medium text-warning-foreground">
            Data jsou z {at}, {formatAge(age)}.{offline ? ' Nová se nepodařilo načíst.' : ''}
          </p>
        ) : (
          <p className="text-foreground tabular-nums">Aktualizováno v {at}</p>
        )}
        {measured ? <p>{measured}</p> : null}
        {isEstimate ? <p>První odhad: ČHMÚ a MOSMIX, Deutscher Wetterdienst (CC BY 4.0).</p> : null}
        <Link to="/benchmark" className="-mb-2 inline-flex min-h-11 items-center text-foreground underline underline-offset-4">
          Jak přesné jsou předpovědi
        </Link>
      </div>
      <EcmwfCredit />
      <div className="border-t border-border pt-4 lg:col-span-2">
        <Signature />
      </div>
    </footer>
  )
}
