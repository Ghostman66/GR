/** Report helpers: bounded waits, stable snapshots and ready cartographic layers. */
export async function reportDeadline(task,milliseconds,fallback=null){
 let timer;
 try{return await Promise.race([Promise.resolve(task).then(value=>value??fallback).catch(()=>fallback),new Promise(resolve=>{timer=setTimeout(()=>resolve(fallback),milliseconds);})]);}
 finally{clearTimeout(timer);}
}
export function reportRouteSnapshot(route){
 if(!route)return null;
 const {capufeTask,localTollsTask,iraTask,effortTask,reportAdminTask,rncEffortTask,reportMapWarmTask,reportMapCaptureTask,reportRoadTask,incidentHits,...data}=route;
 return {...data,tolls:(route.tolls||[]).map(t=>({...t,priceRange:t.priceRange?{...t.priceRange}:null,tariffEvidence:(t.tariffEvidence||[]).map(e=>({...e}))})),tollSummary:route.tollSummary?{...route.tollSummary}:null,effort:route.effort?{...route.effort,rows:route.effort.rows.map(r=>({...r}))}:null};
}
export function waitForLayerTiles(layers,milliseconds=2500){
 return new Promise(resolve=>{
  const loading=layers.filter(layer=>layer?.isLoading?.());let timer;
  const finish=()=>{clearTimeout(timer);for(const layer of loading){layer.off?.('load',check);layer.off?.('tileerror',check);}resolve();};
  const check=()=>{if(loading.every(layer=>!layer.isLoading()))finish();};
  if(!loading.length){resolve();return;}
  for(const layer of loading){layer.on?.('load',check);layer.on?.('tileerror',check);}
  timer=setTimeout(finish,milliseconds);check();
 });
}
export function loadReportImage(src,milliseconds=1800){
 return new Promise((resolve,reject)=>{
  const image=new Image();let timer;
  const finish=(error)=>{clearTimeout(timer);image.onload=null;image.onerror=null;error?reject(error):resolve(image);};
  image.crossOrigin='anonymous';image.referrerPolicy='no-referrer';
  image.onload=()=>finish();image.onerror=()=>finish(new Error('Imagen cartográfica no disponible'));
  timer=setTimeout(()=>{image.src='';finish(new Error('Tiempo de imagen agotado'));},milliseconds);
  image.src=src;
 });
}
function canvasHasPixels(canvas){
 try{const ctx=canvas.getContext('2d');const w=canvas.width,h=canvas.height;if(!w||!h)return false;
  for(const [x,y] of [[.2,.2],[.5,.5],[.8,.8],[.2,.8],[.8,.2]]){if(ctx.getImageData(Math.floor(w*x),Math.floor(h*y),1,1).data[3]>0)return true;}
 }catch(_){return false;}return false;
}
export function visibleMapNodes(mapElement){
 const rect=mapElement.getBoundingClientRect();
 return [...mapElement.querySelectorAll('.leaflet-pane canvas, .leaflet-pane img, .leaflet-pane svg')].map((element,order)=>{
  const r=element.getBoundingClientRect();let opacity=1,z=0,visible=true;
  for(let p=element;p&&p!==mapElement;p=p.parentElement){const style=getComputedStyle(p);if(style.display==='none'||style.visibility==='hidden')visible=false;
   const alpha=Number.parseFloat(style.opacity);if(Number.isFinite(alpha))opacity*=alpha;
   if(z===0&&p.classList?.contains('leaflet-pane')){const value=Number.parseInt(style.zIndex);if(Number.isFinite(value))z=value;}
  }
  const type=element.tagName.toLowerCase(),isTile=element.classList.contains('leaflet-tile');
  const ready=type==='img'?element.complete&&element.naturalWidth>0:type==='canvas'?(isTile?canvasHasPixels(element):element.width>0&&element.height>0):true;
  return {element,order,rect:r,opacity,z,type,isTile,ready,visible};
 }).filter(n=>n.visible&&n.ready&&n.opacity>0&&n.rect.width>2&&n.rect.height>2&&n.rect.right>rect.left&&n.rect.left<rect.right&&n.rect.bottom>rect.top&&n.rect.top<rect.bottom)
 .sort((a,b)=>a.z-b.z||a.order-b.order);
}
export function backgroundCoverage(nodes,rect){
 // A route canvas alone is not a basemap. Count only visible cartographic tiles.
 const tiles=nodes.filter(n=>n.isTile);let covered=0;
 for(let x=0;x<20;x++)for(let y=0;y<12;y++){const px=rect.left+rect.width*(x+.5)/20,py=rect.top+rect.height*(y+.5)/12;if(tiles.some(n=>px>=n.rect.left&&px<n.rect.right&&py>=n.rect.top&&py<n.rect.bottom))covered++;}
 return covered/240;
}
export async function captureReportRaster(mapElement,{crop=null}={}){
 const rect=mapElement.getBoundingClientRect(),nodes=visibleMapNodes(mapElement);
 if(backgroundCoverage(nodes,rect)<.70)throw new Error('Fondo cartográfico incompleto');
 const scale=Math.min(2,2200/Math.max(1,rect.width)),canvas=document.createElement('canvas');canvas.width=Math.round(rect.width*scale);canvas.height=Math.round(rect.height*scale);
 const ctx=canvas.getContext('2d');ctx.scale(scale,scale);ctx.fillStyle='#eef4f8';ctx.fillRect(0,0,rect.width,rect.height);
 for(const n of nodes){
  const x=n.rect.left-rect.left,y=n.rect.top-rect.top;let drawable=n.element;
  if(n.type==='svg'){const xml=new XMLSerializer().serializeToString(n.element);drawable=await loadReportImage('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(xml),700);}
  ctx.globalAlpha=n.opacity;ctx.drawImage(drawable,x,y,n.rect.width,n.rect.height);
 }
 ctx.globalAlpha=1;
 if(!crop)return canvas.toDataURL('image/png');
 const out=document.createElement('canvas');out.width=Math.round(crop.width*scale);out.height=Math.round(crop.height*scale);
 out.getContext('2d').drawImage(canvas,crop.left*scale,crop.top*scale,crop.width*scale,crop.height*scale,0,0,out.width,out.height);
 return out.toDataURL('image/png');
}
