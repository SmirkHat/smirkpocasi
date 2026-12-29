import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { part } from './part'

/** A field with something beside its text: a lens, a button that empties it. */
export const InputGroup = part('div', 'input-group', 'flex w-full min-w-0 items-center gap-2 rounded-lg bg-foreground/7 px-3 transition-colors duration-(--t-fast) ease-(--ease-out) hover:bg-foreground/9 focus-within:outline-2 focus-within:-outline-offset-1 focus-within:outline-ring')
export const InputGroupAddon = part('div', 'input-group-addon', 'flex shrink-0 items-center text-muted-foreground [&_svg]:size-4.5')

export function InputGroupInput({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn('h-full min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground', className)} {...props} />
}
