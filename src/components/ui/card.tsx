import { part } from './part'

/** A flat area of the page, over the whole width of a phone. */
export const Card = part('div', 'card', 'relative flex flex-col bg-card text-card-foreground sm:rounded-2xl')
export const CardHeader = part('div', 'card-header', 'grid items-start gap-1.5 px-4 pt-5 pb-4 has-data-[slot=card-action]:grid-cols-[1fr_auto] sm:px-6 sm:pt-6')
export const CardTitle = part('div', 'card-title', 'text-xl leading-none font-semibold')
export const CardDescription = part('div', 'card-description', 'text-sm text-muted-foreground')
export const CardAction = part('div', 'card-action', 'col-start-2 row-span-2 row-start-1 inline-flex self-start justify-self-end')
export const CardPanel = part('div', 'card-panel', 'flex-1 px-4 pb-5 sm:px-6 sm:pb-6')
