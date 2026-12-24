import { afterEach, describe, expect, it, vi } from 'vitest'

const TAR = 'pacz2gmaps3.fct_z_max.20261224.2150.ft60s10.tar'

afterEach(() => vi.unstubAllGlobals())

function imageRequest(handler: any, lead: number) {
  const res = {
    setHeader() {},
    status() {
      return this
    },
    json() {},
    end() {},
  }
  return handler({ query: { action: 'image', lead: String(lead) } }, res)
}

describe('ČHMÚ radar images', () => {
  it('downloads the forecast archive once, however many missing images are asked for', async () => {
    const downloads: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      downloads.push(url)
      return url.endsWith('.tar') ? new Response(new Uint8Array(1024)) : new Response(`<a href="${TAR}">`)
    })
    const { default: handler } = await import('./chmi-radar')

    await Promise.all([10, 20, 30, 40, 50, 60].map((lead) => imageRequest(handler, lead)))
    for (let attempt = 0; attempt < 5; attempt += 1) await imageRequest(handler, 999)

    expect(downloads.filter((url) => url.endsWith('.tar'))).toHaveLength(1)
  })
})
