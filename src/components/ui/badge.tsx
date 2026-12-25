import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const VARIANTS = {
  error: 'bg-destructive/16 text-destructive-foreground',
  secondary: 'bg-foreground/10 text-foreground',
  success: 'bg-success/16 text-success-foreground',
  warning: 'bg-warning/16 text-warning-foreground',
}

export function Badge({ variant, className, ...props }: ComponentProps<'span'> & { variant: keyof typeof VARIANTS }) {
  return <span className={cn('inline-flex h-5 shrink-0 items-center rounded-sm px-1.5 text-xs font-medium whitespace-nowrap', VARIANTS[variant], className)} {...props} />
}
