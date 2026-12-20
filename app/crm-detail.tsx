'use client';
import {MailTimeline} from './quote-mail';
import {LoadProgress} from './load-progress';
import {Conversation} from './crm-conversations';
import {useEffect,useState} from 'react';
import {Check,FileText,Plus,Archive} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {crmStages,stageKeys,type CrmEntry,type CrmStage,type CrmNote} from '@/lib/crm';
import type {ContactProfile} from '@/lib/crm-work';
import type {ClosingFields} from '@/lib/followup';
import {money,type SavedQuote} from '@/lib/quote';
import type {ClientRecord} from './clients';
import type {CrmSource} from './crm';
import {CrmContactProfile} from './crm-contact-profile';
import {chileDate} from '@/lib/quote-history';
import {ClientAvatar,ContactLinks,type CrmPanel} from './crm-board';
import {SolarInfo} from './crm-intake';
import {channelOf} from '@/lib/crm-intake';
import {CrmTasks} from './crm-tasks';
import {TimingSummary,EmailFollowup,SendFollowup} from './crm-timing';
import {CrmReassign} from './crm-reassign';
import {CrmActivity} from './crm-activity';
import {CrmOwnershipNotice} from './crm-ownership';

function FollowFields({stage,date,setStage,setDate,busy}:{
 stage:CrmStage;date:string;setStage:(s:CrmStage)=>void;setDate:(d:string)=>void;busy:boolean
}){
 const today=chileDate();
 return <>
  <label>Etapa<select value={stage} disabled={busy} onChange={e=>setStage(e.target.value as CrmStage)}>{stageKeys.map(s=><option key={s} value={s}>{crmStages[s]}</option>)}</select></label>
  <div className="contact-date">
   <label>Próximo contacto<input type="date" disabled={busy} value={date} onChange={e=>setDate(e.target.value)}/></label>
   <div className="date-choices" role="group" aria-label="Fechas rápidas">
    {([['Hoy',0],['Mañana',1],['+7 días',7]] as const).map(([label,days])=>{
     const day=new Date(today+'T00:00:00Z');
     day.setUTCDate(day.getUTCDate()+days);
     const value=day.toISOString().slice(0,10);
     return <button type="button" key={label} disabled={busy} aria-pressed={date===value} onClick={()=>setDate(value)}>{label}</button>
    })}
   </div>
  </div>
 </>
}

type SaveFollow=(entry:CrmEntry,stage:CrmStage,date:string|null,fields?:ClosingFields)=>Promise<void>;
export function QuickFollow({entry,currentUserId,onClose,onSave}:{
 entry:CrmEntry;currentUserId:string;onClose:()=>void;onSave:SaveFollow
}){
 const [stage,setStage]=useState(entry.stage),[date,setDate]=useState(entry.nextContact??'');
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(){
  setBusy(true);setError('');
  try{
   await onSave(entry,stage,date||null,{expected_close:entry.expectedClose??null,lost_reason:entry.lostReason??null});
   onClose();
  }catch(e){setError((e as Error).message);setBusy(false)}
 }
 const closing=(stage==='accepted'||stage==='rejected')&&stage!==entry.stage;
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose()}}>
  <DialogContent className="quick-follow">
   <DialogHeader><DialogTitle>Etapa y próximo contacto</DialogTitle>
    <DialogDescription>{entry.client.details.name} · {entry.folio??'Lead sin cotización'}</DialogDescription>
   </DialogHeader>
   <CrmOwnershipNotice client={entry.client} currentUserId={currentUserId}/>
   <form className="crm-form" onSubmit={e=>{e.preventDefault();void submit()}}>
    <FollowFields {...{stage,date,setStage,setDate,busy}}/>
    {error&&<p role="alert" className="crm-error">{error}</p>}
    <footer><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancelar</Button>
     <Button type="submit" disabled={busy||stage===entry.stage&&date===(entry.nextContact??'')}>{busy?'Guardando…':closing?'Revisar cierre':'Guardar cambios'}</Button></footer>
   </form>
  </DialogContent>
 </Dialog>
}

export function CrmDetail({initialPanel='overview',entry,related,onActivity,source,onClose,onSave,onQuote,onPreview,onProfile,onAssigned,onProgress,onLogistics,onDelete,quoteDisabled,currentUserId=''}:{initialPanel?:CrmPanel|'timing';onActivity:(id:string,at:string)=>void;onDelete?:()=>void;currentUserId?:string;entry:CrmEntry;related:CrmEntry[];source:CrmSource;onClose:()=>void;onSave:(entry:CrmEntry,stage:CrmStage,date:string|null,closing?:ClosingFields)=>Promise<void>;onQuote?:(client:ClientRecord)=>void;onPreview?:(quote:SavedQuote)=>void;onProfile:(profile:ContactProfile)=>void;onAssigned:()=>Promise<void>;onProgress:()=>Promise<void>;onLogistics:()=>void;quoteDisabled:boolean}){
 const [assigning,setAssigning]=useState(false);
 const [panel,setPanel]=useState<CrmPanel>(initialPanel==='timing'?'overview':initialPanel);
 const [stage,setStage]=useState(entry.stage),[date,setDate]=useState(entry.nextContact??''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [expectedClose,setExpectedClose]=useState(entry.expectedClose??''),[lostReason,setLostReason]=useState(entry.lostReason??'');
 const [notesDone,setNotesDone]=useState(0);
 const [notes,setNotes]=useState<CrmNote[]>([]),[total,setTotal]=useState(0),[note,setNote]=useState(''),[noteLoading,setNoteLoading]=useState(true),[noteBusy,setNoteBusy]=useState(false),[noteError,setNoteError]=useState('');
 const customer=entry.client.details;
 const timing=<section className="crm-detail-section followup-history">
  <h3>Tiempo y seguimiento</h3>
  <MailTimeline entry={entry} onReviewed={onProgress}/>
  {entry.quoteId&&onPreview&&<Button disabled={busy} variant="outline" onClick={()=>void preview(entry.quoteId!)}><FileText/>Ver propuesta y enviar por correo</Button>}
  <TimingSummary entry={entry} detail/>
  <EmailFollowup entry={entry} source={source} onSaved={onProgress}/>
  <SendFollowup entry={entry} source={source} onSaved={onProgress}/>
  {(entry.stage==='visit'||entry.stage==='accepted')&&<Button variant="outline" onClick={onLogistics}>Abrir Logística CRM</Button>}
 </section>;
 useEffect(()=>{let active=true;source.notes(entry.client.id,0,step=>{if(active)setNotesDone(step)}).then(r=>{if(active){setNotes(r.notes);setTotal(r.total)}}).catch(e=>{if(active)setNoteError(e.message)}).finally(()=>{if(active)setNoteLoading(false)});return()=>{active=false}},[source,entry.client.id]);
 async function save(){setBusy(true);setError('');try{await onSave(entry,stage,date||null,{expected_close:expectedClose||null,lost_reason:lostReason.trim()||null});onClose()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 async function addNote(){setNoteBusy(true);setNoteError('');try{const result=await source.addNote(entry.client.id,note.trim());onActivity(entry.client.id,result.note.created_at);setNotes(rows=>[result.note,...rows]);setTotal(n=>n+1);setNote('')}catch(e){setNoteError((e as Error).message)}finally{setNoteBusy(false)}}
 async function moreNotes(reset=false){setNotesDone(0);setNoteLoading(true);setNoteError('');try{const result=await source.notes(entry.client.id,reset?0:notes.length,setNotesDone);setNotes(rows=>reset?result.notes:[...rows,...result.notes.filter(n=>!rows.some(r=>r.id===n.id))]);setTotal(result.total)}catch(e){setNoteError((e as Error).message)}finally{setNoteLoading(false)}}
 async function preview(id:string){if(!onPreview)return;setBusy(true);setError('');try{onPreview(await source.quote(id));onClose()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 return <Dialog open onOpenChange={open=>{if(!open&&!busy&&!noteBusy&&!assigning)onClose()}}><DialogContent className="crm-detail-dialog">
  <DialogHeader className="profile-heading"><ClientAvatar name={customer.name}/><div><DialogTitle>{customer.name}</DialogTitle><DialogDescription>{entry.folio??'Lead sin cotización'} · {customer.commune||'Comuna por completar'}</DialogDescription></div>
   <div className="profile-value"><span>{crmStages[entry.stage]}</span>{entry.amount!==null&&<strong>{money(entry.amount)}</strong>}</div>
  </DialogHeader>
  <CrmOwnershipNotice client={entry.client} currentUserId={currentUserId}/>
  <div className="crm-profile-layout"><aside className="crm-profile-sidebar">
   <section className="crm-detail-section"><h3>Contacto</h3><p>{customer.email||'Sin correo electrónico'}</p><p>{customer.phone||'Sin teléfono'}</p><p>{customer.address||'Dirección por completar'}</p><ContactLinks entry={entry}/><div className="deal-quote">{onQuote&&<Button disabled={busy||noteBusy||assigning||quoteDisabled} onClick={()=>{onQuote(entry.client);onClose()}}><Plus size={16}/>{entry.kind==='lead'?'Cotizar':'Cotizar otro proyecto'}</Button>}{quoteDisabled&&<p className="crm-field-help">Termina o guarda el borrador actual antes de iniciar otra cotización.</p>}</div></section>
   <details className="deal-management"><summary>Responsable y ficha comercial</summary>
   <CrmReassign entry={entry} source={source} disabled={busy||noteBusy} onAssigned={onAssigned} onBusy={setAssigning}/>
   <CrmContactProfile initialSource={channelOf(entry)} clientId={entry.client.id} profile={entry.contactProfile??null} source={source} onSaved={onProfile}/>
   </details>
   {onDelete&&<Button variant="outline" className="crm-delete-lead" disabled={busy||noteBusy||assigning} onClick={onDelete}><Archive size={16}/>{entry.kind==='project'?'Abandonar proyecto':'Marcar como abandonado'}</Button>}
  </aside><div className="crm-profile-content">
   <nav className="crm-detail-tabs" aria-label="Ficha del cliente">{([['overview','Seguimiento'],['messages','Mensajes'],['tasks','Tareas'],['notes','Notas'],['activity','Actividad']] as const).map(([id,label])=><button key={id} aria-current={panel===id?'page':undefined} onClick={()=>setPanel(id)}>{label}{id==='notes'&&<span>{total}</span>}</button>)}</nav>
   {error&&<p className="crm-error" role="alert">{error}</p>}
   {panel==='overview'&&<>
    {initialPanel==='timing'&&timing}
    <form className="crm-detail-section crm-form deal-follow" onSubmit={e=>{e.preventDefault();void save()}}><h3>Seguimiento de {entry.folio??'este lead'}</h3><FollowFields {...{stage,date,setStage,setDate,busy}}/><label>Fecha estimada de cierre<input type="date" disabled={busy} value={expectedClose} onChange={e=>setExpectedClose(e.target.value)}/></label>{(stage==='rejected'||!!lostReason)&&<label>Motivo de pérdida<textarea rows={3} maxLength={500} disabled={busy} value={lostReason} onChange={e=>setLostReason(e.target.value)} placeholder="Ej.: presupuesto, factibilidad o proyecto postergado"/><span className="crm-field-help">Puedes editar el motivo al reabrir la oportunidad.</span></label>}<p className="crm-field-help">Puedes elegir cualquier etapa. El cambio conserva las cotizaciones y su historial de envíos.</p><Button disabled={busy||noteBusy||assigning} type="submit"><Check size={16}/>{busy?'Guardando…':'Guardar seguimiento'}</Button></form>
    {initialPanel!=='timing'&&timing}

    {entry.intake?.map(item=><SolarInfo key={item.id} item={item}/>)}
    <section className="crm-detail-section"><h3>Proyectos del cliente</h3>{related.filter(e=>e.kind==='project').map(project=><article className="crm-related-project" key={project.id}><div><strong>{project.folio}</strong><span>{crmStages[project.stage]} · {project.revisions} {project.revisions===1?'versión':'versiones'}</span></div><strong>{money(project.amount??0)}</strong>{onPreview&&project.quoteId&&<Button variant="outline" disabled={busy||noteBusy||assigning} onClick={()=>void preview(project.quoteId!)}><FileText size={15}/>Ver cotización</Button>}</article>)}{!related.some(e=>e.kind==='project')&&<p>El cliente todavía no tiene una propuesta guardada.</p>}</section>
   </>}
   {panel==='messages'&&<Conversation key={entry.client.id} entry={entry} archive={!!source.archive}/>}
   {panel==='tasks'&&<CrmTasks onActivity={onActivity} currentUserId={currentUserId} source={source} clients={[entry.client]} clientId={entry.client.id} compact/>}
   {panel==='activity'&&<CrmActivity source={source} clientId={entry.client.id}/>}
   {panel==='notes'&&<section className="crm-detail-section crm-notes"><h3>Historial de notas</h3><p className="crm-field-help">El mismo historial que aparece en Clientes, compartido entre sus proyectos.</p><form onSubmit={e=>{e.preventDefault();void addNote()}}><label><span className="sr-only">Nueva nota</span><textarea aria-label="Nueva nota" maxLength={4000} rows={4} placeholder="Registra acuerdos, necesidades y próximos pasos…" value={note} disabled={noteBusy} onChange={e=>setNote(e.target.value)}/></label><Button type="submit" disabled={noteBusy||noteLoading||busy||assigning||!note.trim()}>{noteBusy?'Guardando…':'Agregar nota'}</Button></form>{noteError&&<div role="alert" className="crm-error">{noteError}<button onClick={()=>void moreNotes(true)}>Reintentar lectura</button></div>}{noteLoading&&<LoadProgress label="Cargando notas" done={notesDone} total={2}/>}<div className="crm-note-list">{notes.map(n=><article key={n.id}><div><strong>{n.author?.full_name||'Equipo Solvex'}</strong><time dateTime={n.created_at}>{new Date(n.created_at).toLocaleString('es-CL',{timeZone:'America/Santiago',dateStyle:'short',timeStyle:'short'})}</time></div><p>{n.body}</p></article>)}</div>{!noteLoading&&!notes.length&&!noteError&&<p className="crm-notes-empty">Registra el primer contacto para que el equipo pueda continuar el seguimiento.</p>}{notes.length<total&&<Button variant="outline" disabled={noteLoading} onClick={()=>void moreNotes()}>Ver notas anteriores</Button>}</section>}
  </div></div>
 </DialogContent></Dialog>;
}
