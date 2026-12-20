'use client';
import {useEffect,useState} from 'react';
import {ArrowRight,CheckCircle2,FileText,LoaderCircle,Mail,Send} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog';
import type {SavedQuote} from '@/lib/quote';
import {MontageDialog} from './mail-montage';
import {sender,type MailPreview} from '@/lib/quote-mail';
import type {CrmEntry} from '@/lib/crm';
import './quote-mail.css';

const endpoint=(id:string)=>'/api/quotes/'+id+'/mail';
const stamp=(at:string)=>new Date(at).toLocaleString('es-CL',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Santiago'});
async function request<T>(id:string,method:string,body?:object,signal?:AbortSignal):Promise<T>{
 const r=await fetch(endpoint(id),{method,signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const result=await r.json() as T & {error?:string};
 if(!r.ok)throw Error(result.error||'No se pudo completar la operación.');
 return result;
}
export function QuoteMail({quote,onClose,onSent,onCrm}:{quote:SavedQuote;onClose:()=>void;onSent:()=>void;onCrm:()=>void}){
 const [preview,setPreview]=useState<MailPreview>(),[error,setError]=useState('');
 const [busy,setBusy]=useState(false),[sent,setSent]=useState(false),[pdf,setPdf]=useState(false);
 const [editing,setEditing]=useState(false),[version,setVersion]=useState(0);
 const [ready,setReady]=useState(false),[repeat,setRepeat]=useState(false);
 useEffect(()=>{
  const abort=new AbortController();
  request<MailPreview>(quote.id,'GET',undefined,abort.signal).then(setPreview).catch(e=>{if(!abort.signal.aborted)setError(e.message)});
  return ()=>abort.abort();
 },[quote.id,version]);
 async function send(){
  if(!preview||busy||!ready||error||(preview.previous&&!repeat))return;
  setBusy(true);
  try{
   await request(quote.id,'POST',{recipient:preview.recipient,folio:quote.folio,previous:preview.previous,montageRevision:preview.montageRevision??null});
   setSent(true);onSent();
  }catch(e){setError(e instanceof TypeError?'Se perdió la conexión. Verifica el historial antes de volver a enviar.':(e as Error).message)}
  finally{setBusy(false)}
 }
 const url=endpoint(quote.id)+'?pdf=1&revision='+(preview?.montageRevision??'');
 if(editing)return <MontageDialog quote={quote} onClose={()=>setEditing(false)} onSaved={()=>{setPreview(undefined);setReady(false);setPdf(false);setEditing(false);setVersion(n=>n+1)}}/>;
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose()}}>
 <DialogContent className="sv-mail" showCloseButton={!busy} onInteractOutside={e=>e.preventDefault()}>
 <header><DialogTitle>{sent?'Correo enviado':'Revisar y enviar'}</DialogTitle>
 <DialogDescription>{quote.folio} · {quote.input.customer.name}</DialogDescription></header>
 {sent?<div className="sv-result" role="status"><CheckCircle2 size={42}/><h3>Envío registrado en el CRM</h3>
 <p>El servidor de correo aceptó el envío a <b>{preview?.recipient}</b> con la cotización adjunta.</p>
 <p>Cuando el cliente confirme, su ejecutivo recibirá un aviso para revisar la respuesta.</p>
 <button className="sv-primary" onClick={onCrm}>Ver seguimiento en el CRM <ArrowRight size={17}/></button></div>:
 preview?<><div className="sv-columns">
 <aside><h3>Datos del envío</h3>
 <dl><dt>Para</dt><dd>{preview.recipient}</dd><dt>Desde</dt><dd>{sender}</dd><dt>Asunto</dt><dd>{preview.subject}</dd></dl>
 <a href={url} target="_blank" rel="noopener noreferrer"><FileText size={18}/>Abrir PDF en otra pestaña</a>
 {preview.montageAvailable?<section className="sv-montage"><strong>Fotomontaje</strong><button type="button" disabled={busy} onClick={()=>setEditing(true)}>{preview.montageRevision?'Revisar fotomontaje':'Añadir fotomontaje'}</button>
 <small>{preview.montageRevision?'Incluido en el correo y en la última página del PDF.':'Opcional. Puedes colocar los paneles sobre una foto del techo.'}</small></section>:preview.montageRevision&&<p>Fotomontaje incluido en el correo y en el PDF.</p>}
 {preview.previous?<label className="sv-repeat"><input type="checkbox" checked={repeat} onChange={e=>setRepeat(e.target.checked)}/>
 <span>Ya se envió {preview.sentAt&&'el '+stamp(preview.sentAt)}. Quiero reenviar e invalidar el enlace anterior.</span></label>:
 quote.isTest?<p>Prueba sin valor comercial. Revisa la respuesta en CRM comercial → Pruebas.</p>:<p>El envío quedará en el CRM. Si no hay una fecha de seguimiento, se agendará para dentro de 3 días.</p>}
 </aside>
 <div className="sv-preview"><div role="group" aria-label="Vista previa">
 <button aria-pressed={!pdf} onClick={()=>setPdf(false)}><Mail size={17}/>Correo</button>
 <button aria-pressed={pdf} onClick={()=>setPdf(true)}><FileText size={17}/>PDF adjunto</button></div>
 <iframe title="Vista previa del correo" hidden={pdf} tabIndex={-1} sandbox="" srcDoc={preview.html} onLoad={()=>setReady(true)}/>
 {pdf&&<iframe title="Cotización adjunta" src={url}/>}
 </div></div>
 <footer>{error?<p role="alert">{error}</p>:<span>El cliente confirmará su respuesta en Solvex.</span>}
 <button className="sv-back" disabled={busy} onClick={onClose}>Volver</button>
 <button className="sv-primary" disabled={!!error||!ready||busy||!!preview.previous&&!repeat} onClick={send}>
 {busy?<LoaderCircle className="animate-spin" size={18}/>:<Send size={18}/>}{busy?'Enviando…':preview.previous?'Reenviar correo':'Enviar cotización'}</button></footer></>:
 <div className="sv-result">{error?<><p role="alert">{error}</p><button className="sv-primary" onClick={onClose}>Volver a la propuesta</button></>:<p role="status">Preparando el correo…</p>}</div>}
 </DialogContent></Dialog>
}

export function MailTimeline({entry,onReviewed}:{entry:Pick<CrmEntry,'mail'>;onReviewed:()=>Promise<void>}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function review(id:string,event:string){
  setBusy(true);setError('');
  try{await request(id,'PATCH',{event});await onReviewed()}
  catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 if(!entry.mail?.length)return null;
 return <div className="sv-timeline">{entry.mail.map((m,index)=><article key={m.id} data-pending={!!m.decision&&!m.reviewed_at}>
 <b>{m.folio} · {m.decision?(m.decision==='accepted'?'Propuesta aceptada':'Propuesta rechazada'):index?'Envío anterior':'Enviada por correo'}</b>
 <p>{stamp(m.sent_at)} · {m.recipient}</p>
 {m.responded_at&&<p>Respuesta del cliente · {stamp(m.responded_at)}</p>}
 {m.comment&&<blockquote>{m.comment}</blockquote>}
 {m.reviewed_at?<p>Revisada el {stamp(m.reviewed_at)}</p>:m.decision&&<>
 <p>Revisa la respuesta y acuerda el próximo paso. La etapa se conserva hasta que la cambies.</p>
 <button className="sv-primary" disabled={busy} onClick={()=>review(m.quoteId,m.id)}>Marcar como revisada</button></>}
 </article>)}{error&&<p role="alert">{error}</p>}</div>
}
