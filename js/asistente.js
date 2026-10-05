/** Asistente de archivos: lectura local, validación y distancias OSRM por carretera. */
const clean=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function coordinate(lat,lng){
 const number=v=>typeof v==='number'?v:Number(String(v??'').trim().replace(',','.'));
 if(String(lat??'').trim()===''||String(lng??'').trim()==='')return null;
 const a=number(lat),b=number(lng);return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a)<=90&&Math.abs(b)<=180?{lat:a,lng:b}:null;
}
export function parseCoordinatePair(value){
 if(Array.isArray(value))return coordinate(value[0],value[1]);
 const text=String(value??'').trim().replace(/^\[|\]$/g,'');
 // Con coma decimal, separa latitud y longitud mediante punto y coma.
 const parts=text.includes(';')?text.split(';'):text.split(/\s*,\s*|\s+/);
 return parts.length===2?coordinate(parts[0],parts[1]):null;
}

export function extractPhotoPlaces(text){
 const lines=String(text||'').replace(/[−–]/g,'-').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 const pairIn=s=>{
  const matches=[...s.matchAll(/(-?\d{1,3}[.,]\d{2,})\s*[,;\s]\s*(-?\d{1,3}[.,]\d{2,})/g)];
  return matches.map(m=>coordinate(m[1],m[2])).find(Boolean)||null;
 };
 const labels=/\b(origen|origin|salida|desde|destino|destination|llegada|hasta)\b\s*[:=\-]?/gi;
 const content=lines.join('\n'),markers=[...content.matchAll(labels)];
 let origin='',destination='';
 for(let i=0;i<markers.length;i++){
  const m=markers[i],value=content.slice(m.index+m[0].length,markers[i+1]?.index??content.length).trim();
  const point=pairIn(value),place=point?`${point.lat},${point.lng}`:value.split('\n').slice(0,3).join(', ').replace(/^[,/:|\s]+|[,/:|\s]+$/g,'');
  if(/^(origen|origin|salida|desde)$/i.test(m[1]))origin=place;else destination=place;
 }
 if(!origin&&!destination){
  const arrow=lines.map(line=>line.match(/^(.+?)\s*(?:→|->|=>)\s*(.+)$/)).find(Boolean);
  if(arrow){origin=arrow[1].trim();destination=arrow[2].trim();}
 }
 if(!origin||!destination){
  const points=lines.map(pairIn).filter(Boolean);
  if(points.length===2){origin||=`${points[0].lat},${points[0].lng}`;destination||=`${points[1].lat},${points[1].lng}`;}
 }
 return {origin,destination,text:content};
}

let ocrLibraryTask=null;
function loadOCR(){
 if(globalThis.Tesseract)return Promise.resolve(globalThis.Tesseract);
 if(!ocrLibraryTask)ocrLibraryTask=new Promise((resolve,reject)=>{
  const script=document.createElement('script'),timer=setTimeout(()=>{script.remove();ocrLibraryTask=null;reject(Error('No se pudo cargar el lector de fotos. Recarga e intenta nuevamente.'));},15000);
  script.src=new URL('../assets/vendor/ocr/tesseract.min.js',import.meta.url).href;
  script.onload=()=>{clearTimeout(timer);if(globalThis.Tesseract)resolve(globalThis.Tesseract);else{ocrLibraryTask=null;reject(Error('Lector de fotos no disponible.'));}};
  script.onerror=()=>{clearTimeout(timer);ocrLibraryTask=null;reject(Error('No se pudo cargar el lector de fotos.'));};document.head.append(script);
 });return ocrLibraryTask;
}
export async function recognizePhoto(file,{signal,onProgress=()=>{}}={}){
 if(!/\.(png|jpe?g|webp)$/i.test(file?.name||''))throw Error('Usa una foto PNG, JPG o WEBP.');
 if(file.size>10*1024*1024)throw Error('La foto debe pesar hasta 10 MB.');
 if(signal?.aborted)throw new DOMException('Cancelado','AbortError');
 let worker=null,bitmap=null,timer=null,abort=null,stopped=false;
 const interrupted=new Promise((_,reject)=>{
  abort=()=>{stopped=true;worker?.terminate().catch(()=>{});reject(new DOMException('Cancelado','AbortError'));};
  signal?.addEventListener('abort',abort,{once:true});
  timer=setTimeout(()=>{stopped=true;worker?.terminate().catch(()=>{});reject(Error('La lectura de la foto excedió el tiempo disponible. Prueba una imagen más clara o recortada.'));},90000);
 });
 try{
  const task=(async()=>{
   bitmap=await createImageBitmap(file);if(stopped){bitmap.close();bitmap=null;throw new DOMException('Cancelado','AbortError');}if(bitmap.width*bitmap.height>40000000)throw Error('La imagen es demasiado grande. Usa una foto de hasta 40 megapíxeles.');
   const canvas=document.createElement('canvas'),scale=Math.min(1,3200/Math.max(bitmap.width,bitmap.height));canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
   const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();bitmap=null;
   const Tesseract=await loadOCR(),path=new URL('../assets/vendor/ocr/',import.meta.url).href;if(stopped)throw new DOMException('Cancelado','AbortError');
   const created=await Tesseract.createWorker('eng',1,{workerPath:path+'worker.min.js',corePath:path,langPath:path,workerBlobURL:false,logger:m=>onProgress(m.status==='recognizing text'?Math.round(m.progress*100):null)});
   worker=created;if(stopped||signal?.aborted){await worker.terminate();worker=null;throw new DOMException('Cancelado','AbortError');}
   await worker.setParameters({tessedit_pageseg_mode:'3'});
   const {data}=await worker.recognize(canvas);return {text:data.text,confidence:data.confidence};
  })();
  return await Promise.race([task,interrupted]);
 }finally{stopped=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);bitmap?.close();if(worker)await worker.terminate().catch(()=>{});}
}
export function parseCsv(text){
 const first=text.replace(/^\uFEFF/,'').split(/\r?\n/)[0];
 const count=separator=>{let n=0,quoted=false;for(let i=0;i<first.length;i++){if(first[i]==='"'){if(quoted&&first[i+1]==='"')i++;else quoted=!quoted;}else if(!quoted&&first[i]===separator)n++;}return n;};
 const delimiter=[';',',','\t'].sort((a,b)=>count(b)-count(a))[0];
 const rows=[];let row=[],value='',quoted=false;
 text=text.replace(/^\uFEFF/,'');
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==='"'){if(quoted&&text[i+1]==='"'){value+='"';i++;}else if(quoted||value==='')quoted=!quoted;else value+=c;}
  else if(c===delimiter&&!quoted){row.push(value);value='';}
  else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(value);rows.push(row);row=[];value='';}
  else value+=c;
 }
 if(quoted)throw Error('El CSV tiene una celda con comillas sin cerrar.');
 row.push(value);if(row.some(v=>v.trim()))rows.push(row);return rows;
}
let zipTask;
async function zipLibrary(){
 if(globalThis.JSZip)return globalThis.JSZip;
 if(!zipTask)zipTask=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src=new URL('../assets/vendor/jszip.min.js',import.meta.url).href;
  script.onload=()=>globalThis.JSZip?resolve(globalThis.JSZip):reject(Error('No se pudo abrir Excel.'));script.onerror=()=>{zipTask=null;script.remove();reject(Error('No se pudo cargar el lector Excel.'));};document.head.appendChild(script);
 });return zipTask;
}
function checkZipSize(buffer){
 const view=new DataView(buffer);let end=-1;
 for(let i=buffer.byteLength-22;i>=Math.max(0,buffer.byteLength-65558);i--)if(view.getUint32(i,true)===0x06054b50){end=i;break;}
 if(end<0)throw Error('El archivo no es un Excel XLSX válido.');
 const count=view.getUint16(end+10,true),offset=view.getUint32(end+16,true);
 if(count>500||offset===0xffffffff||view.getUint16(end+4,true)!==0)throw Error('El Excel es demasiado complejo. Usa una copia sólo con las hojas de coordenadas.');
 let cursor=offset,total=0;
 for(let i=0;i<count;i++){
  if(cursor+46>buffer.byteLength||view.getUint32(cursor,true)!==0x02014b50)throw Error('Excel incompleto.');
  total+=view.getUint32(cursor+24,true);if(total>40*1024*1024)throw Error('El Excel descomprimido supera 40 MB. Reduce filas e imágenes.');
  cursor+=46+view.getUint16(cursor+28,true)+view.getUint16(cursor+30,true)+view.getUint16(cursor+32,true);
 }
}
const xml=text=>{const doc=new DOMParser().parseFromString(text,'application/xml');if(doc.getElementsByTagName('parsererror').length)throw Error('El Excel contiene XML inválido.');return doc;};
const elements=(node,name)=>[...node.getElementsByTagNameNS('*',name)];
const cellColumn=ref=>{let n=0;for(const c of (ref.match(/^[A-Z]+/i)?.[0]||'A').toUpperCase())n=n*26+c.charCodeAt(0)-64;return n-1;};
export async function readWorkbook(file){
 if(file.size>20*1024*1024)throw Error('Máximo 20 MB por archivo.');
 if(/\.csv$/i.test(file.name)){const rows=parseCsv(await file.text());if(rows.length>5001||rows.some(r=>r.length>251))throw Error('Máximo 5,000 filas de datos y 251 columnas.');return [{name:'Datos',rows}];}
 if(!/\.xlsx$/i.test(file.name))throw Error('Usa Excel .xlsx o CSV. Para un .xls antiguo, guarda una copia como .xlsx.');
 const buffer=await file.arrayBuffer();checkZipSize(buffer);
 const JSZip=await zipLibrary(),zip=await JSZip.loadAsync(buffer);
 const part=async name=>{const entry=zip.file(name);if(!entry)throw Error('Falta una parte del Excel: '+name);return xml(await entry.async('string'));};
 const book=await part('xl/workbook.xml'),rels=await part('xl/_rels/workbook.xml.rels');
 const targets=new Map(elements(rels,'Relationship').map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]));
 const shared=zip.file('xl/sharedStrings.xml')?elements(await part('xl/sharedStrings.xml'),'si').map(si=>elements(si,'t').map(t=>t.textContent).join('')):[];
 const result=[];
 for(const sheet of elements(book,'sheet')){
  const id=sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
  const target=targets.get(id);if(!target)continue;
  const path=new URL(target,'https://local.invalid/xl/').pathname.slice(1),doc=await part(path),rows=[];
  for(const r of elements(doc,'row')){
   const row=[];
   for(const c of elements(r,'c')){
    const index=cellColumn(c.getAttribute('r')||'A');if(index>250)throw Error('Máximo 251 columnas por hoja.');
    const value=elements(c,'v')[0]?.textContent??'',type=c.getAttribute('t');
    row[index]=type==='s'?(shared[Number(value)]??''):type==='inlineStr'?elements(c,'t').map(t=>t.textContent).join(''):value;
   }
   const number=Number(r.getAttribute('r'))||rows.length+1;if(number>5001)throw Error('Máximo 5,000 filas de datos por hoja.');
   rows[number-1]=row;
  }
  result.push({name:sheet.getAttribute('name')||'Hoja',rows:Array.from({length:rows.length},(_,i)=>rows[i]||[])});
 }
 if(!result.length)throw Error('El archivo no contiene hojas legibles.');return result;
}
export function pointFromRow(row,latIndex,lngIndex){
 if(latIndex<0)return null;
 return lngIndex<0||lngIndex===latIndex?parseCoordinatePair(row[latIndex]):coordinate(row[latIndex],row[lngIndex]);
}
export function buildJobs(rows,mapping,{mode='pairs',origins=[],rowOffset=2}={}){
 const jobs=[];
 rows.forEach((row,index)=>{
  if(!row.some(v=>String(v??'').trim()))return;
  const destination=pointFromRow(row,mapping.dlat,mapping.dlng);
  const name=mapping.name>=0?String(row[mapping.name]||`Destino ${index+1}`):`Destino ${index+1}`;
  const choices=mode==='matrix'?origins:[{name:mapping.oname>=0?String(row[mapping.oname]||`Origen ${index+1}`):`Origen ${index+1}`,...pointFromRow(row,mapping.olat,mapping.olng)}];
  for(const origin of choices)jobs.push({row:index+rowOffset,origin,destination:destination?{name,...destination}:{name},status:coordinate(origin.lat,origin.lng)&&destination?'Pendiente':'Coordenadas inválidas',km:null,minutes:null});
 });return jobs;
}
export async function routeDistance(origin,destination,{signal,fetcher=globalThis.fetch}={}){
 if(!coordinate(origin.lat,origin.lng)||!coordinate(destination.lat,destination.lng))throw Error('Coordenadas inválidas');
 const controller=new AbortController(),cancel=()=>controller.abort();signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)controller.abort();
 const timer=setTimeout(()=>controller.abort(),18000);
 try{
  const url=`https://router.project-osrm.org/route/v1/driving/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?overview=false&alternatives=false&steps=false`;
  const response=await fetcher(url,{signal:controller.signal});if(!response.ok)throw Error('Servicio de rutas no disponible');
  const json=await response.json(),route=json.routes?.[0];
  if(json.code!=='Ok'||!route||!Number.isFinite(route.distance)||!Number.isFinite(route.duration)||route.distance<0||route.duration<0)throw Error('No se encontró una ruta por carretera');
  // Rechazar un ajuste a la carretera mayor de 5 km, en vez de ocultar el desplazamiento.
  if(json.waypoints?.some(w=>Number(w.distance)>5000))throw Error('Coordenada a más de 5 km de la red enrutable');
  return {km:route.distance/1000,minutes:route.duration/60,source:'OSRM · perfil automóvil',checkedAt:new Date().toISOString()};
 }catch(e){if(signal?.aborted)throw Error('Cancelado');if(controller.signal.aborted)throw Error('Tiempo de consulta agotado');throw e;}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}
export async function runJobs(jobs,{signal,lookup=routeDistance,onProgress=()=>{},pause=1100}={}){
 const cache=new Map();let completed=0;
 for(const job of jobs){
  if(signal?.aborted)break;
  if(job.status!=='Coordenadas inválidas'){
   job.status='Calculando';onProgress(jobs,completed);
   const key=JSON.stringify([job.origin.lat,job.origin.lng,job.destination.lat,job.destination.lng]);
   try{let answer=cache.get(key);if(!answer){answer=await lookup(job.origin,job.destination,{signal});cache.set(key,answer);}Object.assign(job,answer,{status:'Calculado'});}
   catch(e){job.status=e.message||'Error de consulta';}
   if(pause&&!signal?.aborted&&job!==jobs.at(-1))await new Promise(resolve=>{const done=()=>{clearTimeout(timer);signal?.removeEventListener('abort',done);resolve();};const timer=setTimeout(done,pause);signal?.addEventListener('abort',done,{once:true});});
  }
  completed++;onProgress(jobs,completed);
 }
 for(const job of jobs)if(job.status==='Pendiente'||job.status==='Calculando')job.status='Cancelado';
 onProgress(jobs,completed);return jobs;
}
function summary(jobs){const done=jobs.filter(j=>j.status==='Calculado');return {done,km:done.reduce((s,j)=>s+j.km,0),minutes:done.reduce((s,j)=>s+j.minutes,0),average:done.length?done.reduce((s,j)=>s+j.km,0)/done.length:null};}
function matrixRows(jobs){
 const origins=[...new Set(jobs.map(j=>j.origin.name))],destinations=new Map();
  for(const j of jobs){const key=JSON.stringify([j.row,j.destination.name,j.destination.lat,j.destination.lng]);if(!destinations.has(key))destinations.set(key,{name:j.destination.name,point:j.destination,values:new Map()});destinations.get(key).values.set(j.origin.name,j);}
 if(![...destinations.values()].some(d=>d.values.size>1))return [['Destino','Latitud','Longitud','Origen evaluado','Distancia km','Estado'],...[...destinations.values()].map(d=>{const j=[...d.values.values()][0];return [d.name,d.point.lat??'',d.point.lng??'',j.origin.name,j.status==='Calculado'?Number(j.km.toFixed(2)):'',j.status];})];
 return [['Destino','Latitud','Longitud',...origins,'Origen más cercano','Menor distancia km'],...[...destinations.values()].map(d=>{
  const valid=[...d.values.values()].filter(j=>j.status==='Calculado').sort((a,b)=>a.km-b.km);
  return [d.name,d.point.lat??'',d.point.lng??'',...origins.map(o=>{const j=d.values.get(o);return j?.status==='Calculado'?Number(j.km.toFixed(2)):j?.status||'Sin cálculo';}),valid[0]?.origin.name||'',valid.length?Number(valid[0].km.toFixed(2)):''];
 })];
}
export function reportSheets(jobs){
 const s=summary(jobs),date=new Date().toLocaleString('es-MX');
 return [{name:'Resumen',rows:[['CEMEX · GeoRisk SC','Reporte de distancias'],['Generado',date],['Pares totales',jobs.length],['Pares calculados',s.done.length],['Sin cálculo',jobs.length-s.done.length],['Distancia promedio km',s.average===null?'':Number(s.average.toFixed(2))],['Suma de distancias de pares km',Number(s.km.toFixed(2))],['Método','OSRM · conducción · distancia por carretera'],['Alcance','No valida NOM-012, capacidad de carga, tránsito ni peajes. La suma de pares no representa un itinerario único.']]},
 {name:'Distancias',rows:[['Fila','Origen','Latitud origen','Longitud origen','Destino','Latitud destino','Longitud destino','Distancia km','Duración min','Estado','Fuente','Consulta UTC'],...jobs.map(j=>[j.row,j.origin.name,j.origin.lat??'',j.origin.lng??'',j.destination.name,j.destination.lat??'',j.destination.lng??'',j.km===null?'':Number(j.km.toFixed(2)),j.minutes===null?'':Number(j.minutes.toFixed(1)),j.status,j.source||'',j.checkedAt||''])]},
 {name:'Matriz',rows:matrixRows(jobs)}];
}
const columnName=index=>{let s='';for(let n=index+1;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
export async function workbookBlob(sheets){
 const JSZip=await zipLibrary(),zip=new JSZip(),ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 zip.file('[Content_Types].xml',`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
 zip.file('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
 zip.file('xl/workbook.xml',`<workbook xmlns="${ns}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((sheet,i)=>`<sheet name="${escape(sheet.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`);
 zip.file('xl/_rels/workbook.xml.rels',`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
 zip.file('xl/styles.xml',`<styleSheet xmlns="${ns}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0000B3"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1"/></xf><xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
 sheets.forEach((sheet,i)=>{
  const cols=Math.max(...sheet.rows.map(r=>r.length),1),end=columnName(cols-1)+sheet.rows.length;
  const data=sheet.rows.map((row,r)=>`<row r="${r+1}"${r===0?' ht="30" customHeight="1"':''}>${row.map((value,c)=>{const number=typeof value==='number'&&Number.isFinite(value),style=r===0?1:number?2:0;return number?`<c r="${columnName(c)}${r+1}" s="${style}"><v>${value}</v></c>`:`<c r="${columnName(c)}${r+1}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escape(value).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'')}</t></is></c>`;}).join('')}</row>`).join('');
  zip.file(`xl/worksheets/sheet${i+1}.xml`,`<worksheet xmlns="${ns}"><dimension ref="A1:${end}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${Array.from({length:cols},(_,c)=>`<col min="${c+1}" max="${c+1}" width="${c===0?26:22}" customWidth="1"/>`).join('')}</cols><sheetData>${data}</sheetData><autoFilter ref="A1:${end}"/><pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/><pageSetup orientation="landscape" paperSize="1" fitToWidth="1" fitToHeight="0"/></worksheet>`);
 });return zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
export function createAssistant({sites=[],onRoute=()=>{},resolvePlace=async()=>{throw Error('Búsqueda de ubicaciones no disponible.');}}={}){
 const modal=document.createElement('div');modal.id='grAssistant';modal.className='grx-tool-modal';modal.setAttribute('aria-hidden','true');
 modal.innerHTML=`<section class="grx-tool-card gr-assistant-card" role="dialog" aria-modal="true" aria-labelledby="grAssistantTitle"><header class="grx-tool-head"><div><b id="grAssistantTitle">Asistente GeoRisk SC</b><small>Distancias por carretera · Excel, fotos y reportes</small></div><button id="gaClose" type="button" aria-label="Cerrar asistente">×</button></header><div class="gr-assistant-body"><p class="ga-intro">Adjunta Excel o una foto con origen/destino. Te ayudaré a revisar los puntos, calcular kilómetros por carretera y preparar el reporte.</p><div class="ga-actions"><label class="ga-upload">Adjuntar Excel / CSV<input id="gaFile" type="file" accept=".xlsx,.csv"></label><button id="gaTemplate" type="button">Descargar plantilla Excel</button></div><p class="ga-note">El archivo se lee en este navegador. Los nombres externos se consultan en el geocodificador; las coordenadas confirmadas se envían a OSRM al calcular. Perfil automóvil: para validar transporte de carga, abre la ruta en GeoRisk.</p><div class="ga-setup" hidden><div class="ga-fields"><label>Hoja<select id="gaSheet"></select></label><label>Fila de encabezados<input id="gaHeader" type="number" min="1" max="20" value="1"></label><label>Tipo de cálculo<select id="gaMode"><option value="pairs">Origen y destino por fila</option><option value="matrix">Matriz: varios orígenes a cada destino</option></select></label></div><div id="gaMappings" class="ga-fields"></div><div id="gaOrigins" hidden><p>Selecciona orígenes CEMEX, o agrega coordenadas propias. Puedes combinar ambos.</p><div class="ga-fields"><label>Orígenes CEMEX<select id="gaSites" multiple size="5"></select></label><label>Orígenes propios<textarea id="gaCustom" rows="5" placeholder="Veracruz;19.17;-96.13&#10;Orizaba;18.85;-97.10"></textarea><small>Una línea por origen: nombre;latitud;longitud</small></label></div></div><div class="ga-actions"><button id="gaCalculate" type="button" class="primary">Validar y calcular distancias</button><button id="gaCancel" type="button" disabled>Cancelar</button><button id="gaExport" type="button" disabled>Exportar Excel</button><button id="gaPrint" type="button" disabled>Reporte / PDF</button></div></div><p id="gaStatus" class="ga-status" role="status" aria-live="polite">Acepto .xlsx y .csv · máximo 20 MB; fotos hasta 10 MB. Usa latitud y longitud en ese orden.</p><progress id="gaProgress" max="1" value="0" hidden></progress><div id="gaSummary" class="ga-summary"></div><div id="gaResults" class="ga-results"></div></div></section>`;
 document.body.appendChild(modal);const $=id=>modal.querySelector('#'+id);let sheets=[],jobs=[],controller=null,busy=false,opener=null;
 const photoBox=document.createElement('section');photoBox.className='ga-photo';
 photoBox.innerHTML='<div class="ga-actions"><label class="ga-upload">Adjuntar foto<input id="gaPhotoFile" type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"></label><button id="gaPhotoCancel" type="button" disabled>Cancelar lectura</button></div><p class="ga-note">Reconozco texto de fotos con origen/destino o dos pares de coordenadas. Revisa la lectura antes de calcular; no se extraen coordenadas fiables de un mapa sin texto. La foto se procesa aquí.</p><div id="gaPhotoReview" hidden><details><summary>Ver foto y texto reconocido</summary><img id="gaPhotoPreview" alt="Foto adjunta para confirmar origen y destino"><textarea id="gaPhotoText" rows="4" readonly></textarea></details><div class="ga-fields"><label>Origen reconocido<input id="gaPhotoOrigin" placeholder="Nombre, dirección o latitud,longitud"></label><label>Destino reconocido<input id="gaPhotoDestination" placeholder="Nombre, dirección o latitud,longitud"></label></div><button id="gaPhotoResolve" type="button">Resolver ubicaciones</button><div id="gaPhotoChoices" class="ga-fields"></div><button id="gaPhotoCalculate" type="button" class="primary" disabled>Confirmar ubicaciones y calcular km</button></div>';
 modal.querySelector('.ga-note').insertAdjacentElement('afterend',photoBox);
 let photoController=null,photoChoices=null,photoLookupVersion=0,photoPreviewUrl=null;
 const status=message=>{$('gaStatus').textContent=message;};
 const sharedExports=document.createElement('div');sharedExports.className='ga-actions';sharedExports.append($('gaExport'),$('gaPrint'));$('gaStatus').insertAdjacentElement('beforebegin',sharedExports);
 function photoReady(){return photoChoices&&['origin','destination'].every(key=>{const i=Number($('gaPhotoChoice_'+key)?.value??-1);return i>=0&&photoChoices[key]?.[i];});}
 async function resolvePhotoLocations(){
  const version=++photoLookupVersion,values={origin:$('gaPhotoOrigin').value.trim(),destination:$('gaPhotoDestination').value.trim()};
  photoChoices=null;$('gaPhotoChoices').replaceChildren();lock(true);
  try{
   if(!values.origin||!values.destination)throw Error('La foto no identifica ambos puntos. Completa o corrige el origen y destino reconocidos.');
   const found={};
   for(const key of ['origin','destination']){
    status(`Resolviendo ${key==='origin'?'origen':'destino'} reconocido…`);
    const point=parseCoordinatePair(values[key]);found[key]=point?[{name:values[key],...point}]:await resolvePlace(values[key]);
    if(version!==photoLookupVersion||photoController?.signal.aborted)throw new DOMException('Cancelado','AbortError');
    found[key]=found[key].filter(p=>coordinate(p.lat,p.lng));
    if(!found[key].length)throw Error(`No se identificó ${key==='origin'?'el origen':'el destino'}. Añade ciudad o dirección al texto reconocido.`);
   }
   photoChoices=found;
   $('gaPhotoChoices').innerHTML=['origin','destination'].map(key=>`<label>${key==='origin'?'Origen':'Destino'} a confirmar<select id="gaPhotoChoice_${key}">${found[key].length>1?'<option value="-1">Elige la ubicación correcta</option>':''}${found[key].map((p,i)=>`<option value="${i}">${escape(p.name)} · ${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}</option>`).join('')}</select></label>`).join('');
   for(const select of modal.querySelectorAll('#gaPhotoChoices select'))select.onchange=()=>{$('gaPhotoCalculate').disabled=busy||!photoReady();};
   status('Compara los puntos reconocidos con la foto. Confirma las ubicaciones para calcular los km por carretera.');
  }catch(e){status(e.name==='AbortError'?'Lectura o búsqueda cancelada.':e.message);}finally{lock(false);}
 }
 $('gaPhotoResolve').onclick=resolvePhotoLocations;
 for(const id of ['gaPhotoOrigin','gaPhotoDestination'])$(id).oninput=()=>{photoLookupVersion++;photoChoices=null;$('gaPhotoChoices').replaceChildren();$('gaPhotoCalculate').disabled=true;};
 $('gaPhotoCancel').onclick=()=>{photoLookupVersion++;photoController?.abort();controller?.abort();status('Cancelando lectura o cálculo de la foto…');};
 $('gaPhotoFile').onchange=async()=>{
  const file=$('gaPhotoFile').files[0];if(!file)return;
  if(photoPreviewUrl)URL.revokeObjectURL(photoPreviewUrl);photoPreviewUrl=URL.createObjectURL(file);$('gaPhotoPreview').src=photoPreviewUrl;
  photoController=new AbortController();photoChoices=null;lock(true);$('gaPhotoCancel').disabled=false;$('gaPhotoReview').hidden=true;
  try{
   const data=await recognizePhoto(file,{signal:photoController.signal,onProgress:p=>status(p===null?'Preparando lectura local de la foto…':`Leyendo foto: ${p}%`)});
   if(photoController.signal.aborted)throw new DOMException('Cancelado','AbortError');
   const places=extractPhotoPlaces(data.text);$('gaPhotoText').value=places.text;$('gaPhotoOrigin').value=places.origin;$('gaPhotoDestination').value=places.destination;$('gaPhotoReview').hidden=false;
   if(places.origin&&places.destination)await resolvePhotoLocations();else status('Revisa el texto reconocido: no pude separar origen y destino. Usa una foto clara con esas etiquetas o corrige los campos.');
  }catch(e){status(e.name==='AbortError'?'Lectura cancelada.':e.message);}finally{$('gaPhotoCancel').disabled=true;photoController=null;lock(false);}
 };
 $('gaPhotoCalculate').onclick=async()=>{
  if(!photoReady()||busy)return;
  try{
   if(jobs.length>=1000)throw Error('El lote ya tiene 1,000 pares. Exporta los resultados y carga otro lote.');
   const origin=photoChoices.origin[Number($('gaPhotoChoice_origin').value)],destination=photoChoices.destination[Number($('gaPhotoChoice_destination').value)];
   const job={row:jobs.length+1,origin,destination,km:null,minutes:null,status:'Pendiente'};jobs.push(job);
   controller=new AbortController();lock(true);$('gaPhotoCancel').disabled=false;render();status('Calculando distancia por carretera entre los puntos confirmados…');
   await runJobs([job],{signal:controller.signal,pause:0});render();
   status(job.status==='Calculado'?`${job.km.toFixed(2)} km por carretera · ${job.minutes.toFixed(0)} min estimados. Puedes abrir la ruta o exportar el reporte.`:job.status);
  }catch(e){status(e.message);}finally{controller=null;$('gaPhotoCancel').disabled=true;lock(false);if(jobs.length)render();}
 };
 const close=()=>{modal.classList.remove('open');modal.setAttribute('aria-hidden','true');opener?.focus();};
 $('gaClose').onclick=close;modal.addEventListener('mousedown',e=>{if(e.target===modal)close();});
 document.getElementById('assistantBtn')?.addEventListener('click',e=>{opener=e.currentTarget;modal.classList.add('open');modal.setAttribute('aria-hidden','false');$('gaFile').focus();});
 document.addEventListener('georisk:exit',()=>{controller?.abort();photoController?.abort();photoLookupVersion++;close();});
 document.addEventListener('keydown',e=>{
  if(!modal.classList.contains('open'))return;
  if(e.key==='Escape'){close();return;}
  if(e.key==='Tab'){const controls=[...modal.querySelectorAll('button,input,select,textarea')].filter(el=>!el.disabled&&el.getClientRects().length),first=controls[0],last=controls.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}
 });
 $('gaSites').innerHTML=sites.map(([name,p],i)=>`<option value="${i}">${escape(name)} · ${Number(p[0]).toFixed(4)}, ${Number(p[1]).toFixed(4)}</option>`).join('');
 const fields=[['name','Nombre destino'],['dlat','Latitud / coordenadas destino'],['dlng','Longitud destino (si separado)'],['oname','Nombre origen'],['olat','Latitud / coordenadas origen'],['olng','Longitud origen (si separado)']];
 function header(){return sheets[Number($('gaSheet').value)||0]?.rows?.[Number($('gaHeader').value)-1]||[];}
 function configure(){
  const h=header(),matrix=$('gaMode').value==='matrix';$('gaOrigins').hidden=!matrix;
  const old=Object.fromEntries(fields.map(([key])=>[key,$('ga_'+key)?.value]));
  const match={name:/^(destino|poblacion|nombre|cliente|nombredestino)$/,dlat:/^(latdestino|latituddestino|destinolatitud|latitud|lat|destino|coordenadas|coordenadasdestino)$/,dlng:/^(londestino|longdestino|longituddestino|destinolongitud|longitud|lng|lon)$/,oname:/^(origen|nombreorigen)$/,olat:/^(latorigen|latitudorigen|origenlatitud|coordenadasorigen|origen)$/,olng:/^(lonorigen|longorigen|longitudorigen|origenlongitud)$/};
  $('gaMappings').innerHTML=fields.filter(([key])=>!matrix||!['oname','olat','olng'].includes(key)).map(([key,label])=>{
   let index=h.findIndex(name=>match[key].test(clean(name)));if(old[key]!==undefined)index=Number(old[key]);
   return `<label>${label}<select id="ga_${key}"><option value="-1">${key.endsWith('lng')?'En la misma celda / no separado':'Seleccionar columna'}</option>${h.map((name,i)=>`<option value="${i}" ${i===index?'selected':''}>${columnName(i)} · ${escape(name||'Sin título')}</option>`).join('')}</select></label>`;
  }).join('');
  const rows=sheets[Number($('gaSheet').value)||0]?.rows?.slice(Number($('gaHeader').value))||[];
  status(`${rows.length} filas disponibles. Confirma las columnas de coordenadas antes de calcular.`);
 }
 $('gaMode').onchange=configure;$('gaSheet').onchange=()=>{for(const e of modal.querySelectorAll('#gaMappings select'))e.remove();configure();};$('gaHeader').onchange=$('gaSheet').onchange;
 $('gaFile').onchange=async()=>{
  try{
   const file=$('gaFile').files[0];if(!file)return;status('Leyendo archivo…');sheets=await readWorkbook(file);jobs=[];$('gaResults').replaceChildren();$('gaSummary').replaceChildren();$('gaExport').disabled=true;$('gaPrint').disabled=true;
   $('gaSheet').innerHTML=sheets.map((s,i)=>`<option value="${i}">${escape(s.name)}</option>`).join('');$('gaHeader').value=1;modal.querySelector('.ga-setup').hidden=false;$('gaSheet').onchange();
  }catch(e){sheets=[];modal.querySelector('.ga-setup').hidden=true;status(e.message);}
 };
 function render(){
  const s=summary(jobs),valid=jobs.filter(j=>j.status==='Calculado');
  $('gaSummary').innerHTML=`<div><small>Pares calculados</small><b>${s.done.length} / ${jobs.length}</b></div><div><small>Total de pares calculados</small><b>${s.km.toFixed(2)} km</b></div><div><small>Distancia promedio</small><b>${s.average===null?'—':s.average.toFixed(1)+' km'}</b></div><div><small>Sin cálculo</small><b>${jobs.length-s.done.length}</b></div>`;
  $('gaResults').innerHTML=`<table><thead><tr><th>Origen</th><th>Destino</th><th>km por carretera</th><th>min estimados</th><th>Estado</th><th></th></tr></thead><tbody>${jobs.slice(0,100).map((j,i)=>`<tr><td>${escape(j.origin.name)}</td><td>${escape(j.destination.name)}</td><td>${j.km===null?'—':j.km.toFixed(2)}</td><td>${j.minutes===null?'—':j.minutes.toFixed(0)}</td><td>${escape(j.status)}</td><td>${coordinate(j.origin.lat,j.origin.lng)&&coordinate(j.destination.lat,j.destination.lng)?`<button data-route="${i}" type="button" ${busy?'disabled':''}>Abrir ruta</button>`:''}</td></tr>`).join('')}</tbody></table>${jobs.length>100?'<p>Vista previa: primeras 100 filas. El Excel y el reporte incluyen todos los pares.</p>':''}`;
  for(const b of modal.querySelectorAll('[data-route]'))b.onclick=()=>{const j=jobs[Number(b.dataset.route)];close();onRoute(j.origin,j.destination);};
  $('gaExport').disabled=!jobs.length||busy;$('gaPrint').disabled=!jobs.length||busy;
 }
 function lock(on){busy=on;for(const id of ['gaFile','gaSheet','gaHeader','gaMode','gaSites','gaCustom','gaCalculate','gaPhotoFile','gaPhotoResolve','gaPhotoOrigin','gaPhotoDestination'])$(id).disabled=on;for(const el of modal.querySelectorAll('#gaMappings select,#gaPhotoChoices select'))el.disabled=on;$('gaCancel').disabled=!on;$('gaPhotoCalculate').disabled=on||!photoReady();$('gaExport').disabled=on||!jobs.length;$('gaPrint').disabled=on||!jobs.length;}
 $('gaCancel').onclick=()=>{controller?.abort();status('Cancelando; se conservarán los resultados calculados.');};
 $('gaCalculate').onclick=async()=>{
  try{
   const h=header();if(!h.length)throw Error('Selecciona una fila de encabezados válida.');
   const mapping=Object.fromEntries(fields.map(([key])=>[key,Number($('ga_'+key)?.value??-1)]));
   if(mapping.dlat<0||($('gaMode').value==='pairs'&&mapping.olat<0))throw Error('Selecciona las columnas de coordenadas de origen y destino.');
   const origins=[...$('gaSites').selectedOptions].map(o=>{const [name,p]=sites[Number(o.value)];return {name,lat:p[0],lng:p[1]};});
   if($('gaMode').value==='matrix'){
    for(const line of $('gaCustom').value.split(/\r?\n/).filter(v=>v.trim())){const parts=line.split(';'),point=parts.length===3?coordinate(parts[1],parts[2]):null;if(!point)throw Error('Origen propio inválido. Usa nombre;latitud;longitud.');origins.push({name:parts[0].trim(),...point});}
    if(!origins.length)throw Error('Selecciona al menos un origen para la matriz.');
    if(origins.length>60)throw Error('Usa hasta 60 orígenes por matriz. Divide los demás en otro lote.');
    if(new Set(origins.map(o=>clean(o.name))).size!==origins.length)throw Error('Los nombres de los orígenes deben ser únicos para comparar la matriz.');
   }
   const rows=sheets[Number($('gaSheet').value)||0].rows.slice(Number($('gaHeader').value));
   const count=rows.filter(row=>row.some(v=>String(v??'').trim())).length*($('gaMode').value==='matrix'?origins.length:1);if(!count)throw Error('La hoja no tiene filas de datos.');if(count>1000)throw Error(`La selección genera ${count} pares. Usa hasta 1,000 pares por lote, con menos filas u orígenes.`);
   jobs=buildJobs(rows,mapping,{mode:$('gaMode').value,origins,rowOffset:Number($('gaHeader').value)+1});controller=new AbortController();lock(true);$('gaProgress').hidden=false;$('gaProgress').max=jobs.length;$('gaProgress').value=0;
   await runJobs(jobs,{signal:controller.signal,onProgress:(_,n)=>{render();$('gaProgress').value=n;status(`Procesados ${n} de ${jobs.length} pares. Puedes cancelar y conservar el avance.`);}});
   const s=summary(jobs);status(`${controller.signal.aborted?'Lote cancelado.':'Lote terminado.'} ${s.done.length} calculados; ${jobs.length-s.done.length} sin cálculo. Exporta para consultar el detalle y la matriz.`);
  }catch(e){status(e.message);}finally{lock(false);if(jobs.length)render();controller=null;}
 };
 $('gaTemplate').onclick=async()=>{try{download(await workbookBlob([{name:'Pares',rows:[['Nombre origen','Latitud origen','Longitud origen','Nombre destino','Latitud destino','Longitud destino'],['Veracruz',19.1738,-96.1342,'Orizaba',18.8505,-97.1036]]},{name:'Destinos',rows:[['Población','Destino'],['Orizaba','18.8505,-97.1036'],['Oaxaca','17.0732,-96.7266']]},{name:'Instrucciones',rows:[['Modo','Cómo usar'],['Pares','Selecciona Pares y origen/destino por fila.'],['Matriz','Selecciona Destinos, modo matriz y los orígenes CEMEX o propios.'],['Coordenadas','Latitud, longitud en grados decimales. Longitudes mexicanas negativas.'],['Origen propio','Nombre;latitud;longitud, una línea por origen.'],['Excel','Las fórmulas deben tener valores guardados. Las coordenadas no se buscan por nombre.'],['Alcance','OSRM usa automóvil: el transporte de carga se evalúa al abrir la ruta en GeoRisk.']]}]),'GeoRisk_Plantilla_Distancias.xlsx');}catch(e){status(e.message);}};
 $('gaExport').onclick=async()=>{try{$('gaExport').disabled=true;download(await workbookBlob(reportSheets(jobs)),'GeoRisk_Distancias.xlsx');}catch(e){status(e.message);}finally{$('gaExport').disabled=false;}};
 $('gaPrint').onclick=()=>{
  const report=window.open('','_blank');if(!report){status('Permite ventanas emergentes para abrir el reporte.');return;}
  const s=summary(jobs),matrix=matrixRows(jobs),wide=matrix[0].length>11,printRows=wide?matrix.map(row=>[...row.slice(0,3),...row.slice(-2)]):matrix;report.document.write(`<!doctype html><html lang="es"><meta charset="utf-8"><title>GeoRisk SC · Distancias</title><style>@page{size:letter landscape;margin:12mm}body{font:12px Arial;color:#17334f;margin:24px}header{border-bottom:4px solid #0000b3;display:flex;justify-content:space-between;align-items:center}h1{font-size:28px}h1 span{color:#0000b3}table{width:100%;border-collapse:collapse;font-size:10px}th{background:#0000b3;color:white;text-align:left}td,th{padding:7px;border:1px solid #d5dfeb}thead{display:table-header-group}tr{break-inside:avoid}button{background:#0000b3;color:white;border:0;border-radius:7px;padding:10px;cursor:pointer}@media print{button{display:none}}</style><header><h1>CEMEX · GeoRisk <span>SC</span></h1><b>Reporte de distancias</b></header><p>${escape(new Date().toLocaleString('es-MX'))} · ${s.done.length} de ${jobs.length} pares calculados · promedio ${s.average?.toFixed(1)??'—'} km</p><p>Distancias por carretera y tiempos estimados OSRM, perfil automóvil. No valida restricciones de carga, peajes ni tránsito. Los pares sin cálculo conservan su estado; no se sustituyen por distancia en línea recta.</p><button onclick="window.print()">Imprimir / guardar PDF</button><h2>Resultados</h2><table><thead><tr><th>Fila</th><th>Origen</th><th>Destino</th><th>km</th><th>min</th><th>Estado</th></tr></thead><tbody>${jobs.map(j=>`<tr><td>${j.row}</td><td>${escape(j.origin.name)}</td><td>${escape(j.destination.name)}</td><td>${j.km?.toFixed(2)??'—'}</td><td>${j.minutes?.toFixed(0)??'—'}</td><td>${escape(j.status)}</td></tr>`).join('')}</tbody></table><h2>Comparativo por destino</h2>${wide?'<p>La matriz completa está en el Excel. Este resumen muestra el origen más cercano entre los evaluados; el detalle anterior incluye todos los pares.</p>':''}<table><thead><tr>${printRows[0].map(v=>'<th>'+escape(v)+'</th>').join('')}</tr></thead><tbody>${printRows.slice(1).map(row=>'<tr>'+row.map(v=>'<td>'+escape(v)+'</td>').join('')+'</tr>').join('')}</tbody></table><p>GeoRisk SC · Desarrollo: Emilio Ortega Oribio</p></html>`);report.document.close();
 };
 return {close};
}
