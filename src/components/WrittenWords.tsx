import { IconChevronDownFilled } from '@/components/ui/icons'
import { formatDateTime } from '../utils/formatters'
import { DEFAULT_TIME_ZONE } from '../utils/hourlyForecast'
import { isAboutNight, type WrittenForecast } from '../utils/writtenForecast'
import { SourceFavicon } from './FieldSources'

/** One bulletin can cover both the day and the following night. */
export function WrittenWords({ words }: { words: WrittenForecast[] }) {
  if (!words.length) return null
  const bulletins = new Map<string, WrittenForecast[]>()
  for (const entry of words) {
    const key = `${entry.place}-${entry.issuedAt}`
    bulletins.set(key, [...(bulletins.get(key) ?? []), entry])
  }

  return (
    <div className="@container -mb-2 divide-y divide-border border-t border-border">
      {[...bulletins].map(([key, entries]) => {
        const { place, issuedAt } = entries[0]
        return (
          <details key={key} className="group">
            <summary className="press-row flex min-h-12 list-none items-center gap-2.5 py-2 text-sm hover:no-underline [&::-webkit-details-marker]:hidden">
              <SourceFavicon sourceId="chmi" name="ČHMÚ" url="https://www.chmi.cz/" className="size-5" decorative />
              <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium">ČHMÚ {place}</span>
                <time dateTime={issuedAt} className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                  <span className="sr-only @min-[25rem]:not-sr-only">Vydáno </span>{formatDateTime(issuedAt, DEFAULT_TIME_ZONE)}
                </time>
              </span>
              <IconChevronDownFilled className="size-4 shrink-0 text-muted-foreground transition-transform duration-(--t-base) ease-(--ease-out) group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="space-y-4 pt-1 pb-3 text-sm text-pretty group-open:motion-panel">
              {entries.map((entry) => (
                <blockquote key={entry.from}>
                  <p className="font-semibold">{isAboutNight(entry) ? 'V noci' : 'Přes den'} · {entry.headline}</p>
                  <p className="mt-1.5 leading-relaxed whitespace-pre-line text-foreground/80">{entry.text}</p>
                </blockquote>
              ))}
            </div>
          </details>
        )
      })}
    </div>
  )
}
