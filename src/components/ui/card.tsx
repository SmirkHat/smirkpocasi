import type { ComponentProps, ReactElement } from 'react'
import { cn } from '@/lib/utils'

/** `render` puts the part into another element, a heading for a title. */
type PartProps = ComponentProps<'div'> & { render?: ReactElement }

function part(slot: string, base: string) {
  return function CardPart({ className, render, ...props }: PartProps) {
    const Tag = (render?.type ?? 'div') as 'div'
    return <Tag data-slot={slot} className={cn(base, className)} {...props} />
  }
}

/** A flat area of the page, over the whole width of a phone. */
export const Card = part('card', 'relative flex flex-col bg-card text-card-foreground sm:rounded-2xl')
export const CardHeader = part('card-header', 'grid items-start gap-1.5 px-4 pt-5 pb-4 has-data-[slot=card-action]:grid-cols-[1fr_auto] sm:px-6 sm:pt-6')
export const CardTitle = part('card-title', 'text-xl leading-none font-semibold')
export const CardDescription = part('card-description', 'text-sm text-muted-foreground')
export const CardAction = part('card-action', 'col-start-2 row-span-2 row-start-1 inline-flex self-start justify-self-end')
export const CardPanel = part('card-panel', 'flex-1 px-4 pb-5 sm:px-6 sm:pb-6')
