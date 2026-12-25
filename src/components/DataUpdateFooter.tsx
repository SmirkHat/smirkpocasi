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
  const link = 'underline underline-offset-2'
  return (
    <p className="mx-auto max-w-2xl px-3 pt-1 text-xs leading-relaxed">
      <span lang="en">This service is based on data and products of the European Centre for Medium-Range Weather Forecasts (ECMWF).</span>{' '}
      Zdroj{' '}
      <a className={link} href="https://www.ecmwf.int/" rel="noreferrer" target="_blank">
        www.ecmwf.int
      </a>
      , licence{' '}
      <a className={link} href="https://creativecommons.org/licenses/by/4.0/" rel="noreferrer" target="_blank">
        CC BY 4.0
      </a>
      . Data upravujeme a skládáme s dalšími předpověďmi. ECMWF neodpovídá za jejich chyby, výpadky ani za škody z jejich použití.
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
    <footer className={cn('mt-4 pb-1 text-center text-sm text-muted-foreground', className)}>
      {age == null ? null : old ? (
        <p className="font-medium text-warning-foreground">
          Data jsou z {at}, {formatAge(age)}.{offline ? ' Nová se nepodařilo načíst.' : ''}
        </p>
      ) : (
        <p>Aktualizováno v {at}</p>
      )}
      {measured ? <p>{measured}</p> : null}
      {isEstimate ? <p>První odhad je z měření ČHMÚ a z předpovědi MOSMIX. Data: Deutscher Wetterdienst (CC BY 4.0).</p> : null}
      <Link to="/benchmark" className="inline-flex min-h-11 items-center px-3 text-foreground underline underline-offset-4">
        Jak přesné jsou předpovědi
      </Link>
      <EcmwfCredit />
    </footer>
  )
}
