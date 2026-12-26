import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { IconXFilled } from '@/components/ui/icons'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { part } from './part'

export const Dialog = DialogPrimitive.Root
export const DialogClose = DialogPrimitive.Close

/** On a phone a sheet at the bottom, within reach of a thumb; `top` anchors a compact command popover near the header. */
export function DialogPopup({
  className,
  children,
  placement = 'center',
  hideClose = false,
  ...props
}: any) {
  const isTop = placement === 'top'
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop
        className={cn(
          'fixed inset-0 z-50 transition-opacity duration-(--t-base) ease-(--ease-out) data-ending-style:opacity-0 data-starting-style:opacity-0',
          isTop ? 'bg-black/50' : 'bg-black/70',
        )}
      />
      <DialogPrimitive.Viewport
        className={cn(
          'fixed inset-0 z-50',
          isTop
            ? 'flex items-start justify-center px-3 pt-3 sm:px-4 sm:pt-16'
            : 'grid grid-rows-[1fr_auto_3fr] justify-items-center p-4 max-sm:grid-rows-[1fr_auto] max-sm:p-0 max-sm:pt-12',
        )}
      >
        <DialogPrimitive.Popup
          data-slot="dialog-popup"
          className={cn(
            'relative flex max-h-full min-h-0 w-full min-w-0 flex-col bg-popover text-popover-foreground outline-none transition-[opacity,transform] duration-(--t-base) ease-(--ease-out) data-ending-style:opacity-0 data-starting-style:opacity-0',
            isTop
              ? 'max-h-[min(32rem,calc(100dvh-1.5rem))] max-w-md origin-top overflow-hidden rounded-xl border border-border data-ending-style:-translate-y-1.5 data-ending-style:scale-[0.98] data-starting-style:-translate-y-2 data-starting-style:scale-[0.98] sm:max-h-[min(34rem,calc(100dvh-5rem))]'
              : 'row-start-2 max-w-lg origin-bottom data-ending-style:translate-y-2 data-ending-style:scale-[0.98] data-starting-style:translate-y-3 data-starting-style:scale-[0.98] max-sm:max-w-none sm:rounded-2xl',
            className,
          )}
          {...props}
        >
          {children}
          {hideClose ? null : (
            <DialogPrimitive.Close aria-label="Zavřít" className="absolute end-2 top-2" render={<Button size="icon" variant="ghost" />}>
              <IconXFilled />
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Viewport>
    </DialogPrimitive.Portal>
  )
}

export function DialogTitle({ className, ...props }: any) {
  return <DialogPrimitive.Title className={cn('text-xl leading-none font-semibold', className)} {...props} />
}

export const DialogHeader = part('div', 'dialog-header', 'flex flex-col gap-2 p-4 sm:p-6 sm:pb-3')
/** Long lists scroll in here, while the title and the cross stay. */
export const DialogPanel = part('div', 'dialog-panel', 'min-h-0 overflow-y-auto overscroll-contain p-4 pt-1 sm:p-6 sm:pt-1')
