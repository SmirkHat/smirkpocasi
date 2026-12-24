// Imported by the generated /sw.js. Activating a worker deletes the files of the previous build,
// so a new version takes over only while no page is being looked at.
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'UPDATE_WHEN_HIDDEN') return
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((pages) => {
      if (pages.every((page) => page.visibilityState === 'hidden')) return self.skipWaiting()
      return undefined
    }),
  )
})
