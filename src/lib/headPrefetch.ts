import {
  RADAR_CATALOG_PATHS,
  RADAR_MAX_NATIVE_ZOOM,
  RADAR_PAGE_ZOOM,
  RADAR_SOURCE_KEY,
  RADAR_TILE_SIZE,
} from '@/config/radar'
import { SHOW_HOURLY_CALCULATIONS_KEY } from '@/lib/showFieldSources'
import { DEFAULT_LOCATION, LOCATION_KEY } from '@/store/weatherStore'
import { HOME_CACHE_KEY } from '@/utils/homeBundles'
import { OLDER_MAX_AGE_MS } from '@/utils/olderForecast'
import { SKY_COLORS_KEY } from '@/utils/skyColor'
import { apiUrl, getApiBase } from './apiBase'
import { PREFETCH_MAX_AGE_MS } from './homeRequests'
import { PAGE_REQUESTS } from './pageRequests'

/**
 * Hands out a request the inline head script started, once per kind. The age limit matters when the
 * app did not need the request at first (it had a fresh bundle): the refresh minutes later must not
 * get that old answer as current weather.
 */
export function takePrefetched(kind: keyof PrefetchSlots, url: string): Promise<Response> | null {
  const slots = (window.__prefetch ??= {})
  const prefetched = slots[kind]
  slots[kind] = null
  if (prefetched?.url !== url || Date.now() - prefetched.at > PREFETCH_MAX_AGE_MS) return null
  return prefetched.response
}

function prefetch(kind: 'home' | 'first', url: string) {
  const response = fetch(url)
  // Whoever takes the request handles its failure; nobody may take it.
  response.catch(() => {})
  ;(window.__prefetch ??= {})[kind] = { url, response, at: Date.now() }
}

/** The same head start for a place picked in the page: `useHomeBundle` finds the requests when it asks for these addresses. */
export const prefetchHome = (url: string) => prefetch('home', url)
export const prefetchFirst = (url: string) => prefetch('first', url)

/**
 * Starts the first requests while the HTML is still parsing, before the app has even downloaded. The hooks pick the
 * responses up; any failure just means a normal fetch. Each answer is also drawn at once, see src/early/main.tsx.
 *
 * A place that is known asks for its weather. Without a forecast from the last hours it also asks for what the server
 * can say at once. A first visit has no place yet: there the first answer comes with the place found by the network,
 * and the rest follows from it. With GPS already allowed that estimate is usually thrown away, and a home request
 * costs provider quota, so the weather is left to the app then.
 *
 * The radar page gets its list of pictures and the newest ones: on a phone they arrive while the map is still being
 * set up. The map asks for the same addresses and finds them in the HTTP cache.
 *
 * The water page gets the stations around the place, and the pages in PAGE_REQUESTS what they always open with.
 *
 * Has to stand above the styles and be a plain script, so that it starts before anything else.
 */
export function headPrefetchScript() {
  return `(()=>{try{
const slots=window.__prefetch??={};
const read=(key)=>{try{return JSON.parse(localStorage.getItem(key))}catch{return null}};
const start=(kind,url)=>{if(slots[kind]!==undefined)return;const response=fetch(url);response.catch(()=>{});slots[kind]={url,response,at:Date.now()}};
const home=${JSON.stringify(apiUrl('/api/home'))},geo=${JSON.stringify(apiUrl('/api/geo'))};
const at=(l)=>home+'?lat='+(+l.lat).toFixed(3)+'&lon='+(+l.lon).toFixed(3);
const keep=(kind)=>{const slot=slots[kind];return slot?.response.then(async(r)=>{
if(!r.ok)return;
slot.answer={body:await r.clone().json(),headers:r.headers,receivedAt:Date.now()};
return slot.answer.body}).catch(()=>{})};
const place=(l)=>{
window.__earlyPlace=l;
start('home',at(l)+'&view='+(localStorage.getItem(${JSON.stringify(SHOW_HOURLY_CALCULATIONS_KEY)})==='1'?'full':'compact'));
keep('home')?.then(()=>window.__drawEarly?.())};
const radar=(l)=>{
const base=${JSON.stringify(getApiBase())},paths=${JSON.stringify(RADAR_CATALOG_PATHS)},source=localStorage.getItem(${JSON.stringify(RADAR_SOURCE_KEY)});
start('radar',base+(paths[source]||paths.librewxr));
slots.radar?.response.then((r)=>r.ok?r.clone().json():null).then((list)=>{
if(!list||source==='opera')return;
const image=list.frames?.findLast((f)=>f.type!=='nowcast');
const load=(url)=>fetch(url,{priority:'high'}).catch(()=>{});
if(image)return void load(base+image.url);
const newest=list.radar.past.at(-1),world=${2 ** RADAR_MAX_NATIVE_ZOOM},shown=${RADAR_TILE_SIZE * 2 ** (RADAR_PAGE_ZOOM - RADAR_MAX_NATIVE_ZOOM)}*2;
const sin=Math.sin(l.lat*Math.PI/180),x=(+l.lon+180)/360*world,y=(.5-Math.log((1+sin)/(1-sin))/(4*Math.PI))*world,w=innerWidth/shown,h=innerHeight/shown;
for(let i=Math.floor(x-w);i<=x+w;i++)for(let j=Math.floor(y-h);j<=y+h;j++)
load(list.host+newest.path+'/${RADAR_TILE_SIZE}/${RADAR_MAX_NATIVE_ZOOM}/'+i+'/'+j+(source==='rainviewer'?'/2/1_1.png':'/0/0_1.webp?measured'))
}).catch(()=>{})};
const sky=read(${JSON.stringify(SKY_COLORS_KEY)});
for(const name in sky)document.documentElement.style.setProperty(name,sky[name]);
const saved=read(${JSON.stringify(LOCATION_KEY)});
const known=saved&&isFinite(saved.lat)&&isFinite(saved.lon);
if(location.pathname==='/radar')return radar(known?saved:${JSON.stringify({ lat: DEFAULT_LOCATION.lat, lon: DEFAULT_LOCATION.lon })});
if(location.pathname==='/hydro'&&known)return start('hydro',${JSON.stringify(apiUrl('/api/hydro'))}+'?'+new URLSearchParams({lat:String(saved.lat),lon:String(saved.lon)}));
const page=${JSON.stringify(Object.fromEntries(Object.entries(PAGE_REQUESTS).map(([path, request]) => [path, apiUrl(request)])))}[location.pathname];
if(page)return start('page',page);
if(location.pathname!=='/')return;
if(known){
place(saved);
const last=read(${JSON.stringify(HOME_CACHE_KEY)});
const near=last&&Math.abs(last.requestLat-saved.lat)<.02&&Math.abs(last.requestLon-saved.lon)<.02&&Date.now()-Date.parse(last.updatedAt)<${OLDER_MAX_AGE_MS};
if(!near){start('first',at(saved)+'&view=quick');keep('first')?.then(()=>window.__drawEarly?.())}
return}
const permission=navigator.permissions?.query({name:'geolocation'}).catch(()=>null);
Promise.resolve(permission).then((status)=>{
if(status?.state==='granted')return;
start('first',home+'?view=quick');
const located=keep('first')?.then((body)=>{
const l=body?.place;
if(!l||!isFinite(l.lat)||!isFinite(l.lon)){slots.first=undefined;return fetch(geo)}
if(l.accuracy==='ip'){slots.first&&(slots.first.url=at(l)+'&view=quick');place(l);window.__drawEarly?.()}
return new Response(JSON.stringify(l))});
located?.catch(()=>{});
if(located)slots.geo={url:geo,response:located,at:Date.now()}
}).catch(()=>{});
}catch{}})()`
}
