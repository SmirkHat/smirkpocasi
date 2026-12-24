import { describe, expect, it, vi } from 'vitest'
import { serviceWorkerScript } from './serviceWorkerScript'

async function startPage({ controller = null as object | null, waiting = false } = {}) {
  const sw = Object.assign(new EventTarget(), {
    controller,
    register: vi.fn(async () => ({ waiting: waiting ? { postMessage } : null })),
  })
  const postMessage = vi.fn()
  const document = Object.assign(new EventTarget(), { hidden: false })
  const window = new EventTarget()
  const reload = vi.fn()
  new Function('navigator', 'document', 'location', 'addEventListener', serviceWorkerScript())(
    { serviceWorker: sw },
    document,
    { reload },
    window.addEventListener.bind(window),
  )
  window.dispatchEvent(new Event('load'))
  await Promise.resolve()
  await Promise.resolve()

  return {
    sw,
    postMessage,
    reload,
    setHidden(hidden: boolean) {
      document.hidden = hidden
      document.dispatchEvent(new Event('visibilitychange'))
    },
    takeOver: () => sw.dispatchEvent(new Event('controllerchange')),
  }
}

describe('service worker updates', () => {
  it('leaves the visible page alone and switches once it is hidden', async () => {
    const page = await startPage({ controller: {}, waiting: true })
    expect(page.sw.register).toHaveBeenCalledWith('/sw.js')
    expect(page.postMessage).not.toHaveBeenCalled()

    page.setHidden(true)
    expect(page.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(page.reload).not.toHaveBeenCalled()

    page.takeOver()
    expect(page.reload).toHaveBeenCalledTimes(1)
  })

  it('waits with the reload when another tab triggered the update', async () => {
    const page = await startPage({ controller: {} })
    page.takeOver()
    expect(page.reload).not.toHaveBeenCalled()
    page.setHidden(true)
    expect(page.reload).toHaveBeenCalledTimes(1)
  })

  it('does not reload when the first worker takes control', async () => {
    const page = await startPage()
    page.takeOver()
    page.setHidden(true)
    expect(page.reload).not.toHaveBeenCalled()
  })

  it('does nothing in browsers without service workers', () => {
    expect(() => new Function('navigator', serviceWorkerScript())({})).not.toThrow()
  })
})
