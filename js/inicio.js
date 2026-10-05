/** Direct entry requested for V66. This is navigation, not authentication. */
export async function retireLegacyCache(env=globalThis){
 if(env.caches)try{const keys=await env.caches.keys();await Promise.all(keys.filter(k=>k.startsWith('georisk-sc-')).map(k=>env.caches.delete(k)));}catch(_){}
 for(const kind of ['localStorage','sessionStorage'])try{env[kind]?.removeItem('georisk_sc_user');}catch(_){}
 if(env.navigator?.serviceWorker)env.navigator.serviceWorker.register('./service-worker.js?v=69',{updateViaCache:'none'}).catch(()=>{});
}
export function startPublicAccess({doc=globalThis.document,cleanup=()=>retireLegacyCache(),loadApp=()=>import('./app.js?v=69'),redraw=()=>globalThis.map?.invalidateSize?.(true)}={}){
 const gate=doc.getElementById('georiskGate'),button=doc.getElementById('grStartBtn'),message=doc.getElementById('grMsg'),landing=doc.getElementById('grLanding');
 let task=null,busy=false;
 const lock=()=>{doc.body.classList.remove('gr-map-only','grx-fullscreen');doc.body.classList.add('gr-locked');gate?.classList.remove('is-hidden');doc.dispatchEvent?.(new Event('georisk:exit'));if(doc.fullscreenElement)doc.exitFullscreen?.().catch(()=>{});button?.focus?.();};
 const enter=()=>{doc.body.classList.remove('gr-locked');gate?.classList.add('is-hidden');redraw();};
 lock();
 const start=async()=>{
  if(busy)return;busy=true;button.disabled=true;message.textContent='Cargando GeoRisk…';
  try{
   if(!task)task=Promise.resolve().then(loadApp);
   await task;message.textContent='';enter();return true;
  }catch(_){lock();message.textContent='No se pudo cargar la plataforma. Revisa la conexión y recarga la página.';return false;}
  finally{busy=false;button.disabled=false;}
 };
 button.onclick=start;landing&&(landing.onclick=lock);
 // Cleanup never delays the user's entry or establishes an identity.
 Promise.resolve().then(cleanup).catch(()=>{});
 return {start,lock};
}
