import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isPageOutdated, repairShell } from './shellHealth'

const ORIGIN = 'https://pocasi.test'
const html = (entry: string) => `<link href="/assets/styles-${entry}.css"/><script src="/assets/index-${entry}.js"></script>`
const files = (entry: string) => ({ [`/assets/styles-${entry}.css`]: '', [`/assets/index-${entry}.js`]: '' })

let content: Record<string, string>
const register = vi.fn(async () => ({}))

function useCache(entries: Record<string, string> | null) {
  content = { ...entries }
  const cache = {
    keys: async () => Object.keys(content).map((path) => new Request(ORIGIN + path)),
    match: async (key: Request) => new Response(content[key.url.slice(ORIGIN.length)]),
    delete: async (key: Request) => delete content[key.url.slice(ORIGIN.length)],
  }
  vi.stubGlobal('caches', {
    keys: async () => (entries ? ['smirkpocasi-api', `workbox-precache-v2-${ORIGIN}/`] : ['smirkpocasi-api']),
    open: async () => cache,
  })
}

const registration = (state: object = { active: {} }) => state as ServiceWorkerRegistration

beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  })
  vi.stubGlobal('navigator', { serviceWorker: { register } })
  register.mockClear()
})
afterEach(() => vi.unstubAllGlobals())

describe('repairShell', () => {
  it('leaves a complete cache alone, also with a second build waiting in it', async () => {
    useCache({ '/?__WB_REVISION__=a': html('a'), ...files('a'), '/?__WB_REVISION__=b': html('b'), ...files('b') })
    await repairShell(registration())
    expect(register).not.toHaveBeenCalled()
    expect(Object.keys(content)).toHaveLength(6)
  })

  it('installs again when a reset left the worker without its files', async () => {
    useCache(null)
    await repairShell(registration())
    expect(register).toHaveBeenCalledWith(expect.stringMatching(/^\/sw\.js\?reset=\d+$/))
  })

  it('installs again when only the start page is gone', async () => {
    useCache({ '/radar?__WB_REVISION__=a': html('a'), ...files('a') })
    await repairShell(registration())
    expect(register).toHaveBeenCalledTimes(1)
  })

  it('drops a page that arrived from a newer deploy than its files, and installs again', async () => {
    useCache({ '/?__WB_REVISION__=a': html('b'), '/radar?__WB_REVISION__=a': html('a'), ...files('a') })
    await repairShell(registration({ waiting: {} }))
    expect(Object.keys(content)).not.toContain('/?__WB_REVISION__=a')
    expect(Object.keys(content)).toContain('/radar?__WB_REVISION__=a')
    expect(register).toHaveBeenCalledTimes(1)
  })

  it('does not disturb an installation in progress', async () => {
    useCache(null)
    await repairShell(registration({ installing: {}, active: {} }))
    expect(register).not.toHaveBeenCalled()
  })

  it('does not download everything again on each visit when repairing does not help', async () => {
    useCache(null)
    await repairShell(registration())
    await repairShell(registration())
    expect(register).toHaveBeenCalledTimes(1)
  })
})

describe('isPageOutdated', () => {
  it('notices that the worker serves another build of this page', async () => {
    useCache({ '/?__WB_REVISION__=b': html('b'), ...files('b') })
    expect(await isPageOutdated(registration(), '/', '/assets/index-a.js')).toBe(true)
    expect(await isPageOutdated(registration(), '/', '/assets/index-b.js')).toBe(false)
  })

  it('says nothing about pages the worker does not have, or while a version waits', async () => {
    useCache({ '/?__WB_REVISION__=b': html('b'), ...files('b') })
    expect(await isPageOutdated(registration(), '/benchmark', '/assets/index-a.js')).toBe(false)
    expect(await isPageOutdated(registration({ waiting: {} }), '/', '/assets/index-a.js')).toBe(false)
    useCache(files('a'))
    expect(await isPageOutdated(registration(), '/', '/assets/index-a.js')).toBe(false)
  })
})
