const REPAIR_KEY = 'smirkpocasi:last-shell-repair'
const REPAIR_PAUSE_MS = 10 * 60 * 1000

/** The cached pages with the files they link, and which of those are not there. */
async function readPages(cache: Cache) {
  const keys = await cache.keys()
  const files = new Set(keys.map((key) => new URL(key.url).pathname))
  const pageKeys = keys.filter((key) => !/\.\w+$/.test(new URL(key.url).pathname))

  return Promise.all(
    pageKeys.map(async (key) => {
      const html = await (await cache.match(key))!.text()
      const links = [...new Set(html.match(/\/assets\/[\w.-]+/g) ?? [])]
      return { key, links, missing: links.filter((link) => !files.has(link)) }
    }),
  )
}

async function openPrecache() {
  const name = (await caches.keys()).find((candidate) => candidate.includes('-precache-'))
  return name ? caches.open(name) : null
}

/** A failing repair must not download everything again on each visit. */
function claimRepair(now = Date.now()) {
  try {
    if (Math.abs(now - Number(localStorage.getItem(REPAIR_KEY))) < REPAIR_PAUSE_MS) return false
    localStorage.setItem(REPAIR_KEY, String(now))
    return true
  } catch {
    return false
  }
}

/**
 * The app opens from the worker's cache, so that cache has to be complete. It is not after a reset
 * with a second tab open (the old worker survives without its files and never installs again), nor
 * when a deploy lands in the middle of an installation (the page is new, its files are old).
 * A page that links missing files is dropped, and a changed address makes the browser install anew.
 */
export async function repairShell(registration: ServiceWorkerRegistration) {
  if (registration.installing || !(registration.waiting || registration.active)) return
  const cache = await openPrecache()
  const pages = cache ? await readPages(cache) : []
  const broken = pages.filter((page) => page.missing.length > 0 || page.links.length === 0)
  const opens = pages.some((page) => new URL(page.key.url).pathname === '/')
  if ((opens && broken.length === 0) || !claimRepair()) return

  await Promise.all(broken.map((page) => cache!.delete(page.key)))
  await navigator.serviceWorker.register(`/sw.js?reset=${Date.now()}`)
}

/**
 * True when the worker already serves a newer page than the one on screen. That happens when it took
 * over while this page was loading, too early for the page to hear about it.
 */
export async function isPageOutdated(registration: ServiceWorkerRegistration, pathname: string, entry: string) {
  if (registration.installing || registration.waiting) return false
  const cache = await openPrecache()
  const page = cache && (await readPages(cache)).find(({ key }) => new URL(key.url).pathname === pathname)
  return Boolean(page && page.missing.length === 0 && !page.links.includes(entry))
}

function whenInstalled(worker: ServiceWorker | null, task: () => void) {
  worker?.addEventListener('statechange', () => {
    if (worker.state === 'installed') task()
  })
}

/** Checks the cache on every visit and after every installation. */
export async function watchShell() {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return
  const registration = await navigator.serviceWorker.ready

  const repair = () => void repairShell(registration).catch(() => {})
  whenInstalled(registration.installing, repair)
  registration.addEventListener('updatefound', () => whenInstalled(registration.installing, repair))

  const entry = document.querySelector<HTMLScriptElement>('script[src*="/assets/"]')
  const outdated =
    navigator.serviceWorker.controller &&
    entry &&
    (await isPageOutdated(registration, window.location.pathname, new URL(entry.src).pathname))
  if (outdated) {
    // Its own files are loaded; the reload can wait until nobody is looking.
    document.addEventListener('visibilitychange', () => document.hidden && window.location.reload(), { once: true })
    return
  }
  repair()
}
