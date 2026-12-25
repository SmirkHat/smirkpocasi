import * as React from 'react'
import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import { cn } from '@/lib/utils'

const BASE =
  'relative inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border font-medium whitespace-nowrap outline-none transition-[background-color,border-color,color,opacity,transform] duration-(--t-fast) ease-(--ease-out) active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-60 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4'
/** A finger gets 44 px also where the button is drawn smaller. */
const FINGER = 'pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11'

const VARIANTS = {
  default: 'border-primary bg-primary text-primary-foreground hover:bg-primary/90',
  ghost: 'border-transparent text-foreground hover:bg-foreground/10',
  outline: 'border-input bg-background text-foreground hover:bg-foreground/10',
}

const SIZES = {
  default: 'h-9 px-3 text-base sm:h-8 sm:text-sm',
  icon: 'size-9 sm:size-8',
  'icon-sm': 'size-8 sm:size-7',
  lg: 'h-10 px-3.5 text-base sm:h-9 sm:text-sm',
  sm: 'h-8 gap-1.5 px-2.5 text-base sm:h-7 sm:text-sm',
  xl: 'h-11 px-4 text-lg sm:h-10 sm:text-base',
}

type ButtonProps = React.ComponentProps<'button'> & {
  variant?: keyof typeof VARIANTS
  size?: keyof typeof SIZES
  /** Another element that looks like a button, a link most of all. */
  render?: React.ReactElement
  /** Something is on its way: the button waits and says so with dots. */
  loading?: boolean
}

export function Button({ className, variant = 'default', size = 'default', render, children, loading = false, disabled, ...props }: ButtonProps) {
  return useRender({
    defaultTagName: 'button',
    render,
    props: mergeProps<'button'>(
      {
        className: cn(BASE, FINGER, VARIANTS[variant], SIZES[size], className),
        'aria-disabled': loading || undefined,
        disabled: loading || disabled,
        type: render ? undefined : 'button',
        children: loading ? <>{children}<span role="status" aria-label="Načítání">…</span></> : children,
      },
      props,
    ),
  })
}
