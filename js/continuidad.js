import {EFFORT_CLASSES,DEFAULT_RULES,calculateEfforts,routeAxis,pointAt,sliceRoute,distance} from './esfuerzos.js';
import {queryOverpass} from './servicios.js';
import {urbanAreaFromOSM} from './zonas.js';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const km=m=>(m/1000).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2});
const sourcesCache=new Map();
export function buildOpenRoadQueries(route){
 const axis=routeAxis(route.coords),n=Math.max(2,Math.ceil(axis.total/350)+1),queries=[];
 const pts=Array.from({length:n},(_,i)=>pointAt(axis,axis.total*i/(n-1)));
 for(let offset=0;offset<pts.length-1;offset+=70){
  const part=pts.slice(offset,offset+71),tiles=[];
  for(let j=0;j<part.length-1;j+=6){
   const tile=part.slice(j,j+7),west=Math.min(...tile.map(p=>p[0]))-.002,east=Math.max(...tile.map(p=>p[0]))+.002,south=Math.min(...tile.map(p=>p[1]))-.002,north=Math.max(...tile.map(p=>p[1]))+.002;
   tiles.push({box:`${south},${west},${north},${east}`,point:tile[Math.floor(tile.length/2)]});
  }
  const filters=['["landuse"~"^(residential|commercial|retail)$"]["boundary"!="administrative"]','["place"~"^(city|town|village)$"]["boundary"!="administrative"][!"admin_level"]'];
  // is_in also locates large polygons that entirely enclose the corridor tile.
  const containing='('+tiles.map(t=>`is_in(${t.point[1]},${t.point[0]});`).join('')+')->.cover;';
  const areas=filters.map(f=>`way(pivot.cover)${f};rel(pivot.cover)${f};`+tiles.map(t=>`way${f}(${t.box});rel${f}(${t.box});`).join('')).join('');
  const start=axis.total*offset/(n-1),end=axis.total*Math.min(n-1,offset+70)/(n-1),line=sliceRoute(axis,start,end);
  queries.push('[out:json][timeout:18];'+containing+'(way(around:100,'+line.map(p=>`${p[1].toFixed(6)},${p[0].toFixed(6)}`).join(',')+')["highway"];'+areas+');out body geom;');
 }
 return {queries,sampled:n,spacing:axis.total/(n-1)};
}
export async function fetchOpenRoads(route,{query=queryOverpass}={}){
 const key=JSON.stringify(route.coords),cached=sourcesCache.get(key);if(cached&&Date.now()-cached.at<3600000)return cached.value;
 const plan=buildOpenRoadQueries(route),ways=new Map(),urbanAreas=new Map();let failures=0,invalidUrbanAreas=0;
 for(const statement of plan.queries){
  try{
   const data=await query(statement);
   if(data.remark)failures++;
   for(const element of data.elements||[]){
    if(element.type==='way'&&element.tags?.highway&&element.geometry?.length)ways.set(element.id,element);
    else if(['way','relation'].includes(element.type)&&(element.tags?.landuse||element.tags?.place)){
     const area=urbanAreaFromOSM(element);if(area)urbanAreas.set(element.type+':'+element.id,area);else invalidUrbanAreas++;
    }
   }
  }catch(_){failures++;}
 }
 const value={ways:[...ways.values()],urbanAreas:[...urbanAreas.values()],failures,invalidUrbanAreas,sampled:plan.sampled,spacing:plan.spacing,at:new Date().toISOString()};
 if(!failures){sourcesCache.set(key,{at:Date.now(),value});if(sourcesCache.size>12)sourcesCache.delete(sourcesCache.keys().next().value);}return value;
}
export function createContinuityController(ctx){
 let readyTask=Promise.resolve();
 let generation=0,current=null,routes=[],mode='ira';
 const map=ctx.map,L=ctx.L,effortLayer=L.layerGroup().addTo(map);
 const root=document.createElement('section');root.id='gr60Panel';root.className='gr60-panel';root.hidden=true;
 root.innerHTML=`<header class="gr60-header"><div><small>GEORISK SC · V69</small><h2>Esfuerzos logísticos y comparación de rutas</h2></div><button type="button" id="gr60Close" aria-label="Cerrar panel">×</button></header>
 <div class="gr60-toolbar"><button id="gr60EffortMap">Ver esfuerzos en mapa</button><button id="gr60IRA">Ver IRA</button><button id="gr60Export">Descargar desglose CSV</button></div>
 <div id="gr60Summary" aria-live="polite"></div><div id="gr60Comparison"></div>
 <details class="gr60-method"><summary>Cómo se calcula y qué falta validar</summary>
 <p>GR-EL-1.3: cortes cada 100 m, cambios de paso, extremos de vías y cruces exactos con límites urbanos cartografiados. Urbano comprende el interior de polígonos OSM residenciales, comerciales, de comercios o de asentamientos, o una vialidad con entorno urbano explícito. Se respetan huecos y sectores separados. Las calles excluidas de los polígonos de manzana se consideran urbanas por estimación sólo con áreas construidas a ambos lados, a no más de 35 m por lado; termina al perder ese respaldo bilateral. Los límites municipales, puntos de ciudad, el nombre Calle/Avenida y una zona industrial aislada no delimitan ciudad. Al salir del polígono se termina ese tramo urbano; no se extiende por continuidad.</p>
 <p>Precedencia: superficie explícita no pavimentada → terracería; motorway/motorway_link → autopista; entorno urbano acreditado → urbano; superficie pavimentada → pavimento. Cuota o peaje por sí solos no prueban autopista. Toda la distancia se distribuye entre las siete categorías; los datos faltantes usan estimaciones identificadas, sin crear otra categoría. La continuidad vial requiere el mismo corredor y no transmite urbano ni atributos de una vía OSM distinta.</p>
 <p>Sierra: ventana local de 1 km, desnivel ≥30 m y pendiente neta ≥5%, o pendiente absoluta media ≥3.5% con al menos 40% de la ventana a ≥3%. Se mide subida y bajada. Se exige cobertura de perfil ≥98% y ventana ≥500 m para resultado medido. Con cobertura local ≥80% o resolución limitada se identifica como estimación y se conserva el requisito de desnivel; no se copia el relieve de la ventana vecina. Sin perfil suficiente se usa con sierra como supuesto conservador de planeación. Altitud absoluta e IRA no definen sierra.</p>
 <p>El tramo incluye sus km inicial/final y evidencia, visibles en mapa y CSV. La cartografía OSM puede estar incompleta: sus límites son una referencia, no una delimitación urbana oficial ni inspección en campo. RNC complementa superficie sólo con alta confianza y nombre coincidente de la vía localizada. Las rutas OSRM usan perfil automóvil; validar NOM-012, accesos y restricciones de carga.</p></details>
 `;
 document.body.append(root);
 const opener=document.createElement('button');opener.id='gr60Open';opener.className='gr60-open';opener.textContent='Esfuerzos · comparar rutas';opener.onclick=()=>{root.hidden=!root.hidden;render();};
 document.getElementById('routeResult')?.insertAdjacentElement('afterend',opener);
 const el=id=>root.querySelector('#'+id);
 el('gr60Close').onclick=()=>root.hidden=true;
 function paint(){
  effortLayer.clearLayers();if(mode!=='effort'||!current?.effort)return;
  for(const run of current.effort.runs){const meta=EFFORT_CLASSES.find(c=>c.id===run.id),points=sliceRoute(current.effort.axis,run.geometryStart,run.geometryEnd).map(p=>[p[1],p[0]]);
   L.polyline(points,{color:meta.color,weight:8,opacity:.96}).addTo(effortLayer).bindPopup(`<b>${esc(meta.label)}</b><br>${esc(run.name)}<br>Km ${km(run.startMeters)}–${km(run.endMeters)} · ${km(run.meters)} km<br>${esc(run.reason)}<br>${Number.isFinite(run.relief.meanAbsGrade)?`Altitud ventana ${Math.round(run.relief.low)}–${Math.round(run.relief.high)} m · pendiente media absoluta ${run.relief.meanAbsGrade.toFixed(1)}%`:run.road.base==='urbano'?'Entorno urbano cartografiado':esc(run.relief.reason)}<br><a target="_blank" rel="noopener" href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${run.point[1]},${run.point[0]}">Street View</a> · <a target="_blank" rel="noopener" href="https://www.google.com/maps/@?api=1&map_action=map&center=${run.point[1]},${run.point[0]}&zoom=16&basemap=satellite">Satélite</a>`);
  }
 }
 function render(){
  const effort=current?.effort;
  el('gr60Summary').innerHTML=!current?'<p>Calcula una ruta para obtener el esfuerzo logístico y comparar alternativas.</p>':`<p><b>Ruta seleccionada: ${esc(current.label)}</b>${effort?` · ${effort.version}`:' · Análisis de esfuerzo pendiente'}</p>`;
  el('gr60EffortMap').disabled=!effort;el('gr60Export').disabled=!effort;
  el('gr60Comparison').innerHTML=routes.length?`<h3>Comparación de esfuerzos · ${routes.length} de hasta 3 rutas</h3>${compositionCards(routes,current)}<p class="gr60-note">Cada celda de esfuerzo muestra kilómetros y porcentaje del recorrido. ${routes.length<3?'Sólo hay estas alternativas diferenciadas en la búsqueda actual.':''}</p><div class="gr60-table-scroll">${comparisonTable(routes,current,ctx.tollText,true)}</div>${effort?`<p class="gr60-note">${current.openRoads?.failures?'Consulta OSM parcial o no disponible. ':''}${km(effort.estimatedMeters||0)} km con clasificación estimada en la ruta seleccionada. Las siete categorías suman el recorrido completo. * Incluye estimación vial o de relieve.</p><details><summary>Tramos y evidencia de la ruta seleccionada · ${effort.runs.length}</summary><div class="gr60-runs">${effort.runs.map((r,i)=>`<button data-run="${i}"><b>${km(r.startMeters)}–${km(r.endMeters)} km</b> · ${esc(EFFORT_CLASSES.find(c=>c.id===r.id).label)}<small>${esc(r.name)} · ${esc(r.reason)}</small></button>`).join('')}</div></details>`:''}`:'';
  root.querySelectorAll('[data-route]').forEach(b=>b.onclick=()=>ctx.selectRoute(Number(b.dataset.route)));
  root.querySelectorAll('[data-effort]').forEach(b=>b.onclick=()=>{if(effort)focusRuns(effort.runs.filter(r=>r.id===b.dataset.effort));});
  root.querySelectorAll('[data-run]').forEach(b=>b.onclick=()=>focusRuns([effort.runs[Number(b.dataset.run)]]));
 }
 function focusRuns(runs){mode='effort';paint();const points=runs.flatMap(r=>sliceRoute(current.effort.axis,r.geometryStart,r.geometryEnd).map(p=>[p[1],p[0]]));if(points.length)map.fitBounds(L.latLngBounds(points),{padding:[70,70]});root.hidden=true;}
 el('gr60EffortMap').onclick=()=>{mode='effort';paint();root.hidden=true;};el('gr60IRA').onclick=()=>{mode='ira';effortLayer.clearLayers();root.hidden=true;};
 el('gr60Export').onclick=()=>{
  const e=current.effort,quote=x=>'"'+String(x??'').replace(/"/g,'""')+'"';
  const rows=[['Método',e.version],['Generado',e.generatedAt],['Ruta',current.label],['Total km',e.total/1000],[],['Esfuerzo','km','Participación %','km estimados'],...e.rows.map(r=>[r.label,r.meters/1000,r.share,(r.estimatedMeters||0)/1000]),[],['Desde km','Hasta km','km','Esfuerzo','Vialidad','OSM ID','Sierra','Pendiente absoluta media %','Desnivel ventana m','Motivo','Polígono urbano OSM','Zona urbana','Clasificación estimada','Supuesto de planeación'],...e.runs.map(r=>[r.startMeters/1000,r.endMeters/1000,r.meters/1000,r.id,r.name,r.osmId,r.road.base==='urbano'?'No aplica (urbano)':r.relief.sierra?'Sí':'No',r.relief.meanAbsGrade??'',r.relief.range??'',r.reason,r.urbanAreaId??'',r.urbanAreaName||'',r.estimated?'Sí':'No',r.assumed?'Sí':'No'])];
  const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='GeoRisk_Esfuerzos_'+current.id+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 return {
  begin(list){generation++;routes=list;current=list[0]||null;mode='ira';effortLayer.clearLayers();for(const r of routes)if(!r.effort)r.effort=calculateEfforts(r,r.iraAnalysis,r.openRoads?.ways||[]);render();const gen=generation;
   // One analysis at a time, reusing shared elevation tasks for the selected route.
   readyTask=(async()=>{for(const route of list){
    if(gen!==generation)break;
    if(!route.effortTask)route.effortTask=(async()=>{
     const rncTask=Promise.resolve(ctx.rnc?.(route)).catch(e=>{route.rncError=e.message;});
     const analysisTask=ctx.analysis(route).catch(e=>{route.elevationError=e.message;return null;});
     const sourceTask=fetchOpenRoads(route);
     await rncTask;
     route.effort=calculateEfforts(route,route.iraAnalysis,route.openRoads?.ways||[]);if(gen===generation){render();ctx.changed?.();}
     const analysis=await analysisTask;
     route.iraAnalysis=analysis;route.effort=calculateEfforts(route,analysis,route.openRoads?.ways||[]);
     if(gen===generation){render();ctx.changed?.();}
     const source=await sourceTask;
     route.openRoads=source;route.effort=calculateEfforts(route,analysis,source.ways);
     return source;
    })().catch(e=>{route.effortError=e.message;route.effort=calculateEfforts(route,route.iraAnalysis,[]);return {ways:[]};});
    const source=await route.effortTask;
    if(gen!==generation)break;
    render();paint();ctx.changed?.();
   }})();
   return readyTask;
  },
  ready(){return readyTask;},
  select(route){current=route;effortLayer.clearLayers();mode='ira';render();},
  refresh(list){routes=list;render();},
  clear(){generation++;routes=[];current=null;effortLayer.clearLayers();root.hidden=true;render();},
  report(route,list=routes,notice=''){return effortComparisonReportHTML(list.length?list:route?[route]:[],route,ctx.tollText,notice);},
  snapshot(){return {mode};},
  dispose(){root.remove();opener.remove();map.removeLayer?.(effortLayer);}
 };
}

const effortValue=(route,id)=>{
 const row=route.effort?.rows.find(r=>r.id===id);
 return row?`${km(row.meters)} km · ${row.share.toFixed(1)}%${row.estimatedMeters?' *':''}`:'Pendiente';
};
function compositionCards(routes,selected){
 return `<div class="gr63-composition" style="--routes:${Math.min(3,routes.length)}">${routes.map((route,i)=>{
  const e=route.effort;
  return `<article class="gr63-route-card ${route.id===selected?.id?'gr63-selected':''}"><b>R${i+1} · ${esc(route.label)}${route.id===selected?.id?' · Seleccionada':''}</b>${e?`<small>${km(e.total)} km · Categorizado ${e.coverage.toFixed(1)}%</small><small>Estimado: ${km(e.estimatedMeters||0)} km · ${e.total?((e.estimatedMeters||0)/e.total*100).toFixed(1):'0.0'}%</small><div class="gr60-bar" aria-label="Composición de R${i+1}">${e.rows.filter(r=>r.meters>0).map(r=>`<span style="width:${r.share}%;background:${r.color}" title="${esc(r.label)}: ${km(r.meters)} km · ${r.share.toFixed(1)}%">${r.share>=10?`<b>${r.share.toFixed(1)}%</b>`:''}</span>`).join('')}</div><div class="gr63-legend">${e.rows.map(r=>`<div><i style="background:${r.color}"></i><span>${esc(r.label)}${r.estimatedMeters?' *':''}<strong>${km(r.meters)} km · ${r.share.toFixed(1)}%</strong></span></div>`).join('')}</div>${e.rows.find(r=>r.id==='urbano')?.meters===0?'<small class="gr63-urban-note">Urbano: sin tramos acreditados en la consulta disponible. El valor 0 no confirma que todo el recorrido sea rural.</small>':''}`:'<p>Análisis de esfuerzo pendiente</p>'}</article>`;
 }).join('')}</div>`;
}
function comparisonTable(routes,selected,tollText,interactive=false){
 const row=(label,values)=>`<tr><td>${label}</td>${values.map(v=>`<td>${v}</td>`).join('')}</tr>`;
 const nominal=routes.map(r=>esc(r.nomEval?.status==='NO'?'Configuración incompatible':r.vialAudit?.status==='NO_RECOMENDADA'?'No recomendada: validar restricciones':'Validación oficial pendiente'));
 return `<table class="${interactive?'gr60-table':'detail-table gr63-table'}"><thead><tr><th>Indicador / esfuerzo</th>${routes.map((r,i)=>`<th>${interactive?`<button data-route="${i}" ${r.id===selected?.id?'aria-current="true"':''}>R${i+1}${r.id===selected?.id?' · Seleccionada':''}</button>`:`R${i+1} · ${esc(r.label)}${r.id===selected?.id?' · Seleccionada':''}`}</th>`).join('')}</tr></thead><tbody>${row('Distancia (km)',routes.map(r=>km(r.distance)))}${row('Tiempo estimado, sin tráfico en vivo',routes.map(r=>`${Math.round(r.duration/60)} min`))}${row('Peajes',routes.map(r=>esc(tollText(r))))}${row('IRA 3–5 (km con datos)',routes.map(r=>r.iraAnalysis?km((r.iraAnalysis.stats||[]).filter(x=>x.id>=3).reduce((a,x)=>a+x.meters,0)):'Pendiente'))}${row('NOM-012 / vialidad',nominal)}${EFFORT_CLASSES.map(c=>row(`<i style="background:${c.color}" class="gr63-swatch"></i>${esc(c.label)}`,routes.map(r=>effortValue(r,c.id)))).join('')}</tbody></table>`;
}
export function effortComparisonReportHTML(routes,selected,tollText=()=> 'Pendiente',notice=''){
 return `<section class="page2 gr63-effort-report"><style>
 .gr63-composition{display:grid;grid-template-columns:repeat(var(--routes),minmax(0,1fr));gap:10px;margin:12px 0;break-inside:avoid}.gr63-route-card{padding:10px;background:#fff;border:1px solid #d6e2ec;border-radius:9px;font-size:11px;break-inside:avoid}.gr63-route-card>small{display:block;font-size:9px;margin-top:4px;color:#567089}.gr63-selected{border:2px solid #0000b3}.gr60-bar{display:flex;height:24px;overflow:hidden;border-radius:6px;margin:9px 0}.gr60-bar>span{display:grid;place-items:center;min-width:0;color:#fff;text-shadow:0 1px 3px #000;font-size:9px;print-color-adjust:exact}.gr63-legend{display:grid;grid-template-columns:1fr 1fr;gap:7px;font-size:8px}.gr63-legend>div{display:flex;gap:4px;align-items:flex-start}.gr63-legend i,.gr63-swatch{display:inline-block;width:9px;height:9px;min-width:9px;margin-top:1px;border-radius:2px;print-color-adjust:exact}.gr63-swatch{margin-right:6px}.gr63-legend strong{display:block;font-size:9px;margin-top:2px}.gr63-table{font-size:9px}.gr63-table th,.gr63-table td{padding:6px}.gr63-effort-report h2{font-size:22px;margin:12px 0 6px}.gr63-effort-report>p{font-size:10px}.gr63-effort-report .p2-note{font-size:8px}
 </style><header class="p2-header"><div><b>GeoRisk <span>SC</span></b><small>Comparativo de esfuerzos logísticos</small></div></header><h2>Esfuerzos logísticos y comparación de rutas</h2><p>${routes.length} rutas diferenciadas disponibles · Cada esfuerzo se expresa en km y porcentaje del recorrido.</p>${routes.length?compositionCards(routes,selected)+comparisonTable(routes,selected,tollText):'<p>Análisis de esfuerzo pendiente</p>'}<p class="p2-note">Las siete categorías suman el 100% del recorrido. * Incluye estimación vial o de relieve. Estimaciones cartográficas ajustadas a la distancia del motor. ${routes.filter(r=>r.effort).map((r,i)=>`R${routes.indexOf(r)+1}: ${km(r.effort.estimatedMeters||0)} km con clasificación estimada (${esc(r.effort.version)}).`).join(' ')} Urbano termina en el límite del polígono cartografiado; se respetan huecos y secciones separadas. Los nombres de calles y los límites municipales no acreditan ciudad. Sierra usa pendiente y desnivel sostenidos en la ventana local; sin perfil suficiente se usa con sierra como supuesto conservador para planeación. El respaldo nominal no confirma superficie ni entorno mediante ubicación. OSRM usa perfil automóvil. Validar clasificación oficial NOM-012, PBV, dimensiones, accesos y restricciones para carga.</p>${notice?`<p class="p2-note">${esc(notice)}</p>`:''}</section>`;
}
export function effortReportHTML(route,notice=''){return effortComparisonReportHTML(route?[route]:[],route,()=> 'Pendiente',notice);}

/** Bounded searches for other real OSRM corridors. No straight-line routes. */
export async function seekAlternateCorridors(initial,origin,destination,{diverseRoutes,hasRouteBacktrack,fetchRoute}){
 let out=diverseRoutes(initial);if(out.length>=3||!out.length)return out;
 const base=out[0],axis=routeAxis(base.coords);if(axis.total<3000)return out;
 const mid=pointAt(axis,axis.total*.5),before=pointAt(axis,axis.total*.45),after=pointAt(axis,axis.total*.55);
 const dx=(after[0]-before[0])*Math.cos(mid[1]*Math.PI/180),dy=after[1]-before[1],norm=Math.hypot(dx,dy)||1;
 const offset=Math.max(1500,Math.min(8000,axis.total*.08));
 for(const sign of [1,-1,2,-2]){
  if(out.length===3)break;
  const p=[mid[0]-dy/norm*offset*sign/(111195*Math.cos(mid[1]*Math.PI/180)),mid[1]+dx/norm*offset*sign/111195];
  try{const candidates=await fetchRoute(origin,destination,p);
   for(const r of candidates){
    if(r.distance>base.distance*1.65||hasRouteBacktrack(r))continue;
    if(distance(r.coords[0],[origin.lng,origin.lat])>200||distance(r.coords.at(-1),[destination.lng,destination.lat])>200)continue;
    out=diverseRoutes([...out,r]);if(out.length===3)break;
   }
  }catch(_){/* Service unavailable: retain available alternatives. */}
 }
 return out;
}
