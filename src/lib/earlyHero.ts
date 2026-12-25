import { PLACEHOLDER_NAME } from '@/utils/locationPolicy'

/** Elements of the hero's skeleton that the script below may fill. */
export const EARLY_HERO = { place: 'early-place', temperature: 'early-temperature', note: 'early-note' }

export const PLACE_THEME_KEY = 'smirkpocasi:place-theme'

const APPROXIMATE_PLACE = 'Přibližná poloha'

/**
 * JavaScript for the inline head script. On a phone React needs a second or two to start, longer than the server
 * needs to answer, so the place and its temperature are written into the skeleton right away. React shows the same
 * numbers with its first render, because it takes them from the same answer (`slots.home.answer`) or the same storage.
 * The colours of the place are set as well: changing them later restyles the whole page.
 *
 * It repeats a few rules in plain JavaScript, and a test compares the results. Where it is simpler than the hooks it is
 * stricter: when in doubt, the skeleton stays. An answer the API built from old copies during an outage is left to the
 * page, which says how old it is.
 */
export function earlyHeroScript({ storageKey, maxAgeMs }: { storageKey: string; maxAgeMs: number }) {
  return `
const fill=(id,text)=>{const write=()=>{const slot=document.getElementById(id);
if(slot)slot.textContent=text;else if(document.readyState==='loading')requestAnimationFrame(write)};write()};
const degrees=(value)=>{const whole=Math.round(value);return (whole<0?'−':'')+Math.abs(whole)+'°'};
const showTemperature=(bundle)=>{
const value=bundle?.consensus?.consensus?.temperature??bundle?.weather?.current?.temperature_2m;
if(value!=null)fill('${EARLY_HERO.temperature}',degrees(value))};
const ageOf=({clientMeta})=>{
const elapsed=Date.now()-Date.parse(clientMeta?.receivedAt);
return elapsed>=-1000&&clientMeta.ageAtReceiptMs>=0?Math.max(0,elapsed)+clientMeta.ageAtReceiptMs:Infinity};
const cellOf=(lat,lon)=>(+lat).toFixed(3)+','+(+lon).toFixed(3);
const showColors=(l)=>{
const theme=JSON.parse(localStorage.getItem('${PLACE_THEME_KEY}'));
if(theme?.place===cellOf(l.lat,l.lon))for(const name in theme.colors)document.documentElement.style.setProperty(name,theme.colors[name])};
const showEarly=(l,isEstimate)=>{
let name=isEstimate?'${PLACEHOLDER_NAME}':String(l.name||'').trim(),longer;
do{longer=name;name=name.replace(/\\s*\\([^()]*\\)\\s*$/u,'').trim()}while(name!==longer);
if(!name)return;
fill('${EARLY_HERO.place}',name);
if(isEstimate)fill('${EARLY_HERO.note}','${APPROXIMATE_PLACE}');
let stored;
try{stored=JSON.parse(localStorage.getItem('${storageKey}'))}catch{}
if(stored?.consensus&&cellOf(stored.requestLat,stored.requestLon)===cellOf(l.lat,l.lon)&&ageOf(stored)<${maxAgeMs})showTemperature(stored);
const slot=slots.home;
slot?.response.then(async(r)=>{
if(!r.ok)return;
const body=await r.clone().json();
slot.answer={body,headers:r.headers,receivedAt:Date.now()};
if(!body.stale||Math.abs(Date.now()-Date.parse(body.updatedAt))<${maxAgeMs})showTemperature(body)
}).catch(()=>{})};`
}
