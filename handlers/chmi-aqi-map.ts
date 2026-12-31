import { corsHeaders } from '../src/server/adaptVercelHandler'
import { airQualityMap } from './chmi-aqi'

export async function airMapResponse({ request }: { request: Request }) {
  const headers = { ...corsHeaders(request), 'Cache-Control': 'no-store' }
  const waqi = Boolean(process.env.WAQI_TOKEN?.trim())
  try {
    const stations = await airQualityMap()
    return Response.json({ stations, waqi }, { headers })
  } catch {
    return Response.json({ stations: [], waqi }, { headers, status: 502 })
  }
}

export async function waqiTile({ request }: { request: Request }) {
  const headers = { ...corsHeaders(request), 'Cache-Control': 'no-store' }
  const token = process.env.WAQI_TOKEN?.trim()
  if (!token) return new Response(null, { status: 404, headers })

  const params = new URL(request.url).searchParams
  const [z, x, y] = ['z', 'x', 'y'].map((key) => {
    const raw = params.get(key)
    return /^\d{1,5}$/.test(raw ?? '') ? Number(raw) : NaN
  })
  if (!(z <= 16 && x < 2 ** z && y < 2 ** z)) return new Response(null, { status: 400, headers })

  const url = new URL(`https://tiles.aqicn.org/tiles/usepa-aqi/${z}/${x}/${y}.png`)
  url.searchParams.set('token', token)
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
    })
    if (response.ok && response.headers.get('content-type')?.split(';')[0] === 'image/png') {
      return new Response(response.body, { headers: { ...headers, 'Content-Type': 'image/png' } })
    }
  } catch {
    // Upstream errors can include the token-bearing URL.
  }
  return new Response(null, { status: 502, headers })
}
