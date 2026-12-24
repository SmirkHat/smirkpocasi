/**
 * Registers /sw.js from the HTML, because PWABuilder looks for the worker before React hydrates.
 *
 * The worker serves the page itself from its cache, so a new version may only take over while the
 * app is in the background: activation deletes the old chunks, and a visible page could still need
 * one. The hidden page then reloads, so the user comes back to the new version.
 */
export function serviceWorkerScript() {
  return `(()=>{const sw=navigator.serviceWorker;if(!sw)return;
let registration,controlled=!!sw.controller,outdated=false;
const update=()=>{if(!document.hidden)return;if(outdated)location.reload();else registration?.waiting?.postMessage({type:'SKIP_WAITING'})};
sw.addEventListener('controllerchange',()=>{outdated=controlled;controlled=true;update()});
document.addEventListener('visibilitychange',update);
addEventListener('load',()=>{sw.register('/sw.js').then((r)=>{registration=r},()=>{})})})()`
}
