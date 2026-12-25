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

function sourceHost(url?: string | null) {
  try {
    return url ? new URL(url).hostname : null
  } catch {
    return null
  }
}

function SourceFavicon({ url, name, className }: { url?: string | null; name: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  const host = sourceHost(url)
  if (!host || failed) {
    return (
      <span
        className={cn('inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-muted text-[0.5rem] font-bold text-muted-foreground', className)}
        aria-hidden="true"
      >
        {(name || '?').slice(0, 1).toUpperCase()}
      </span>
    )
  }

  return (
    <img
      src={`https://icons.duckduckgo.com/ip3/${host}.ico`}
      alt=""
      width={16}
      height={16}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className={cn('size-4 shrink-0 rounded-full bg-background', className)}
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
    <ul className="-mr-2 min-h-0 divide-y divide-border overflow-y-auto overscroll-contain pr-2 [scrollbar-color:var(--input)_transparent] [scrollbar-width:thin]">
      {byValue(sources).map((entry) => (
        <li key={entry.id} className="flex items-center gap-2.5 py-1.5 text-sm">
          <SourceFavicon name={entry.name} url={entry.url} />
          <span className="min-w-0 flex-1 break-words">{entry.name}</span>
          {hasValue(entry) ? <span className="shrink-0 font-semibold tabular-nums">{formatValue(Number(entry.value))}</span> : null}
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
          '-mx-1.5 mt-0.5 flex min-h-8 items-center gap-1.5 rounded-md px-1.5 text-muted-foreground outline-none transition-[background-color,color,transform] duration-(--t-fast) ease-(--ease-out) hover:bg-foreground/7 hover:text-foreground active:scale-[0.97] active:bg-foreground/14 focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
        style={{ anchorName: anchor } as CSSProperties}
      >
        <span className="flex -space-x-1" aria-hidden="true">
          {iconEntries(sources).map((entry) => (
            <SourceFavicon key={entry.id} name={entry.name} url={entry.url} className="ring-2 ring-card" />
          ))}
        </span>
        {/* The page's own rule for buttons sets their font size, so the small one has to sit inside. */}
        <span className="text-xs">
          {sourceCount(sources.length)}
          <span className="sr-only">, {label}</span>
        </span>
      </button>
      <div
        id={id}
        popover="auto"
        role="dialog"
        aria-label={`${label}: ${sourceCount(sources.length)}`}
        className="source-popover"
        style={{ positionAnchor: anchor } as CSSProperties}
        onToggle={(event) => setOpen(event.newState === 'open')}
      >
        {open ? (
          <>
            <p className="flex items-baseline justify-between gap-3 pb-1.5">
              <span className="font-semibold">{label}</span>
              <span className="text-xs text-muted-foreground">{sourceCount(sources.length)}</span>
            </p>
            <SourceList sources={sources} formatValue={formatValue} />
          </>
        ) : null}
      </div>
    </>
  )
}
