/** Public read-only services; use the included local server when available. */
let localProxy = typeof location !== 'undefined' && ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
export const OVERPASS_ENDPOINTS=['https://overpass.private.coffee/api/interpreter','https://overpass-api.de/api/interpreter'];
export async function queryOverpass(query){
 const body='data='+encodeURIComponent(query);
 const endpoints=localProxy?['./api/overpass',...OVERPASS_ENDPOINTS]:OVERPASS_ENDPOINTS;
 let error;
 for(const endpoint of endpoints){
  try{
   const response=await fetch(endpoint,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body,signal:AbortSignal.timeout(endpoint==='./api/overpass'?48000:23000)});
   if(endpoint==='./api/overpass'&&[404,405,501].includes(response.status)){localProxy=false;continue;}
   if(!response.ok)throw new Error('Consulta vial HTTP '+response.status);
   const data=await response.json();
   if(!Array.isArray(data.elements)||data.remark)throw new Error(data.remark||'Respuesta vial incompleta');
   return data;
  }catch(e){error=e; if(endpoint==='./api/overpass'&&localProxy)break;}
 }
 throw error||new Error('Consulta vial no disponible');
}
