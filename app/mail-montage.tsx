'use client';
import {useState} from 'react';
import {ImagePlus,Trash2} from 'lucide-react';

export type Montage={image:string;reviewed:boolean};

async function optimize(source:Blob){
 const bitmap=await createImageBitmap(source);
 try{
  const ratio=Math.min(1,1600/bitmap.width,1200/bitmap.height);
  const canvas=document.createElement('canvas');
  canvas.width=Math.round(bitmap.width*ratio);
  canvas.height=Math.round(bitmap.height*ratio);
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('No se pudo leer la imagen.');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/jpeg',0.91);
 }finally{bitmap.close()}
}
export function MailMontage({value,panels,disabled,change,working}:{
 value?:Montage;panels:number;disabled:boolean;change:(next?:Montage)=>void;working:(active:boolean)=>void;
}){
 const [error,setError]=useState(''),[photo,setPhoto]=useState<File>(),[consent,setConsent]=useState(false);
 async function prepare(file:File,ai=false){
  if(disabled)return;
  working(true);setError('');change();
  try{
   if(!['image/png','image/jpeg'].includes(file.type)||file.size>8*1024*1024)throw Error('Elige un JPG o PNG de hasta 8 MB.');
   let result:Blob=file;
   if(ai){
    if(!consent||file.size>4*1024*1024)throw Error('Confirma el permiso y usa una foto de hasta 4 MB.');
    const body=new FormData();
    body.set('photo',file);body.set('style','fotomontaje');body.set('consent','true');body.set('panels',String(panels));
    const r=await fetch('/api/ai/sketch',{method:'POST',body});
    const data=await r.json() as {image:string;mime:string;error?:string};
    if(!r.ok)throw Error(data.error||'No se pudo generar el fotomontaje.');
    result=new Blob([Uint8Array.from(atob(data.image),c=>c.charCodeAt(0))],{type:data.mime});
   }
   change({image:await optimize(result),reviewed:false});
  }catch(e){setError((e as Error).message)}
  finally{working(false)}
 }
 return <section className="sv-montage">
 <strong>Fotomontaje opcional</strong>
 {value?<><button type="button" disabled={disabled} onClick={()=>{change();setError('')}}><Trash2 size={16}/>Quitar imagen</button>
 <label><input type="checkbox" checked={value.reviewed} disabled={disabled} onChange={e=>change({...value,reviewed:e.target.checked})}/>
 Revisé la ubicación y la cantidad de paneles. Autorizo incluir esta imagen en el correo.</label></>:
 <><label className="sv-file"><ImagePlus size={17}/>Añadir fotomontaje<input type="file" aria-label="Añadir fotomontaje" disabled={disabled} accept="image/png,image/jpeg" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void prepare(f)}}/></label>
 <small>Solo para este envío. Usa una imagen terminada, en JPG o PNG.</small>
 {process.env.NODE_ENV==='development'&&panels>0&&<details><summary>Probar con IA · {panels} paneles</summary>
 <label>Foto del techo<input type="file" accept="image/png,image/jpeg" disabled={disabled} onChange={e=>{setPhoto(e.target.files?.[0]);setConsent(false)}}/></label>
 <label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>Tengo permiso para enviar la foto a Google. Puede tener costo.</label>
 <button disabled={disabled||!photo||!consent} onClick={()=>photo&&void prepare(photo,true)}>Generar fotomontaje</button></details>}</>}
 {error&&<div role="alert">{error}</div>}
 </section>
}
