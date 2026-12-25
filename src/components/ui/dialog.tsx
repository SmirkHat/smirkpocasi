import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { part } from './part'

export const Dialog = DialogPrimitive.Root

/** On a phone a sheet at the bottom, within reach of a thumb. */
export function DialogPopup({ className, children, ...props }: any) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/70" />
      <DialogPrimitive.Viewport className="fixed inset-0 z-50 grid grid-rows-[1fr_auto_3fr] justify-items-center p-4 max-sm:grid-rows-[1fr_auto] max-sm:p-0 max-sm:pt-12">
        <DialogPrimitive.Popup
          data-slot="dialog-popup"
          className={cn('relative row-start-2 flex max-h-full min-h-0 w-full max-w-lg min-w-0 flex-col bg-popover text-popover-foreground outline-none max-sm:max-w-none sm:rounded-2xl', className)}
          {...props}
        >
          {children}
          <DialogPrimitive.Close aria-label="Zavřít" className="absolute end-2 top-2" render={<Button size="icon" variant="ghost" />}>
            <XIcon />
          </DialogPrimitive.Close>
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
