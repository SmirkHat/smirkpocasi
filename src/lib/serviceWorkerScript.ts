/** Shared with ErrorBoundary: one automatic recovery per tab, so a broken build cannot loop. */
export const RECOVERY_KEY = 'smirkpocasi:chunk-reload'

/**
 * Registers /sw.js from the HTML, because PWABuilder looks for the worker before React hydrates.
 *
 * The worker serves the page itself from its cache. That page links the files of its own build,
 * which the server drops with the next deploy and the worker with the next activation. Hence:
 * - a new worker takes over only when every page is hidden (public/sw-update.js decides that), and
 *   the pages it takes over reload at once;
 * - if a cached page still asks for a file nobody has, everything cached is thrown away and the
 *   page is loaded from the server. Offline that would destroy a working app, so it checks first.
 */
export function serviceWorkerScript() {
  return `(()=>{const sw=navigator.serviceWorker;if(!sw)return;
let registration,controlled=!!sw.controller;
sw.addEventListener('controllerchange',()=>{if(controlled)location.reload();controlled=true});
document.addEventListener('visibilitychange',()=>{if(document.hidden)registration?.waiting?.postMessage({type:'UPDATE_WHEN_HIDDEN'})});
addEventListener('error',async({target})=>{
const file=target?.src||target?.href||'';
if(!controlled||!file.includes('/assets/')||sessionStorage.getItem(${JSON.stringify(RECOVERY_KEY)}))return;
sessionStorage.setItem(${JSON.stringify(RECOVERY_KEY)},'1');
const reachable=await fetch('/sw.js',{cache:'no-store'}).then((r)=>r.ok,()=>false);
if(!reachable){sessionStorage.removeItem(${JSON.stringify(RECOVERY_KEY)});return}
for(const old of await sw.getRegistrations())await old.unregister();
for(const name of await caches.keys())await caches.delete(name);
location.replace(location.pathname+'?_recover=shell-'+Date.now())
},true);
addEventListener('load',()=>{sw.register('/sw.js').then((r)=>{registration=r},()=>{})})})()`
}
