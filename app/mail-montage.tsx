'use client';
import {useEffect,useRef,useState} from 'react';
import {Camera,Check,ImagePlus,LoaderCircle,Trash2} from 'lucide-react';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import type {SavedQuote} from '@/lib/quote';
import {fitLayout,initialLayout,panelRects,type Layout} from '@/lib/roof-layout';
import './mail-montage.css';

type Stored={image:string|null;revision:string|null;provider:string|null;panels:number;locked:boolean};
type Mode='manual'|'upload'|'agent';
const jpeg=(s:string)=>'data:image/jpeg;base64,'+s;
async function call(url:string,method:string,body?:object,signal?:AbortSignal){
 const form=body instanceof FormData;
 const r=await fetch(url,{method,cache:'no-store',signal,headers:form?{}:{'Content-Type':'application/json'},body:form?body:JSON.stringify(body)});
 const data=await r.json() as Stored&{error?:string};
 if(!r.ok)throw Error(data.error||'No se pudo procesar el fotomontaje.');
 return data;
}
async function optimize(file:File){
 if(!['image/png','image/jpeg'].includes(file.type)||file.size>8*1024*1024)throw Error('Elige un JPG o PNG de hasta 8 MB.');
 const bitmap=await createImageBitmap(file);
 try{
  if(bitmap.width*bitmap.height>32000000)throw Error('Reduce la fotografía a 32 megapíxeles o menos.');
  const ratio=Math.min(1,1600/bitmap.width,1200/bitmap.height);
  const canvas=document.createElement('canvas');
  canvas.width=Math.round(bitmap.width*ratio);canvas.height=Math.round(bitmap.height*ratio);
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/jpeg',0.91);
 }finally{bitmap.close()}
}
function draw(canvas:HTMLCanvasElement,photo:HTMLImageElement,panels:number,layout:Layout){
 const w=canvas.width=photo.naturalWidth,h=canvas.height=photo.naturalHeight;
 const ctx=canvas.getContext('2d')!;
 ctx.drawImage(photo,0,0);
 const cells=panelRects(panels,layout,w,h);
 for(const cell of cells){
  const {width:a,height:b}=cell;
  ctx.save();ctx.translate(cell.cx,cell.cy);ctx.rotate(cell.rad);ctx.translate(-a/2,-b/2);
  ctx.shadowColor='rgba(0,0,0,.55)';ctx.shadowBlur=3;ctx.shadowOffsetY=2;
  const shade=ctx.createLinearGradient(0,0,a,b);shade.addColorStop(0,'#324c69');shade.addColorStop(1,'#091930');
  ctx.fillStyle=shade;ctx.fillRect(0,0,a,b);ctx.shadowColor='transparent';
  ctx.strokeStyle=cell.inside?'#dcdfde':'#ff714e';ctx.lineWidth=Math.max(1,a*.017);ctx.strokeRect(0,0,a,b);
  ctx.fillStyle='rgba(180,215,241,.3)';
  for(let i=1;i<6;i++)ctx.fillRect(i*a/6,0,a*.006,b);
  for(let i=1;i<10;i++)ctx.fillRect(0,i*b/10,a,i===5?b*.012:b*.004);
  ctx.restore();
 }
 return cells.every(c=>c.inside);
}
export function MontageDialog({quote,onClose,onSaved}:{quote:SavedQuote;onClose:()=>void;onSaved:()=>void}){
 const url='/api/quotes/'+quote.id+'/montage',panels=quote.calculation.panels;
 const [stored,setStored]=useState<Stored>(),[mode,setMode]=useState<Mode>('manual');
 const [source,setSource]=useState(''),[generated,setGenerated]=useState(''),[consent,setConsent]=useState(false);
 const [busy,setBusy]=useState(''),[reviewed,setReviewed]=useState(false),[error,setError]=useState('');
 const [layout,setLayout]=useState(()=>initialLayout(panels)),[inside,setInside]=useState(false);
 const [remove,setRemove]=useState(false),[original,setOriginal]=useState(false);
 const canvas=useRef<HTMLCanvasElement>(null),photo=useRef<HTMLImageElement>(null);
 const [decoded,setDecoded]=useState('');
 const manual=mode==='manual'&&!!source;
 const candidate=manual?decoded===source&&inside:!!generated;
 const showing=generated||(!source&&stored?.image?jpeg(stored.image):source);
 const editable=stored&&!stored.locked;
 useEffect(()=>{
  const ctrl=new AbortController();
  call(url,'GET',undefined,ctrl.signal).then(data=>{
   if(data.panels!==panels)throw Error('La cantidad de paneles cambió. Abre la versión vigente.');
   setStored(data);
  }).catch(e=>{if(!ctrl.signal.aborted)setError(e.message)});
  return ()=>ctrl.abort();
 },[url,panels]);
 useEffect(()=>{
  if(!manual||!canvas.current||!photo.current||decoded!==source)return;
  const ok=draw(canvas.current,photo.current,panels,layout);
  const id=requestAnimationFrame(()=>setInside(ok));
  return ()=>cancelAnimationFrame(id);
 },[source,decoded,layout,panels,manual]);
 function reset(next:Mode){
  setMode(next);setReviewed(false);setConsent(false);setError('');setGenerated('');setRemove(false);setOriginal(false);
  if(next==='upload'||mode==='upload'){setSource('');setDecoded('')}
 }
 async function select(file:File){
  if(busy)return;
  setBusy('Preparando foto…');reset(mode);setSource('');setDecoded('');setInside(false);
  try{
   const image=await optimize(file);
   if(mode==='upload')setGenerated(image);
   else{setSource(image);setLayout(initialLayout(panels))}
  }catch{setError('Elige una foto válida en JPG o PNG de hasta 8 MB y 32 megapíxeles.')}
  finally{setBusy('')}
 }
 async function generate(){
  if(!stored?.provider||!consent||!source||busy)return;
  setBusy('Generando fotomontaje…');setError('');setReviewed(false);setGenerated('');setOriginal(false);
  try{
   const body=new FormData();
   const photo=new Blob([Uint8Array.from(atob(source.split(',')[1]),c=>c.charCodeAt(0))],{type:'image/jpeg'});
   body.set('photo',photo,'techo.jpg');body.set('consent','true');body.set('provider',stored.provider);
   body.set('revision',stored.revision??'');
   const result=await call(url,'POST',body);
   if(!result.image||result.panels!==panels)throw Error('Revisa la cantidad de paneles.');
   setGenerated(jpeg(result.image));
  }catch(e){setError((e as Error).message)}
  finally{setBusy('')}
 }
 async function save(){
  if(!editable||busy||(!remove&&(!candidate||!reviewed)))return;
  setBusy('Guardando…');setError('');
  try{
   if(remove)await call(url,'DELETE',{revision:stored.revision});
   else{
    if(manual&&(!canvas.current||!photo.current||!draw(canvas.current,photo.current,panels,layout)))throw Error('Ajusta los paneles dentro de la foto.');
    const image=manual?canvas.current!.toDataURL('image/jpeg',.92):generated;
    await call(url,'PUT',{revision:stored.revision,method:mode,panels,montage:{image,reviewed}});
   }
   onSaved();
  }catch(e){setError((e as Error).message)}
  finally{setBusy('')}
 }
 function adjust(patch:Partial<Layout>){
  setReviewed(false);setOriginal(false);setLayout(prev=>({...prev,...patch}));
 }
 function move(e:React.PointerEvent<HTMLCanvasElement>){
  if(busy||!e.currentTarget.hasPointerCapture(e.pointerId))return;
  const r=e.currentTarget.getBoundingClientRect();
  const percent=(v:number)=>Math.max(0,Math.min(100,Math.round(v*100)));
  adjust({x:percent((e.clientX-r.left)/r.width),y:percent((e.clientY-r.top)/r.height)});
 }
 function range(key:keyof Layout,name:string,min:number,max:number,unit='%'){
  return <label className="roof-range">{name} <b>{layout[key]}{unit}</b>
   <input type="range" min={min} max={max} value={layout[key]} disabled={!!busy} onChange={e=>adjust({[key]:Number(e.target.value)})}/></label>
 }
 return <Dialog open onOpenChange={v=>{if(!v&&!busy)onClose()}}>
 <DialogContent className="roof-dialog" showCloseButton={!busy} onInteractOutside={e=>e.preventDefault()}>
  <header><DialogTitle>Fotomontaje del proyecto</DialogTitle>
  <DialogDescription>{quote.folio} · {panels} {panels===1?'panel cotizado':'paneles cotizados'} · {quote.calculation.kwp.toLocaleString('es-CL')} kWp</DialogDescription></header>
  <div className="roof-work">
   <div className="roof-stage">
    <div className="roof-display">
    {source&&<img ref={photo} src={source} alt="Foto original del techo" hidden={!original&&(manual||!!generated)} onLoad={e=>{setLayout(fitLayout(panels,e.currentTarget.naturalWidth,e.currentTarget.naturalHeight));setDecoded(source)}}/>}
    {manual&&<canvas ref={canvas} hidden={original} aria-label="Distribución manual de los paneles" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);move(e)}} onPointerMove={move}/>}
    {!manual&&showing&&!original&&(!source||generated)&&<img src={showing} alt="Fotomontaje del proyecto"/>}
    {!showing&&<div><Camera size={40}/><h3>{stored?'Vista del techo':'Cargando propuesta…'}</h3>
     {stored&&<p>{editable?'Elige una foto donde se vean los bordes del techo y los obstáculos.':'Esta versión se emitió sin fotomontaje.'}</p>}</div>}
    </div>
    {source&&(manual||generated)&&<button type="button" className="roof-link" aria-pressed={original} onClick={()=>setOriginal(!original)}>{original?'Ver distribución':'Comparar con la foto original'}</button>}
    <small>{manual?'Arrastra los paneles sobre el techo para ubicarlos. ':''}Vista referencial sujeta a confirmación en terreno.</small>
   </div>
   <aside>
    {stored?.revision&&!source&&!generated&&<strong>Fotomontaje aprobado para este folio</strong>}
    {stored?.locked&&<p>Esta versión está cerrada para edición. Para hacer cambios, crea una nueva versión.</p>}
    {editable&&<><div className="roof-tabs">{(['manual','agent','upload'] as const).map(m=><button key={m} disabled={!!busy} aria-pressed={mode===m} onClick={()=>{if(mode!==m)reset(m)}}>{{manual:'Manual',agent:'Con IA',upload:'Ya lo tengo'}[m]}</button>)}</div>
    {mode==='agent'&&!stored.provider&&<p>La IA aún no está conectada. Puedes cargar la foto y cambiar a Manual para ubicar los paneles.</p>}
    <label className="roof-file"><ImagePlus size={18}/>{mode==='upload'?'Subir montaje terminado':source?'Cambiar foto':'Subir foto del techo'}
     <input type="file" accept="image/jpeg,image/png" disabled={!!busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void select(f)}}/></label>
    <small>JPG o PNG · Máximo 8 MB. Solo se guarda la imagen aprobada.</small>
    {manual&&<>
     {range('columns','Paneles por fila',1,panels,'')}
     {range('width','Ancho',1,100)}
     {range('angle','Giro',-90,90,'°')}
     {range('tilt','Altura relativa',15,100)}
     <details><summary>Ajustar posición</summary>{range('x','Horizontal',0,100)}{range('y','Vertical',0,100)}</details>
     {decoded===source&&!inside&&<p role="alert">Hay paneles fuera de la foto. Ajusta el ancho o la posición.</p>}
    </>}
    {mode==='agent'&&<>{stored.provider&&<label className="roof-check"><input type="checkbox" checked={consent} disabled={!!busy} onChange={e=>setConsent(e.target.checked)}/>Autorizo enviar esta foto a {stored.provider} para generar el montaje de {panels} paneles. Puede tener costo.</label>}
    <button className="roof-save" disabled={!!busy||!source||!consent||!stored.provider} onClick={generate}>{generated?'Volver a generar':'Generar con IA'}</button></>}
    {candidate&&<label className="roof-check"><input type="checkbox" checked={reviewed} disabled={!!busy||original} onChange={e=>setReviewed(e.target.checked)}/>Revisé la ubicación y la cantidad ({panels}). Apruebo esta imagen para el correo y el PDF.</label>}
    {stored.revision&&!source&&!generated&&<button className="roof-link" disabled={!!busy} onClick={()=>setRemove(!remove)}><Trash2 size={15}/>{remove?'Cancelar eliminación':'Quitar de este folio'}</button>}
    {remove&&<p>Al confirmar, el correo y el PDF quedarán sin imagen.</p>}
    </>}
   </aside>
  </div>
  <footer><span role={error?'alert':'status'}>{error||busy||'Se aplica solo a esta versión de la cotización.'}</span>
  <button disabled={!!busy} onClick={onClose}>Volver</button>
  {editable&&<button className="roof-save" disabled={!!busy||!remove&&(!candidate||!reviewed||original)} onClick={save}>{busy?<LoaderCircle size={17} className="animate-spin"/>:<Check size={17}/>}{remove?'Confirmar eliminación':'Guardar fotomontaje'}</button>}</footer>
 </DialogContent></Dialog>
}
