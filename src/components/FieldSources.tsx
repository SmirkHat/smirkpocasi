import { useId, useState, type CSSProperties } from 'react'
import { cn } from '@/lib/utils'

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

/**
 * Keeps its size from the first moment, so a row never moves when the icon comes. One that failed leaves a plain disc:
 * the name of the source is always next to it or behind the button.
 */
export function SourceFavicon({ url, className }: { url?: string | null; className: string }) {
  const [failed, setFailed] = useState(false)
  const host = sourceHost(url)
  const base = 'block shrink-0 rounded-full bg-foreground/10'
  if (!host || failed) return <span className={cn(base, className)} aria-hidden="true" />

  return (
    <img
      src={`https://icons.duckduckgo.com/ip3/${host}.ico`}
      alt=""
      width={16}
      height={16}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className={cn(base, className)}
      onError={() => setFailed(true)}
    />
  )
}

export function sourceCount(count: number) {
  return `${count} ${count === 1 ? 'zdroj' : count < 5 ? 'zdroje' : 'zdrojů'}`
}

/** One entry of each website, so that fifteen models from Open-Meteo do not show the same icon three times. */
export function iconEntries(sources: FieldSourceEntry[]) {
  const byHost = new Map(sources.map((entry) => [sourceHost(entry.url) ?? entry.id, entry]))
  return [...byHost.values()].slice(0, SHOWN_ICONS)
}

const hasValue = (entry: FieldSourceEntry) => entry.value != null && Number.isFinite(Number(entry.value))

/** From the highest value down: the odd ones out are then at the ends. */
export function byValue(sources: FieldSourceEntry[]) {
  return [...sources].sort((a, b) => Number(hasValue(b)) - Number(hasValue(a)) || Number(b.value) - Number(a.value) || a.name.localeCompare(b.name, 'cs'))
}

function SourceList({ sources, formatValue }: { sources: FieldSourceEntry[]; formatValue: (value: number) => string }) {
  return (
    <ul className="min-h-0 divide-y divide-border overflow-y-auto overscroll-contain px-4 py-1 [scrollbar-color:var(--input)_transparent] [scrollbar-width:thin]">
      {byValue(sources).map((entry) => (
        <li key={entry.id} className="flex items-center gap-2.5 py-2 text-sm leading-5">
          <SourceFavicon url={entry.url} className="size-4" />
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
  className,
}: {
  label: string
  sources?: FieldSourceEntry[] | null
  formatValue?: (value: number) => string
  className?: string
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  if (!sources?.length) return null

  const anchor = `--${id.replace(/[^a-z0-9]/gi, '')}`
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-haspopup="dialog"
        className={cn(
          'group relative -mx-1.5 flex min-h-8 items-center gap-1.5 rounded-md px-1.5 outline-none transition-[background-color,color,transform] duration-(--t-fast) ease-(--ease-out) hover:bg-foreground/7 hover:text-foreground active:scale-[0.97] active:bg-foreground/14 focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1.5',
          open ? 'bg-foreground/10 text-foreground' : 'text-muted-foreground',
          className,
        )}
        style={{ anchorName: anchor } as CSSProperties}
      >
        {/* Side by side: a ring that parts overlapping icons would need the colour of whatever lies under them. */}
        <span
          className={cn(
            'flex gap-0.5 transition-[filter,opacity] duration-(--t-base) ease-(--ease-out) group-hover:opacity-100 group-hover:grayscale-0 group-focus-visible:opacity-100 group-focus-visible:grayscale-0 group-active:opacity-100 group-active:grayscale-0',
            open ? 'opacity-100 grayscale-0' : 'opacity-60 grayscale',
          )}
          aria-hidden="true"
        >
          {iconEntries(sources).map((entry) => (
            <SourceFavicon key={entry.id} url={entry.url} className="size-3.5" />
          ))}
        </span>
        <span className="text-xs whitespace-nowrap">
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
        onToggle={(event) => setOpen(event.newState === 'open')}
      >
        {open ? (
          <>
            <p className="flex shrink-0 items-baseline justify-between gap-3 border-b border-border px-4 pt-3 pb-2.5 text-base">
              <span className="font-semibold">{label}</span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{sourceCount(sources.length)}</span>
            </p>
            <SourceList sources={sources} formatValue={formatValue} />
          </>
        ) : null}
      </div>
    </>
  )
}
