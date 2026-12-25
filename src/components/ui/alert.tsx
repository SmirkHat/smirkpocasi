import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { part } from './part'

const STRIPES = { error: 'border-destructive', success: 'border-success', warning: 'border-warning' }

/** The colour is only a stripe at the side: what happened is said in words. */
export function Alert({ variant, className, ...props }: ComponentProps<'div'> & { variant: keyof typeof STRIPES }) {
  return (
    <div
      role="alert"
      className={cn('grid w-full items-start gap-x-2.5 gap-y-0.5 border-l-8 bg-card px-3.5 py-3 text-sm has-[>svg]:grid-cols-[1rem_1fr] [&>svg]:h-lh [&>svg]:w-4', STRIPES[variant], className)}
      {...props}
    />
  )
}

export const AlertTitle = part('div', 'alert-title', 'font-semibold [svg~&]:col-start-2')
export const AlertDescription = part('div', 'alert-description', 'text-muted-foreground [svg~&]:col-start-2')
