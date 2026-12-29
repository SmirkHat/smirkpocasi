import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { part } from './part'

const TINTS = { error: 'bg-destructive/12 [&>svg]:text-destructive-foreground', success: 'bg-success/12 [&>svg]:text-success-foreground', warning: 'bg-warning/12 [&>svg]:text-warning-foreground' }

/** The colour is only a tint: what happened is said in words. */
export function Alert({ variant, className, ...props }: ComponentProps<'div'> & { variant: keyof typeof TINTS }) {
  return (
    <div
      role="alert"
      className={cn('grid w-full items-start gap-x-2.5 gap-y-0.5 rounded-2xl px-4 py-3 text-sm has-[>svg]:grid-cols-[1rem_1fr] [&>svg]:h-lh [&>svg]:w-4', TINTS[variant], className)}
      {...props}
    />
  )
}

export const AlertTitle = part('div', 'alert-title', 'font-semibold [svg~&]:col-start-2')
export const AlertDescription = part('div', 'alert-description', 'text-muted-foreground [svg~&]:col-start-2')
