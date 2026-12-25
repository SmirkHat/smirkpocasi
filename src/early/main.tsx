import { DAY_PANEL_PREFIX } from '../components/WeekList'
import { earlyPage } from './earlyPage'
import { EARLY_PAGE_ID } from './earlyPageId'
import { earlyState } from './earlyState'
import { renderToString } from './staticReact'

function draw() {
  const root = document.getElementById(EARLY_PAGE_ID)
  if (!root) return
  const { page, colors } = earlyPage(earlyState(), Date.now())
  for (const [name, value] of Object.entries(colors ?? {})) document.documentElement.style.setProperty(name, value)
  root.innerHTML = renderToString(page)
}

/** The buttons work as soon as the app has loaded. A tap that comes sooner is kept for it. */
document.getElementById(EARLY_PAGE_ID)?.addEventListener('click', (event) => {
  const button = (event.target as Element).closest('button')
  const day = button?.getAttribute('aria-controls')
  if (day?.startsWith(DAY_PANEL_PREFIX)) window.__earlyTap = `[aria-controls="${day}"]`
  else if (button?.hasAttribute('aria-haspopup')) window.__earlyTap = 'h1 button'
})
window.__drawEarly = draw
draw()
