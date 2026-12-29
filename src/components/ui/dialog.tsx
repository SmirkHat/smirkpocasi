import type { ComponentProps } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'

export const Dialog = DialogPrimitive.Root
export const DialogClose = DialogPrimitive.Close
export const DialogTitle = DialogPrimitive.Title

/** Hangs near the top on every screen, where a command menu is expected and a keyboard on a phone does not cover it. */
export function DialogPopup(props: Omit<ComponentProps<typeof DialogPrimitive.Popup>, 'className'>) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/50 transition-opacity duration-(--t-base) ease-(--ease-out) data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <DialogPrimitive.Viewport className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-[max(env(safe-area-inset-top),--spacing(3))] sm:px-4 sm:pt-16">
        <DialogPrimitive.Popup
          data-slot="dialog-popup"
          className="relative flex max-h-[min(32rem,calc(100dvh-1.5rem))] w-full max-w-150 min-w-0 origin-top flex-col overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground outline-none transition-[opacity,transform] duration-(--t-slow) ease-(--ease-sheet) data-ending-style:-translate-y-1.5 data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-ending-style:duration-(--t-base) data-starting-style:-translate-y-3 data-starting-style:scale-[0.97] data-starting-style:opacity-0 sm:max-h-[min(34rem,calc(100dvh-5rem))]"
          {...props}
        />
      </DialogPrimitive.Viewport>
    </DialogPrimitive.Portal>
  )
}
