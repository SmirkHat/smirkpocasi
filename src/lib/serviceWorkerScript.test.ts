import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { serviceWorkerScript } from './serviceWorkerScript'

const HOUR = 60 * 60 * 1000
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

async function startPage({
  controller = {} as object | null,
  waiting = true,
  online = true,
  supported = true,
  activeUrl = '',
  session = new Map<string, string>(),
} = {}) {
  const postMessage = vi.fn()
  const update = vi.fn(async () => {})
  const sw = Object.assign(new EventTarget(), {
    controller,
    getRegistration: async () => (activeUrl ? { active: { scriptURL: activeUrl } } : undefined),
    register: vi.fn(async () => ({ waiting: waiting ? { postMessage } : null, update })),
  })
  const document = Object.assign(new EventTarget(), { hidden: false, readyState: 'interactive' })
  const location = { pathname: '/', reload: vi.fn(), replace: vi.fn() }
  const listeners: Record<string, (event: object) => void> = {}

  new Function('navigator', 'document', 'location', 'sessionStorage', 'fetch', 'addEventListener', serviceWorkerScript())(
    supported ? { serviceWorker: sw } : {},
    document,
    location,
    {
      getItem: (key: string) => session.get(key) ?? null,
      setItem: (key: string, value: unknown) => session.set(key, String(value)),
    },
    async () => {
      if (!online) throw new TypeError('Failed to fetch')
      return new Response('')
    },
    (type: string, listener: (event: object) => void) => {
      listeners[type] = listener
    },
  )
  listeners.load?.({})
  await settle()

  return {
    sw, postMessage, update, location, session,
    show(hidden: boolean) {
      document.hidden = hidden
      document.dispatchEvent(new Event('visibilitychange'))
    },
    takeOver: () => sw.dispatchEvent(new Event('controllerchange')),
    async fail(target: object, readyState = 'interactive') {
      document.readyState = readyState
      listeners.error({ target })
      await settle()
    },
  }
}

afterEach(() => vi.useRealTimers())

describe('service worker updates', () => {
  it('asks a waiting version to take over only once the page is hidden', async () => {
    const page = await startPage()
    expect(page.sw.register).toHaveBeenCalledWith('/sw.js')
    expect(page.postMessage).not.toHaveBeenCalled()
    page.show(true)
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

  it('keeps the address of a repaired worker, so it is not installed once more', async () => {
    const page = await startPage({ activeUrl: 'https://pocasi.test/sw.js?reset=1' })
    expect(page.sw.register).toHaveBeenCalledWith('https://pocasi.test/sw.js?reset=1')
  })

  it('looks for a new version when the app is resumed, at most once an hour', async () => {
    const page = await startPage()
    page.show(false)
    expect(page.update).not.toHaveBeenCalled()

    vi.useFakeTimers({ now: Date.now() + HOUR + 1000 })
    page.show(false)
    page.show(false)
    expect(page.update).toHaveBeenCalledTimes(1)
  })
})

describe('a page that asks for a missing file', () => {
  const missing = { src: 'https://pocasi.test/assets/index-old.js' }

  it('loads itself from the server, without touching the caches', async () => {
    const page = await startPage()
    await Promise.all([page.fail(missing), page.fail(missing)])
    expect(page.location.replace).toHaveBeenCalledTimes(1)
    expect(page.location.replace.mock.calls[0][0]).toMatch(/^\/\?_recover=shell-\d+$/)
  })

  it('does so without a service worker too', async () => {
    const page = await startPage({ supported: false })
    await page.fail(missing)
    expect(page.location.replace).toHaveBeenCalledTimes(1)
  })

  it('does not reload again when the file is still missing afterwards', async () => {
    const first = await startPage()
    await first.fail(missing)
    const second = await startPage({ session: first.session })
    await second.fail(missing)
    expect(second.location.replace).not.toHaveBeenCalled()
  })

  it('stays as it is when the server cannot be reached', async () => {
    const page = await startPage({ online: false })
    await page.fail(missing)
    expect(page.location.replace).not.toHaveBeenCalled()
  })

  it('leaves parts that load after the start to their own boundary', async () => {
    const page = await startPage()
    await page.fail({ href: 'https://pocasi.test/assets/RadarMap-x.js' }, 'complete')
    expect(page.location.replace).not.toHaveBeenCalled()
  })

  it('ignores photos and map tiles', async () => {
    const page = await startPage()
    await page.fail({ src: 'https://thumb.wikimedia.org/photo.jpg' })
    expect(page.location.replace).not.toHaveBeenCalled()
  })
})

describe('public/sw-update.js', () => {
  /** `states` lists the pages at the moment of the message and again after the pause. */
  async function askWorker(states: string[][], type = 'UPDATE_WHEN_HIDDEN') {
    vi.useFakeTimers()
    let onMessage: (event: object) => void = () => {}
    let work: Promise<unknown> = Promise.resolve()
    const skipWaiting = vi.fn()
    const self = {
      addEventListener: (_: string, listener: typeof onMessage) => {
        onMessage = listener
      },
      clients: { matchAll: async () => (states.length > 1 ? states.shift()! : states[0]).map((visibilityState) => ({ visibilityState })) },
      skipWaiting,
    }
    new Function('self', readFileSync('public/sw-update.js', 'utf8'))(self)
    onMessage({ data: { type }, waitUntil: (promise: Promise<unknown>) => (work = promise) })
    await vi.runAllTimersAsync()
    await work
    return skipWaiting
  }

  it('takes over when every page stays hidden or is closed', async () => {
    expect(await askWorker([['hidden', 'hidden']])).toHaveBeenCalledTimes(1)
    expect(await askWorker([['hidden'], []])).toHaveBeenCalledTimes(1)
  })

  it('never takes over under a visible page', async () => {
    expect(await askWorker([['hidden', 'visible']])).not.toHaveBeenCalled()
    expect(await askWorker([['hidden']], 'something else')).not.toHaveBeenCalled()
  })

  it('leaves a reload alone, where the page being left is hidden and the new one not listed yet', async () => {
    expect(await askWorker([['hidden'], ['visible']])).not.toHaveBeenCalled()
  })
})
