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

document.getElementById(EARLY_PAGE_ID)?.addEventListener('click', (event) => {
  if ((event.target as Element).closest('[aria-haspopup="dialog"]')) window.__earlyPick = true
})
window.__drawEarly = draw
draw()
