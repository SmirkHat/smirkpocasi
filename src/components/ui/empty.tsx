import { part } from './part'

export const Empty = part('div', 'empty', 'flex min-w-0 flex-1 flex-col items-center justify-center gap-6 px-6 py-12 text-center text-balance')
export const EmptyHeader = part('div', 'empty-header', 'flex max-w-sm flex-col items-center')
export const EmptyMedia = part('div', 'empty-media', 'mb-4 text-muted-foreground [&_svg]:size-8')
export const EmptyTitle = part('div', 'empty-title', 'text-xl font-semibold')
export const EmptyDescription = part('div', 'empty-description', 'mt-1 text-sm text-muted-foreground')
