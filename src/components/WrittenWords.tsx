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
    return (
      <figure key={entry.from} className="text-sm">
        {index && source === sourceOf(words[index - 1]) ? null : <figcaption className="mb-1 text-xs text-muted-foreground">{source}</figcaption>}
        <blockquote className="border-l-2 border-border pl-3">
          <p className="font-medium text-pretty">{isAboutNight(entry) ? 'V noci: ' : ''}{entry.headline}</p>
          <p className="mt-0.5 text-pretty text-muted-foreground">{entry.text}</p>
        </blockquote>
      </figure>
    )
  })
}
