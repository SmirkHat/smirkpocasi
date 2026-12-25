import { IMAGE_CACHE_KEY, IMAGE_LOOKUP_VERSION } from '@/config/placeImage'
import {
  RADAR_CATALOG_PATHS,
  RADAR_MAX_NATIVE_ZOOM,
  RADAR_PAGE_ZOOM,
  RADAR_SOURCE_KEY,
  RADAR_TILE_SIZE,
} from '@/config/radar'
import { SHOW_FIELD_SOURCES_KEY } from '@/hooks/useShowFieldSources'
import { DEFAULT_LOCATION, LOCATION_KEY } from '@/store/weatherStore'
import { HOME_CACHE_KEY, INSTANT_MAX_AGE_MS } from '@/utils/homeBundles'
import { apiUrl, getApiBase } from './apiBase'
import { earlyHeroScript } from './earlyHero'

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

/** The same head start for a place picked in the page: `useHomeBundle` finds the request when it asks for this address. */
export function prefetchHome(url: string) {
  const response = fetch(url)
  // Whoever takes the request handles its failure; nobody may take it.
  response.catch(() => {})
  ;(window.__prefetch ??= {}).home = { url, response, at: Date.now() }
}

/** The weather the head script has read before React started, or null. The request itself still waits to be taken. */
export function earlyHomeAnswer(url: string) {
  const prefetched = typeof window === 'undefined' ? null : window.__prefetch?.home
  if (prefetched?.url !== url || Date.now() - prefetched.at > MAX_AGE_MS) return null
  return prefetched.answer ?? null
}

/**
 * Starts the first requests while the HTML is still parsing, before the app bundle has even
 * downloaded. The hooks pick the responses up; any failure just means a normal fetch.
 *
 * A first visit has no place yet, so the network estimate comes first and the rest follows from it,
 * exactly as useLocation would do. With GPS already allowed the estimate is usually thrown away,
 * and a home request costs provider quota, so that case is left to the app.
 *
 * The radar page gets its list of pictures and the newest ones: on a phone they arrive while the map is still being
 * set up. The map asks for the same addresses and finds them in the HTTP cache.
 *
 * Has to stand above the stylesheet, which a script below it waits for. As an async module it also started at once, but
 * in its own time: on a slow phone after the first layout, which then had to be repeated in the colours of the place.
 *
 * What it learns it also writes into the page, see earlyHero.ts.
 */
export function headPrefetchScript() {
  return `(()=>{try{
const slots=window.__prefetch??={};
const start=(kind,url)=>{if(slots[kind]!==undefined)return;const response=fetch(url);response.catch(()=>{});slots[kind]={url,response,at:Date.now()}};${earlyHeroScript({ storageKey: HOME_CACHE_KEY, maxAgeMs: INSTANT_MAX_AGE_MS })}
const place=(l,isEstimate)=>{
start('home',${JSON.stringify(apiUrl('/api/home'))}+'?lat='+(+l.lat).toFixed(3)+'&lon='+(+l.lon).toFixed(3)+'&view='+(localStorage.getItem(${JSON.stringify(SHOW_FIELD_SOURCES_KEY)})==='1'?'full':'compact'));
try{showEarly(l,isEstimate)}catch{}
const near=(+l.lat).toFixed(1)+','+(+l.lon).toFixed(1)+':';
if(Object.keys(JSON.parse(localStorage.getItem(${JSON.stringify(IMAGE_CACHE_KEY)}))||{}).some((key)=>key.startsWith(near)))return;
start('image',${JSON.stringify(apiUrl('/api/place-image'))}+'?'+new URLSearchParams({lat:l.lat,lon:l.lon,name:l.fullName||l.name||'',version:${JSON.stringify(IMAGE_LOOKUP_VERSION)}}))};
const radar=(l)=>{
const base=${JSON.stringify(getApiBase())},paths=${JSON.stringify(RADAR_CATALOG_PATHS)},source=localStorage.getItem(${JSON.stringify(RADAR_SOURCE_KEY)});
start('radar',base+(paths[source]||paths.librewxr));
slots.radar?.response.then((r)=>r.ok?r.clone().json():null).then((list)=>{
if(!list)return;
const image=list.frames?.findLast((f)=>f.type!=='nowcast');
const load=(url)=>fetch(url,{priority:'high'}).catch(()=>{});
if(image)return void load(base+image.url);
const newest=list.radar.past.at(-1),world=${2 ** RADAR_MAX_NATIVE_ZOOM},shown=${RADAR_TILE_SIZE * 2 ** (RADAR_PAGE_ZOOM - RADAR_MAX_NATIVE_ZOOM)}*2;
const sin=Math.sin(l.lat*Math.PI/180),x=(+l.lon+180)/360*world,y=(.5-Math.log((1+sin)/(1-sin))/(4*Math.PI))*world,w=innerWidth/shown,h=innerHeight/shown;
for(let i=Math.floor(x-w);i<=x+w;i++)for(let j=Math.floor(y-h);j<=y+h;j++)
load(list.host+newest.path+'/${RADAR_TILE_SIZE}/${RADAR_MAX_NATIVE_ZOOM}/'+i+'/'+j+(source==='rainviewer'?'/2/1_1.png':'/0/0_1.webp?measured'))
}).catch(()=>{})};
const saved=JSON.parse(localStorage.getItem(${JSON.stringify(LOCATION_KEY)}));
const known=saved&&isFinite(saved.lat)&&isFinite(saved.lon);
if(known)try{showColors(saved)}catch{}
if(location.pathname==='/radar')return radar(known?saved:${JSON.stringify({ lat: DEFAULT_LOCATION.lat, lon: DEFAULT_LOCATION.lon })});
if(location.pathname!=='/')return;
if(known)return place(saved);
const permission=navigator.permissions?.query({name:'geolocation'}).catch(()=>null);
Promise.resolve(permission).then((status)=>{
if(status?.state==='granted')return;
start('geo',${JSON.stringify(apiUrl('/api/geo'))});
return slots.geo?.response.then((r)=>r.ok?r.clone().json():null).then((l)=>{if(l?.accuracy==='ip'&&isFinite(l.lat)&&isFinite(l.lon))place(l,true)})
}).catch(()=>{});
}catch{}})()`
}
