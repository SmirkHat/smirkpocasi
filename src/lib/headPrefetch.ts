import { IMAGE_CACHE_KEY, IMAGE_LOOKUP_VERSION } from '@/config/placeImage'
import { SHOW_FIELD_SOURCES_KEY } from '@/hooks/useShowFieldSources'
import { LOCATION_KEY } from '@/store/weatherStore'
import { apiUrl } from './apiBase'

const MAX_AGE_MS = 60 * 1000

/**
 * The inline script below repeats these two in plain JavaScript; a test compares the results.
 * `view` is always sent: without it the API serves pages that still read every hour as Prague time.
 * A follow-up lets the server wait for sources that were missing in the answer before; the script never sends one.
 */
export function homeUrl(location: { lat: number; lon: number }, withSources = false, isFollowUp = false) {
  const params = new URLSearchParams({
    lat: Number(location.lat).toFixed(3),
    lon: Number(location.lon).toFixed(3),
    view: withSources ? 'full' : 'compact',
    ...(isFollowUp && { wait: '1' }),
  })
  return apiUrl(`/api/home?${params}`)
}

export function placeImageUrl(location: { lat: number; lon: number; name?: string; fullName?: string }) {
  const params = new URLSearchParams({
    lat: String(location.lat),
    lon: String(location.lon),
    name: location.fullName || location.name || '',
    version: IMAGE_LOOKUP_VERSION,
  })
  return apiUrl(`/api/place-image?${params}`)
}

/**
 * Hands out a request the inline head script started, once per kind. The age limit matters when the
 * app did not need the request at first (it had a fresh bundle): the refresh minutes later must not
 * get that old answer as current weather.
 */
export function takePrefetched(kind: keyof PrefetchSlots, url: string): Promise<Response> | null {
  const slots = (window.__prefetch ??= {})
  const prefetched = slots[kind]
  slots[kind] = null
  if (prefetched?.url !== url || Date.now() - prefetched.at > MAX_AGE_MS) return null
  return prefetched.response
}

/**
 * Starts the first requests while the HTML is still parsing, before the app bundle has even
 * downloaded. The hooks pick the responses up; any failure just means a normal fetch.
 *
 * A first visit has no place yet, so the network estimate comes first and the rest follows from it,
 * exactly as useLocation would do. With GPS already allowed the estimate is usually thrown away,
 * and a home request costs provider quota, so that case is left to the app.
 *
 * Has to run as an async module: a classic inline script waits for the stylesheet above it.
 */
export function headPrefetchScript() {
  return `(()=>{try{
const slots=window.__prefetch??={};
const start=(kind,url)=>{if(slots[kind]!==undefined)return;const response=fetch(url);response.catch(()=>{});slots[kind]={url,response,at:Date.now()}};
const place=(l)=>{
start('home',${JSON.stringify(apiUrl('/api/home'))}+'?lat='+(+l.lat).toFixed(3)+'&lon='+(+l.lon).toFixed(3)+'&view='+(localStorage.getItem(${JSON.stringify(SHOW_FIELD_SOURCES_KEY)})==='1'?'full':'compact'));
const near=(+l.lat).toFixed(1)+','+(+l.lon).toFixed(1)+':';
if(Object.keys(JSON.parse(localStorage.getItem(${JSON.stringify(IMAGE_CACHE_KEY)}))||{}).some((key)=>key.startsWith(near)))return;
start('image',${JSON.stringify(apiUrl('/api/place-image'))}+'?'+new URLSearchParams({lat:l.lat,lon:l.lon,name:l.fullName||l.name||'',version:${JSON.stringify(IMAGE_LOOKUP_VERSION)}}))};
if(location.pathname!=='/')return;
const saved=JSON.parse(localStorage.getItem(${JSON.stringify(LOCATION_KEY)}));
if(saved&&isFinite(saved.lat)&&isFinite(saved.lon)){place(saved);return}
const permission=navigator.permissions?.query({name:'geolocation'}).catch(()=>null);
Promise.resolve(permission).then((status)=>{
if(status?.state==='granted')return;
start('geo',${JSON.stringify(apiUrl('/api/geo'))});
return slots.geo?.response.then((r)=>r.ok?r.clone().json():null).then((l)=>{if(l?.accuracy==='ip'&&isFinite(l.lat)&&isFinite(l.lon))place(l)})
}).catch(()=>{});
}catch{}})()`
}
