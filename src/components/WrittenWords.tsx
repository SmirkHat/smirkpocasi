import { IconChevronDownFilled } from '@/components/ui/icons'
import { formatDateTime } from '../utils/formatters'
import { DEFAULT_TIME_ZONE } from '../utils/hourlyForecast'
import { isAboutNight, type WrittenForecast } from '../utils/writtenForecast'

function sourceOf({ place, issuedAt }: WrittenForecast) {
  return `Slovy ČHMÚ ${place}, vydáno ${formatDateTime(issuedAt, DEFAULT_TIME_ZONE)}`
}

/** Quoted, not blended with our numbers: where the two differ, the visitor sees both. */
export function WrittenWords({ words }: { words: WrittenForecast[] }) {
  return words.map((entry, index) => {
    const source = sourceOf(entry)
    const next = words[index + 1]
    return (
      <figure key={entry.from} className="border-l border-foreground/25 pl-3 text-sm">
        <details className="group">
          <summary className="press-row flex min-h-11 list-none items-center gap-2 font-medium hover:no-underline [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 text-pretty">{isAboutNight(entry) ? 'V noci: ' : ''}{entry.headline}</span>
            <IconChevronDownFilled className="size-4 shrink-0 text-muted-foreground transition-transform duration-(--t-base) ease-(--ease-out) group-open:rotate-180" aria-hidden="true" />
          </summary>
          <blockquote className="pb-1 text-pretty text-muted-foreground group-open:motion-panel">{entry.text}</blockquote>
        </details>
        {next && source === sourceOf(next) ? null : <figcaption className="text-xs text-balance text-muted-foreground">{source}</figcaption>}
      </figure>
    )
  })
}
