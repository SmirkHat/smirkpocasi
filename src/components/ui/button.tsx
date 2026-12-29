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
  ghost: 'border-transparent text-foreground hover:bg-foreground/8',
  outline: 'border-input bg-transparent text-foreground hover:bg-foreground/7',
  /** The usual quiet button: a tint instead of a frame. */
  secondary: 'border-transparent bg-foreground/8 text-foreground hover:bg-foreground/13',
}

const SIZES = {
  default: 'h-10 px-3.5 text-base sm:h-9 sm:text-sm',
  icon: 'size-10 sm:size-9',
  'icon-sm': 'size-8 rounded-md',
  lg: 'h-11 px-4 text-base sm:h-10',
  sm: 'h-8 gap-1.5 rounded-md px-2.5 text-sm',
  xl: 'h-12 px-5 text-base sm:h-11',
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
