import { RECOVERY_KEY, RECOVERY_PAUSE_MS } from './recovery'

const UPDATE_CHECK_MS = 60 * 60 * 1000

/**
 * Registers /sw.js from the HTML, because PWABuilder looks for the worker before React hydrates.
 *
 * The worker serves the page itself from its cache. That page links the files of its own build,
 * which the server drops with the next deploy and the worker with the next activation. Hence:
 * - a new worker takes over only when every page is hidden (public/sw-update.js decides that), and
 *   the pages it takes over reload at once;
 * - an installed app is resumed for weeks without a page load, so coming back looks for a new version;
 * - a page that starts and asks for a file nobody has loads itself from the server instead of the
 *   cache. src/lib/shellHealth.ts repairs the cache afterwards, and parts that load later handle
 *   their own failures (LazyPart).
 */
export function serviceWorkerScript() {
  return `(()=>{const sw=navigator.serviceWorker;
let registration,recovering=false,checkedAt=Date.now(),controlled=!!sw?.controller;
addEventListener('error',({target})=>{
if(recovering||document.readyState==='complete'||!(target?.src||target?.href||'').includes('/assets/'))return;
recovering=true;
fetch('/sw.js',{cache:'no-store'}).then((r)=>{
if(!r.ok)return;
const last=+sessionStorage.getItem('${RECOVERY_KEY}');
if(last&&Math.abs(Date.now()-last)<${RECOVERY_PAUSE_MS})return;
sessionStorage.setItem('${RECOVERY_KEY}',Date.now());
location.replace(location.pathname+'?_recover=shell-'+Date.now())
}).catch(()=>{})
},true);
if(!sw)return;
sw.addEventListener('controllerchange',()=>{if(controlled)location.reload();controlled=true});
document.addEventListener('visibilitychange',()=>{
if(document.hidden)registration?.waiting?.postMessage({type:'UPDATE_WHEN_HIDDEN'});
else if(registration&&Date.now()-checkedAt>${UPDATE_CHECK_MS}){checkedAt=Date.now();registration.update().catch(()=>{})}
});
addEventListener('load',()=>{
sw.getRegistration().then((r)=>sw.register(r?.active?.scriptURL||'/sw.js')).then((r)=>{registration=r}).catch(()=>{})
})})()`
}
