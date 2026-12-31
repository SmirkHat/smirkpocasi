import { useEffect } from 'react'

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches('textarea, select, input:not([type="range"])'))
}

/** "/" or Ctrl/Cmd+K opens the place search from any page. */
export function useSearchShortcut(setOpen: (open: boolean) => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isCommand = (event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k'
      const isSlash = event.key === '/' && !event.metaKey && !event.ctrlKey && !isTyping(event.target)
      if (!isCommand && !isSlash) return
      event.preventDefault()
      if (document.querySelector('dialog[open]')) return
      // A popover lies in the browser's top layer and would cover the search.
      document.querySelector<HTMLElement>('.source-popover:popover-open')?.hidePopover()
      setOpen(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [setOpen])
}
