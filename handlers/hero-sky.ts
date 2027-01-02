import { corsHeaders } from '../src/server/adaptVercelHandler'
import { heroSky } from '../src/server/heroSky'

function coordinate(value: string | null, limit: number) {
  const number = value?.trim() ? Number(value) : Number.NaN
  return Math.abs(number) <= limit ? number : null
}

export async function heroSkyHandler(request: Request) {
  const headers = corsHeaders(request)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  const params = new URL(request.url).searchParams
  const lat = coordinate(params.get('lat'), 85)
  const lon = coordinate(params.get('lon'), 180)
  if (lat === null || lon === null) return Response.json({ error: 'Chybí platné souřadnice.' }, { status: 400, headers })

  const sky = await heroSky({ lat, lon })
  const isComplete = sky.clouds !== null && sky.rain !== null
  return Response.json(sky, {
    headers: { ...headers, 'Cache-Control': isComplete ? 'public, max-age=120, s-maxage=240, stale-while-revalidate=120' : 'public, max-age=30, s-maxage=60' },
  })
}
