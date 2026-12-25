import type { ComponentProps, ComponentType, ElementType, ReactElement } from 'react'
import { cn } from '@/lib/utils'

/** `render` puts the part into another element, a heading for a title. */
type PartProps<Tag extends ElementType> = ComponentProps<Tag> & { render?: ReactElement }

/** An element with a name and its classes, which the place that uses it may add to. */
export function part<Tag extends 'div' | 'p' | 'thead' | 'tbody' | 'tr' | 'th' | 'td'>(tag: Tag, slot: string, base: string) {
  return function Part({ className, render, ...props }: PartProps<Tag>) {
    const Element = (render?.type ?? tag) as unknown as ComponentType<any>
    return <Element data-slot={slot} className={cn(base, className)} {...props} />
  }
}
