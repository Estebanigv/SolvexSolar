'use client';
import {useEffect,useState} from 'react';
import {CheckCircle2} from 'lucide-react';
import {money} from '@/lib/quote';
import type {MailInfo} from '@/lib/quote-mail';
import '../quote-mail.css';

function invitation(){
 const m=/^#([a-f0-9]{64})\.(aceptar|rechazar)$/.exec(window.location.hash);
 if(!m)throw Error('Abre el enlace completo desde el correo de Solvex.');
 return {token:m[1],accept:m[2]==='aceptar'};
}
async function submit(action:string,comment=''):Promise<MailInfo>{
 const {token}=invitation();
 const response=await fetch('/api/quote-response',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,action,comment})});
 const result=await response.json() as MailInfo & {error?:string};
 if(!response.ok)throw Error(result.error||'No se pudo verificar la propuesta.');
 return result;
}
export default function Respond(){
 const [info,setInfo]=useState<MailInfo>(),[accept,setAccept]=useState(false),[comment,setComment]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  let active=true;
  submit('lookup').then(data=>{if(active){setInfo(data);setAccept(invitation().accept)}}).catch(e=>{if(active)setError(e.message)});
  const reload=()=>window.location.reload();
  window.addEventListener('hashchange',reload);
  return ()=>{active=false;window.removeEventListener('hashchange',reload)};
 },[]);
 async function confirm(){
  if(!info||busy||info.decision)return;
  setBusy(true);setError('');
  try{setInfo(await submit(accept?'accepted':'declined',comment))}
  catch(e){setError(e instanceof TypeError?'No se pudo confirmar la respuesta. Revisa tu conexión e inténtalo de nuevo.':(e as Error).message)}
  finally{setBusy(false)}
 }
 return <main className="sv-response"><article>
 <header>SOLVEX <span>SOLAR</span></header>
 <section>
 {!error&&!info&&<p role="status">Verificando tu cotización…</p>}
 {info&&<><p>{info.folio}</p>
 {info.decision?<div role="status"><CheckCircle2 size={36}/><h1>Respuesta registrada</h1>
 <p>{info.decision==='accepted'?'Aceptaste':'Rechazaste'} la propuesta. Tu ejecutivo revisará tu respuesta y se pondrá en contacto contigo.</p></div>:
 <><h1>{accept?'¿Confirmas que aceptas la propuesta?':'¿Confirmas que rechazas la propuesta?'}</h1>
 <p>{info.partial?'Monto por confirmar':'Monto de la propuesta'} <b>{money(info.total)}</b><br/>Vigente hasta el {info.expires.split('-').reverse().join('/')}</p>
 <p>Revisa el PDF de tu correo antes de confirmar. Tu respuesta se enviará al ejecutivo de Solvex para su revisión.</p>
 <label>Comentario opcional<textarea maxLength={500} value={comment} disabled={busy} onChange={e=>setComment(e.target.value)} rows={3}/></label>
 <button className="sv-primary" disabled={busy} onClick={confirm}>{busy?'Registrando…':accept?'Confirmar aceptación':'Confirmar rechazo'}</button>
 <button className="sv-back" disabled={busy} onClick={()=>setAccept(!accept)}>{accept?'Prefiero rechazar':'Prefiero aceptar'}</button></>}</>}
 {error&&<p role="alert">{error}</p>}
 </section><footer>¿Tienes dudas? <a href="mailto:contacto@solvexsolar.cl">contacto@solvexsolar.cl</a></footer>
 </article></main>
}
