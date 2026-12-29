import { part } from './part'

/** A flat area of the page; lightness alone lifts it from the ground. */
export const Card = part('div', 'card', 'relative flex flex-col rounded-2xl bg-card text-card-foreground')
export const CardHeader = part('div', 'card-header', 'grid items-start gap-1.5 px-4 pt-4 pb-3 has-data-[slot=card-action]:grid-cols-[1fr_auto] sm:px-5 sm:pt-5')
export const CardTitle = part('div', 'card-title', 'text-lg leading-tight font-semibold tracking-tight')
export const CardDescription = part('div', 'card-description', 'text-sm text-muted-foreground')
export const CardAction = part('div', 'card-action', 'col-start-2 row-span-2 row-start-1 inline-flex self-start justify-self-end')
export const CardPanel = part('div', 'card-panel', 'flex-1 px-4 pb-4 sm:px-5 sm:pb-5')
