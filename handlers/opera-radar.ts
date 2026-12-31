import { gzipSync } from 'node:zlib'
import { corsHeaders } from '../src/server/adaptVercelHandler'
import { createDataset } from '../src/server/dataset'
import { OPERA_BUCKET, operaPrefix, operaStamp, operaTile, operaTimes } from '../src/server/operaRadar'

const MINUTE = 60_000
const catalog = createDataset({
  ttlMs: MINUTE,
  keepOnErrorMs: 20 * MINUTE,
  async load(_, signal) {
    const now = Date.now()
    const start = now - 80 * MINUTE
    const first = operaStamp(start)
    const days = new Set([operaPrefix(first), operaPrefix(operaStamp(now))])
    const lists = await Promise.all([...days].map(async (prefix) => {
      const after = prefix === operaPrefix(first) ? `&start-after=${prefix}OPERA@${first}` : ''
      const response = await fetch(`${OPERA_BUCKET}?list-type=2&max-keys=128&prefix=${prefix}${after}`, { signal })
      if (!response.ok) throw new Error('OPERA listing unavailable')
      return operaTimes(await response.text(), start, now)
    }))
    const times = lists.flat().sort((a, b) => a - b).slice(-13)
    if (!times.length) throw new Error('Empty OPERA listing')
    return { times }
  },
})

export async function operaRadar(request: Request) {
  const headers = corsHeaders(request)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  const params = new URL(request.url).searchParams
  try {
    if (!params.size) {
      return Response.json(await catalog.current(), { headers: { ...headers, 'Cache-Control': 'public, max-age=45' } })
    }
    const time = Number(params.get('time'))
    const level = Number(params.get('level'))
    const index = Number(params.get('tile'))
    const scale = 2 ** level
    if (!params.has('level') || !params.has('tile') || !Number.isInteger(level) || level < 0 || level > 3 ||
        !Number.isInteger(index) || index < 0 || index >= Math.ceil(3800 / scale / 512) * Math.ceil(4400 / scale / 512) ||
        !Number.isSafeInteger(time) || time % (5 * MINUTE) !== 0 || time > Date.now() || time < Date.now() - 120 * MINUTE) {
      return new Response(null, { status: 400, headers })
    }
    const levels = await operaTile(operaStamp(time), level, index)
    const gzip = /\bgzip\b/.test(request.headers.get('accept-encoding') ?? '')
    return new Response(gzip ? gzipSync(levels, { level: 2 }) : levels, {
      headers: {
        ...headers,
        Vary: [headers.Vary, 'Accept-Encoding'].filter(Boolean).join(', '),
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'public, max-age=300',
        ...(gzip && { 'Content-Encoding': 'gzip' }),
      },
    })
  } catch {
    return Response.json({ error: 'Radar OPERA je dočasně nedostupný.' }, {
      status: 502, headers: { ...headers, 'Cache-Control': 'no-store' },
    })
  }
}
