import { DAY_PANEL_PREFIX } from '../components/WeekList'
import { earlyPage } from './earlyPage'
import { EARLY_PAGE_ID } from './earlyPageId'
import { earlyState } from './earlyState'
import { renderToString } from './staticReact'

const root = document.getElementById(EARLY_PAGE_ID)

/** Finds the same control again when the page is drawn anew, by this script or by React. */
function selectorOf(element: Element | null) {
  const control = element?.closest('button, input')
  if (!control) return undefined
  if (control.matches('[data-refresh]')) return '[data-refresh]'
  if (control.matches('h1 button')) return 'h1 button'
  if (control.matches('input')) return 'input[type="range"]'
  const panel = control.getAttribute('aria-controls')
  if (panel?.startsWith(DAY_PANEL_PREFIX)) return `[aria-controls="${panel}"]`
  const warning = control.getAttribute('data-warning')
  return warning ? `[data-warning="${CSS.escape(warning)}"]` : undefined
}

function draw() {
  if (!root?.isConnected) return
  const { page, colors } = earlyPage(earlyState(), Date.now())
  for (const [name, value] of Object.entries(colors ?? {})) document.documentElement.style.setProperty(name, value)
  const focused = root.contains(document.activeElement) ? selectorOf(document.activeElement) : undefined
  root.innerHTML = renderToString(page)
  if (focused) root.querySelector<HTMLElement>(focused)?.focus({ preventScroll: true })
}

/** The buttons work as soon as the app has loaded. Until then it is noted which one was wanted. */
root?.addEventListener('click', (event) => {
  const tap = selectorOf(event.target as Element)
  if (tap) window.__early = { ...window.__early, tap }
})
root?.addEventListener('focusin', (event) => {
  window.__early = { ...window.__early, focus: selectorOf(event.target as Element) }
})
window.__drawEarly = draw
draw()
