import { useId, useState, type CSSProperties } from 'react'
import { IconXFilled } from '@/components/ui/icons'
import { cn } from '@/lib/utils'
import { sourceMarks, sourcePublisher } from './sourceMarks'

export type FieldSourceEntry = {
  id: string
  name: string
  url?: string | null
  value?: number | null
  weight?: number
}

const SHOWN_ICONS = 3

/** DuckDuckGo has no icon for these hosts and answers with a picture of an arrow, which no error handler catches. */
const ICON_HOSTS: Record<string, string> = {
  'chmi.cz': 'www.chmi.cz',
  'opendata.chmi.cz': 'www.chmi.cz',
  'opendata.smhi.se': 'www.smhi.se',
  'pirateweather.net': 'docs.pirateweather.net',
}

function sourceHost(url?: string | null) {
  try {
    const host = url ? new URL(url).hostname : null
    return host && (ICON_HOSTS[host] ?? host)
  } catch {
    return null
  }
}

export function SourceFavicon({ sourceId, url, name, className, decorative = false }: {
  sourceId?: string
  url?: string | null
  name?: string
  className: string
  decorative?: boolean
}) {
  const publisher = sourcePublisher(sourceId)
  const mark = publisher && sourceMarks[publisher]
  const host = mark ? null : sourceHost(url)
  const src = mark?.icon ?? (host ? `https://icons.duckduckgo.com/ip3/${host}.ico` : null)
  const initial = (mark?.name || name || host?.replace(/^www\./, ''))?.charAt(0).toLocaleUpperCase('cs')
  const icon = (
    <span
      aria-hidden="true"
      data-publisher={publisher}
      data-initial={initial}
      className={cn(
        'relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-slate-200 text-[10px] leading-none font-semibold text-slate-700 before:content-[attr(data-initial)]',
        className,
      )}
    >
      {src ? (
        <img
          key={src}
          src={src}
          alt=""
          width={20}
          height={20}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className={cn('absolute inset-0 size-full object-contain', mark?.fit ?? 'bg-white opacity-0 transition-opacity duration-(--t-base)')}
          onLoad={mark ? undefined : (event) => { event.currentTarget.style.opacity = '1' }}
          onError={(event) => { event.currentTarget.hidden = true }}
        />
      ) : null}
    </span>
  )
  if (!mark || decorative) return icon
  return (
    <a
      href={mark.url}
      aria-label={`Web ${mark.name}`}
      title={mark.name}
      rel="noreferrer"
      target="_blank"
      onClick={(event) => event.stopPropagation()}
      className="relative inline-flex shrink-0 rounded-full outline-none after:absolute after:-inset-1 focus-visible:ring-2 focus-visible:ring-ring"
    >
      {icon}
    </a>
  )
}

export function sourceCount(count: number) {
  return `${count} ${count === 1 ? 'zdroj' : count < 5 ? 'zdroje' : 'zdrojů'}`
}

/** A publisher gets one spot in the stack even if several of its models contributed. */
export function iconEntries(sources: FieldSourceEntry[]) {
  const unique = new Map<string, FieldSourceEntry>()
  for (const entry of sources) {
    const publisher = sourcePublisher(entry.id)
    // These icons identify links to the publisher. A popover button cannot contain a link.
    if (publisher === 'ecmwf' || publisher === 'noaa' || publisher === 'geosphere') continue
    unique.set(publisher ?? sourceHost(entry.url) ?? entry.id, entry)
    if (unique.size === SHOWN_ICONS) break
  }
  return [...unique.values()]
}

const hasValue = (entry: FieldSourceEntry) => entry.value != null && Number.isFinite(Number(entry.value))

/** From the highest value down: the odd ones out are then at the ends. */
export function byValue(sources: FieldSourceEntry[]) {
  return [...sources].sort((a, b) => Number(hasValue(b)) - Number(hasValue(a)) || Number(b.value) - Number(a.value) || a.name.localeCompare(b.name, 'cs'))
}

function SourceList({ sources, formatValue }: { sources: FieldSourceEntry[]; formatValue: (value: number) => string }) {
  return (
    <ul tabIndex={0} aria-label="Hodnoty ze zdrojů" className="min-h-0 divide-y divide-border overflow-y-auto overscroll-contain px-4 py-1 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [scrollbar-color:var(--input)_transparent] [scrollbar-width:thin]">
      {byValue(sources).map((entry) => (
        <li key={entry.id} className="flex items-center gap-2.5 py-2 text-sm leading-5">
          <SourceFavicon sourceId={entry.id} url={entry.url} name={entry.name} className="size-5" />
          <span className="min-w-0 flex-1 break-words">{entry.name}</span>
          {hasValue(entry) ? <span className="shrink-0 font-medium tabular-nums">{formatValue(Number(entry.value))}</span> : null}
        </li>
      ))}
    </ul>
  )
}

/**
 * How many sources stand behind a value; one tap lists them with what each of them says. The list is the browser's own
 * popover: it closes on Escape or a tap elsewhere, moves nothing on the page and needs no library.
 */
export function FieldSources({
  label,
  sources,
  formatValue = String,
  compact = false,
  className,
}: {
  label: string
  sources?: FieldSourceEntry[] | null
  formatValue?: (value: number) => string
  /** Only the icons, next to the name of the value. The count is in the list. */
  compact?: boolean
  className?: string
}) {
  const id = useId()
  const [visited, setVisited] = useState(false)
  if (!sources?.length) return null

  const icons = iconEntries(sources).slice(0, compact ? SHOWN_ICONS - 1 : SHOWN_ICONS)
  // Some publishers allow their icon only as a link, and a button without icons needs its words.
  const hidesCount = compact && icons.length > 0
  const anchor = `--${id.replace(/[^a-z0-9]/gi, '')}`
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-controls={id}
        aria-haspopup="dialog"
        className={cn(
          'group relative -mx-1.5 flex min-h-8 items-center gap-1 rounded-full px-1.5 min-[23rem]:gap-1.5 text-muted-foreground outline-none transition-[background-color,color,transform] duration-(--t-fast) ease-(--ease-out) hover:bg-foreground/7 hover:text-foreground active:scale-[0.97] active:bg-foreground/14 focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1.5 [&:has(+:popover-open)]:bg-foreground/10 [&:has(+:popover-open)]:text-foreground',
          className,
        )}
        style={{ anchorName: anchor } as CSSProperties}
      >
        <span className="flex -space-x-1.5 empty:hidden" aria-hidden="true">
          {icons.map((entry) => (
            <SourceFavicon
              key={entry.id}
              decorative
              sourceId={entry.id}
              url={entry.url}
              name={entry.name}
              className={cn(compact ? 'size-4.5' : 'size-4.5 min-[23rem]:size-5', 'border-2 border-card transition-transform duration-(--t-base) ease-(--ease-out) motion-safe:group-hover:not-only:first:-translate-x-0.5 motion-safe:group-hover:not-only:last:translate-x-0.5')}
            />
          ))}
        </span>
        <span className={hidesCount ? 'sr-only' : 'text-xs whitespace-nowrap tabular-nums'}>
          {sourceCount(sources.length)}
          <span className="sr-only">, {label}</span>
        </span>
      </button>
      <div
        id={id}
        popover="auto"
        role="dialog"
        aria-label={`${label}: ${sourceCount(sources.length)}`}
        className="source-popover on-page"
        style={{ positionAnchor: anchor } as CSSProperties}
        onBeforeToggle={(event) => {
          if (event.newState === 'open') setVisited(true)
        }}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-border pr-1 pl-4">
          <span className="min-w-0 flex-1 text-base font-semibold">{label}</span>
          <span className="text-xs text-muted-foreground tabular-nums">{sourceCount(sources.length)}</span>
          <button type="button" aria-label="Zavřít zdroje" popoverTarget={id} popoverTargetAction="hide" className="grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <IconXFilled className="size-4" aria-hidden="true" />
          </button>
        </div>
        {visited ? <SourceList sources={sources} formatValue={formatValue} /> : null}
      </div>
    </>
  )
}
