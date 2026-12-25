import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const recorded = (file: string) => readFileSync(new URL(`./writtenForecast.recorded/${file}`, import.meta.url), 'utf8')
/** ČHMÚ binds short words and units with no-break spaces. */
const plain = (text: string) => text.replace(/\u00a0/g, ' ')
const PEC = [50.694, 15.733] as const
const HRADEC = [50.209, 15.832] as const
const WAIT_MS = 1000
const EVENING = Date.parse('2026-12-24T17:30:00Z')

let requests: Array<{ file: string; range: string | null }>
let answer: (file: string) => Response
/** Other contents of a recorded file, or null to leave it as it is. */
let replace: (file: string) => string | null

/** Answers like ČHMÚ's server: only the end of a file when only the end is asked for. */
function chmi(file: string, range: string | null) {
  const body = new TextEncoder().encode(replace(file) ?? recorded(file || 'index.html'))
  const last = Number(range?.match(/^bytes=-(\d+)$/)?.[1] ?? body.length)
  return new Response(body.slice(-last), { status: range ? 206 : 200 })
}

async function freshModule() {
  vi.resetModules()
  return import('./writtenForecast')
}

beforeEach(() => {
  requests = []
  vi.useFakeTimers({ now: EVENING })
  answer = () => new Response('', { status: 404 })
  replace = () => null
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const file = url.split('/now/')[1]
    const range = new Headers(init.headers).get('Range')
    requests.push({ file, range })
    try {
      return chmi(file, range)
    } catch {
      return answer(file)
    }
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('words of ČHMÚ', () => {
  it('reads them from the end of a file, without the author, wind and pressure', async () => {
    const { parseWords } = await freshModule()
    const file = recorded('web_pCK1tx_RPHK_241700.json')
    const words = parseWords(file.slice(file.indexOf('[15.5726')))
    expect({ ...words, text: plain(words.text) }).toEqual({
      place: 'pro Královéhradecký kraj',
      from: '2026-12-25T06:00:00.000Z',
      to: '2026-12-25T23:00:00.000Z',
      issuedAt: '2026-12-24T16:03:09.076Z',
      headline: 'Převážně velká oblačnost',
      text: expect.stringMatching(/^Převážně oblačno, ojediněle přeháňky.*Nejvyšší teploty 5 až 8 °C, na horách -2 až 1 °C\. Nový sníh: nad 800 m 0 až 3 cm\.$/),
    })
    expect(() => parseWords(file.slice(0, -400))).toThrow()
    expect(() => parseWords(file.slice(-300))).toThrow()
  })

  it('quotes the dangers a range has', async () => {
    const { parseWords } = await freshModule()
    const { place, headline, text } = parseWords(recorded('web_pCH1tx_RPCB_241500.json'))
    expect([place, headline].map(plain)).toEqual(['pro Šumavu a Novohradské hory', 'Zataženo s deštěm, zpočátku i sníh'])
    expect(plain(text)).toContain('Nebezpečné jevy: Nová sněhová pokrývka: V noci a ráno může místy napadnout až 8 cm nového sněhu.')
  })

  it('gives a town the words for its region and a mountain village those for its range', async () => {
    const { writtenForecastAt } = await freshModule()
    const town = await writtenForecastAt(...HRADEC, WAIT_MS)
    expect(town.map(({ place, from }) => [place, from.slice(5, 13)])).toEqual([
      ['pro Královéhradecký kraj', '12-24T11'],
      ['pro Královéhradecký kraj', '12-24T17'],
      ['pro Královéhradecký kraj', '12-25T06'],
    ])
    const village = await writtenForecastAt(...PEC, WAIT_MS)
    expect(village.map(({ place, from }) => [place, from.slice(5, 13)])).toEqual([
      ['pro Královéhradecký kraj', '12-24T11'],
      ['pro Královéhradecký kraj', '12-24T17'],
      ['pro Krkonoše', '12-24T23'],
      ['pro Krkonoše', '12-25T23'],
    ])
  })

  it('downloads the end of the newest file of each kind once', async () => {
    const { writtenForecastAt } = await freshModule()
    await writtenForecastAt(...PEC, WAIT_MS)
    await writtenForecastAt(...HRADEC, WAIT_MS)
    const files = requests.filter(({ file }) => file)
    expect(files.filter(({ file }) => file.includes('RPHK')).map(({ file }) => file).sort()).toEqual([
      'web_pCH1tx_RPHK_241500.json',
      'web_pCH2tx_RPHK_241500.json',
      'web_pCK0tx_RPHK_241000.json',
      'web_pCK1tx_RPHK_241700.json',
      'web_pCKntx_RPHK_241700.json',
    ])
    expect(files.every(({ range }) => range === 'bytes=-16384')).toBe(true)

    requests = []
    vi.setSystemTime(EVENING + 11 * 60_000)
    await writtenForecastAt(...PEC, WAIT_MS)
    await vi.advanceTimersByTimeAsync(0)
    // Středočeský kraj is in the index but failed, so only its files are tried again.
    expect(requests.filter(({ file }) => file && !file.includes('RPSC'))).toEqual([])
  })

  it('prefers a correction and is not confused by the first day of a month', async () => {
    const line = (file: string, at: string) => `<a href="${file}">${file}</a>   ${at}   100\n`
    const { newestFiles } = await freshModule()
    const index = line('web_pCK1tx_RPPH_010500.json', '01-Jan-2027 04:06') + line('web_pCK1tx_RPPH_010500_CCA.json', '01-Jan-2027 04:06') + line('web_pCK1tx_RPPH_311700.json', '31-Dec-2026 16:09')
    expect(newestFiles(index).get('CK1 RPPH')?.file).toBe('web_pCK1tx_RPPH_010500_CCA.json')
  })

  it('says nothing about a region when an issue was missed', async () => {
    const { writtenForecastAt } = await freshModule()
    vi.setSystemTime(Date.parse('2026-12-25T10:30:00Z'))
    expect(await writtenForecastAt(...HRADEC, WAIT_MS)).toEqual([])
  })

  it('keeps the words for a range from one afternoon to the next, because they come once a day', async () => {
    const { writtenForecastAt } = await freshModule()
    const placesAt = async (time: string) => {
      vi.setSystemTime(Date.parse(time))
      return (await writtenForecastAt(...PEC, WAIT_MS)).map(({ place, from }) => [place, from.slice(5, 13)])
    }
    const both = [['pro Krkonoše', '12-24T23'], ['pro Krkonoše', '12-25T23']]
    // Issued on the 24th at 14:50. The next ones came out at 15:43 at the latest.
    expect(await placesAt('2026-12-25T09:30:00Z')).toEqual(both)
    expect(await placesAt('2026-12-25T16:00:00Z')).toEqual(both)
    expect(await placesAt('2026-12-25T21:00:00Z')).toEqual([])
  })

  it('never takes the words for one day into the next, however fresh they are', async () => {
    const correctedLate = (file: string) => recorded(file).replaceAll('2026-12-24T14:50:11', '2026-12-25T20:00:11')
    replace = (file) => (file.startsWith('web_pCH') ? correctedLate(file) : null)
    const { writtenForecastAt } = await freshModule()
    vi.setSystemTime(Date.parse('2026-12-25T22:50:00Z'))
    expect((await writtenForecastAt(...PEC, WAIT_MS)).map(({ to }) => to.slice(5, 13))).toEqual(['12-25T23', '12-26T23'])
    vi.setSystemTime(Date.parse('2026-12-25T23:10:00Z'))
    expect((await writtenForecastAt(...PEC, WAIT_MS)).map(({ to }) => to.slice(5, 13))).toEqual(['12-26T23'])
  })

  describe('when files hang', () => {
    let network: typeof fetch

    /** Everything about the offices that match never answers, until it is given up. */
    function hang(offices: RegExp) {
      network = globalThis.fetch
      vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
        if (!offices.test(url)) return network(url, init)
        return new Promise((_, reject) => {
          const giveUp = () => reject(init.signal!.reason)
          if (init.signal!.aborted) giveUp()
          else init.signal!.addEventListener('abort', giveUp)
        })
      })
      // The real one does not follow the fake clock.
      vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
        const controller = new AbortController()
        setTimeout(() => controller.abort(new Error('Timeout')), ms)
        return controller.signal
      })
    }

    afterEach(() => vi.restoreAllMocks())

    it('keeps what arrived, in time for the visitor who waits, and asks only for the rest later', async () => {
      hang(/RPSC/)
      const { writtenForecastAt } = await freshModule()
      const first = writtenForecastAt(...HRADEC, 6000)
      await vi.advanceTimersByTimeAsync(6000)
      expect(await first).toHaveLength(3)

      requests = []
      vi.stubGlobal('fetch', network)
      vi.setSystemTime(EVENING + 11 * 60_000)
      await writtenForecastAt(...HRADEC, WAIT_MS)
      await vi.advanceTimersByTimeAsync(0)
      expect(requests.map(({ file }) => file).filter((file) => file && !file.includes('RPSC'))).toEqual([])
    })

    it.each([
      ['more in front of the others than it asks for at once', 14, 0],
      ['too many behind the others to wait for them all', 0, 40],
    ])('keeps what arrived: %s', async (_, before, after) => {
      const stuck = Array.from({ length: before + after }, (_, index) => `web_pCK1tx_RP${'QX'[index % 2]}${String.fromCharCode(65 + (index >> 1))}_241700.json`)
      const lines = stuck.map((file) => `<a href="${file}">${file}</a>   24-Dec-2026 16:00   100\n`)
      replace = (file) => (file ? null : lines.slice(0, before).join('') + recorded('index.html') + lines.slice(before).join(''))
      hang(/RP[QX]/)
      const { writtenForecasts } = await freshModule()
      const load = writtenForecasts.current().then((entries) => [...entries.keys()].filter((slot) => slot.endsWith('RPHK')), () => [])
      await vi.advanceTimersByTimeAsync(10_000)
      expect(await load).toHaveLength(5)
    })
  })

  it('says nothing abroad, and nothing instead of an error when ČHMÚ is down', async () => {
    const { writtenForecastAt } = await freshModule()
    expect(await writtenForecastAt(48.2, 16.37, WAIT_MS)).toEqual([])
    expect(requests).toEqual([])
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }))
    expect(await writtenForecastAt(...PEC, WAIT_MS)).toEqual([])
  })
})
