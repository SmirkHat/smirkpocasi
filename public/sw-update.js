// Imported by the generated /sw.js. Activating a worker deletes the files of the previous build,
// so a new version takes over only while no page is being looked at.
const SETTLE_MS = 2000

async function isEveryPageHidden() {
  const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  return pages.every((page) => page.visibilityState === 'hidden')
}

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'UPDATE_WHEN_HIDDEN') return
  event.waitUntil(
    (async () => {
      if (!(await isEveryPageHidden())) return
      // A page that is being reloaded or opened is not listed yet, and it starts from the old build.
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
      if (await isEveryPageHidden()) await self.skipWaiting()
    })(),
  )
})
