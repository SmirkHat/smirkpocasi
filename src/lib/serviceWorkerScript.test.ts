import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { serviceWorkerScript } from './serviceWorkerScript'

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

async function startPage({ controller = {} as object | null, waiting = true, online = true } = {}) {
  const postMessage = vi.fn()
  const unregister = vi.fn()
  const sw = Object.assign(new EventTarget(), {
    controller,
    register: vi.fn(async () => ({ waiting: waiting ? { postMessage } : null })),
    getRegistrations: async () => [{ unregister }],
  })
  const document = Object.assign(new EventTarget(), { hidden: false })
  const location = { pathname: '/', reload: vi.fn(), replace: vi.fn() }
  const session = new Map<string, string>()
  const listeners: Record<string, (event: object) => void> = {}
  const caches = { keys: async () => ['precache', 'assets'], delete: vi.fn() }

  new Function(
    'navigator', 'document', 'location', 'sessionStorage', 'caches', 'fetch', 'addEventListener',
    serviceWorkerScript(),
  )(
    { serviceWorker: sw },
    document,
    location,
    {
      getItem: (key: string) => session.get(key) ?? null,
      setItem: (key: string, value: string) => session.set(key, value),
      removeItem: (key: string) => session.delete(key),
    },
    caches,
    async () => {
      if (!online) throw new TypeError('Failed to fetch')
      return new Response('')
    },
    (type: string, listener: (event: object) => void) => {
      listeners[type] = listener
    },
  )
  listeners.load({})
  await settle()

  return {
    sw, postMessage, unregister, location, caches,
    hide() {
      document.hidden = true
      document.dispatchEvent(new Event('visibilitychange'))
    },
    takeOver: () => sw.dispatchEvent(new Event('controllerchange')),
    async fail(target: object) {
      listeners.error({ target })
      await settle()
    },
  }
}

describe('service worker updates', () => {
  it('asks a waiting version to take over only once the page is hidden', async () => {
    const page = await startPage()
    expect(page.sw.register).toHaveBeenCalledWith('/sw.js')
    expect(page.postMessage).not.toHaveBeenCalled()
    page.hide()
    expect(page.postMessage).toHaveBeenCalledWith({ type: 'UPDATE_WHEN_HIDDEN' })
  })

  it('reloads a page whose files the new version has just deleted', async () => {
    const page = await startPage()
    page.takeOver()
    expect(page.location.reload).toHaveBeenCalledTimes(1)
  })

  it('does not reload when the very first worker takes control', async () => {
    const page = await startPage({ controller: null, waiting: false })
    page.takeOver()
    expect(page.location.reload).not.toHaveBeenCalled()
  })

  it('does nothing in browsers without service workers', () => {
    expect(() => new Function('navigator', serviceWorkerScript())({})).not.toThrow()
  })
})

describe('a cached page that asks for a missing file', () => {
  const missing = { src: 'https://pocasi.example/assets/index-old.js' }

  it('drops everything cached and loads from the server, once', async () => {
    const page = await startPage()
    await page.fail(missing)
    await page.fail(missing)
    expect(page.unregister).toHaveBeenCalledTimes(1)
    expect(page.caches.delete.mock.calls).toEqual([['precache'], ['assets']])
    expect(page.location.replace).toHaveBeenCalledTimes(1)
    expect(page.location.replace.mock.calls[0][0]).toMatch(/^\/\?_recover=shell-\d+$/)
  })

  it('keeps the caches when the server cannot be reached', async () => {
    const page = await startPage({ online: false })
    await page.fail(missing)
    expect(page.caches.delete).not.toHaveBeenCalled()
    expect(page.location.replace).not.toHaveBeenCalled()
  })

  it('ignores photos and map tiles', async () => {
    const page = await startPage()
    await page.fail({ src: 'https://thumb.wikimedia.org/photo.jpg' })
    expect(page.caches.delete).not.toHaveBeenCalled()
  })
})

describe('public/sw-update.js', () => {
  async function askWorker(states: string[], type = 'UPDATE_WHEN_HIDDEN') {
    let onMessage: (event: object) => void = () => {}
    const skipWaiting = vi.fn()
    const self = {
      addEventListener: (_: string, listener: typeof onMessage) => {
        onMessage = listener
      },
      clients: { matchAll: async () => states.map((visibilityState) => ({ visibilityState })) },
      skipWaiting,
    }
    new Function('self', readFileSync('public/sw-update.js', 'utf8'))(self)
    onMessage({ data: { type }, waitUntil: () => {} })
    await settle()
    return skipWaiting
  }

  it('takes over when every page is hidden, and never under a visible one', async () => {
    expect(await askWorker(['hidden', 'hidden'])).toHaveBeenCalledTimes(1)
    expect(await askWorker(['hidden', 'visible'])).not.toHaveBeenCalled()
    expect(await askWorker(['hidden'], 'something else')).not.toHaveBeenCalled()
  })
})
