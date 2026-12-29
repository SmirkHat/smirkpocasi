import {
  IconCarFilled,
  IconChevronDownFilled,
  IconMountainFilled,
  IconRipple,
  IconSeedlingFilled,
  IconSnowflake,
  IconSunFilled,
  IconTemperatureFilled,
} from '@/components/ui/icons'
import type { ComponentType } from 'react'
import { cn } from '@/lib/utils'
import type { QuietDetails, QuietLine } from '../utils/quietLines'

const ICONS: Record<QuietLine['kind'], ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>> = {
  river: IconRipple,
  avalanche: IconMountainFilled,
  plants: IconSeedlingFilled,
  windscreen: IconCarFilled,
  inversion: IconSunFilled,
  snow: IconSnowflake,
  season: IconTemperatureFilled,
}
const LINE_CLASS = 'flex gap-2.5 leading-snug text-pretty'

function Details({ rows = [], text, quote, credit }: QuietDetails) {
  return (
    <div className="mt-1 mb-1.5 flex flex-col gap-2 rounded-lg bg-foreground/8 p-3 text-sm text-pretty group-open:motion-panel sm:ml-7.5">
      {rows.length ? (
        <ul className="flex flex-col gap-1.5">
          {rows.map(({ name, note, value }) => (
            <li key={name} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0">
                {name}
                {note ? <span className="block text-xs text-muted-foreground">{note}</span> : null}
              </span>
              <span className="shrink-0 font-semibold tabular-nums">{value}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {text ? <p className="text-muted-foreground">{text}</p> : null}
      {quote ? <blockquote className="whitespace-pre-line text-muted-foreground">{quote}</blockquote> : null}
      <a href={credit.url} target="_blank" rel="noreferrer" className="self-start text-xs text-muted-foreground underline underline-offset-2">
        {credit.text}
      </a>
    </div>
  )
}

function Line({ kind, text, details }: QuietLine) {
  const Icon = ICONS[kind]
  const icon = <Icon className="mt-px size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
  if (!details) return <li className={LINE_CLASS}>{icon}{text}</li>
  return (
    <li>
      <details className="group">
        <summary className={cn(LINE_CLASS, 'press-row min-h-11 list-none py-2.75 hover:no-underline [&::-webkit-details-marker]:hidden')}>
          {icon}
          <span className="min-w-0">{text}</span>
          <IconChevronDownFilled className="mt-0.75 size-4 shrink-0 text-muted-foreground transition-transform duration-(--t-base) ease-(--ease-out) group-open:rotate-180" aria-hidden="true" />
        </summary>
        <Details {...details} />
      </details>
    </li>
  )
}

/** Smaller than the rain sentence above them and without a warning colour, which belongs to ČHMÚ's warnings. */
export function QuietLines({ lines }: { lines: QuietLine[] }) {
  if (!lines.length) return null
  return (
    <ul className="flex flex-col gap-1">
      {lines.map((line) => <Line key={line.kind} {...line} />)}
    </ul>
  )
}
