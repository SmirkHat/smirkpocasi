import { LOCATION_KEY } from '@/store/weatherStore'
import { apiUrl } from './apiBase'

/**
 * Hands out a request the inline head script started. One-shot per kind: only the first load after
 * page start may use it, so an old answer can never come back later as current weather.
 */
export function takePrefetched(kind: keyof PrefetchSlots, url: string): Promise<Response> | null {
  const slots = (window.__prefetch ??= {})
  const prefetched = slots[kind]
  slots[kind] = null
  return prefetched?.url === url ? prefetched.response : null
}

/**
 * Starts the home request while the HTML is still parsing, before the app bundle has even
 * downloaded. The hooks pick the responses up; any failure just means a normal fetch.
 *
 * Has to run as an async module: a classic inline script waits for the stylesheet above it.
 */
export function headPrefetchScript() {
  return `(()=>{try{
const slots=window.__prefetch??={};
const start=(kind,url)=>{if(slots[kind]!==undefined)return;const response=fetch(url);response.catch(()=>{});slots[kind]={url,response}};
const place=(l)=>{start('home',${JSON.stringify(apiUrl('/api/home'))}+'?lat='+(+l.lat).toFixed(3)+'&lon='+(+l.lon).toFixed(3))};
if(location.pathname!=='/')return;
const saved=JSON.parse(localStorage.getItem(${JSON.stringify(LOCATION_KEY)}));
if(saved&&isFinite(saved.lat)&&isFinite(saved.lon))place(saved);
}catch{}})()`
}
