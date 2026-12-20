'use client';

import {useEffect,useState} from 'react';
import {LoadProgress} from './load-progress';
import {ArrowUpRight,CheckCircle2,ChevronRight,FileText,Search} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {crmStages,type CrmEntry} from '@/lib/crm';
import {clientRef} from '@/lib/crm-pipeline';
import type {SavedQuote} from '@/lib/quote';
import type {CrmSource} from './crm';
import {ReviewConversation} from './crm-conversations';
import {OpenBills} from './workspace-access';
import './crm-quote-reviews.css';

type Version={id:string;folio:string;created_at:string;issued_at:string|null};
type Chat={id:string;name:string;verified:boolean;linked:boolean;folio:string|null};
export type ReviewItem={
  project_id:string;quote_id:string;client_id:string;reason:string;can_review:boolean;
  decision_note:string|null;reviewed_at:string|null;versions:Version[];chats:Chat[];
};
type Row=ReviewItem&{entry:CrmEntry};
type Props={
  source:CrmSource;entries:CrmEntry[];owner:string;count:number;
  onPreview?:(q:SavedQuote)=>void;onOpen:(entry:CrmEntry)=>void;refresh:()=>Promise<boolean>;
};
const day=(date:string)=>new Date(date).toLocaleDateString('es-CL',{timeZone:'America/Santiago'});
const clean=(s:string)=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const anchor=(row:ReviewItem)=>row.versions.find(v=>v.id===row.quote_id)!;

function ReviewDialog({item,source,onPreview,onOpen,close,done}:Pick<Props,'source'|'onPreview'|'onOpen'>&{
  item:Row;close:()=>void;done:(result:Pick<ReviewItem,'reviewed_at'|'decision_note'>)=>void;
}){
  const [chatIndex,setChat]=useState(0),[versionId,setVersion]=useState(item.quote_id);
  const [busy,setBusy]=useState(''),[note,setNote]=useState(''),[error,setError]=useState('');
  const chat=item.chats[chatIndex],version=item.versions.find(v=>v.id===versionId)??anchor(item);
  const {client,stage}=item.entry;
  async function preview(){
    setBusy('preview');setError('');
    try{const quote=await source.quote(version.id);onPreview?.(quote)}
    catch(e){setError((e as Error).message)}finally{setBusy('')}
  }
  async function finish(){
    if(!source.finishReview||!note.trim()||busy)return;
    setBusy('save');setError('');
    try{done(await source.finishReview(item.project_id,item.quote_id,note.trim()))}
    catch(e){setError((e as Error).message);setBusy('')}
  }
  return <Dialog open onOpenChange={open=>{if(!open&&!busy)close()}}>
    <DialogContent className="crm-dialog solar-review qr-dialog" data-history="true">
      <DialogHeader>
        <DialogTitle>{client.details.name} · {anchor(item).folio}</DialogTitle>
        <DialogDescription>{clientRef(client.crm_number)} · {client.owner?.full_name} · {crmStages[stage]}</DialogDescription>
        <p className="qr-reason">{item.reason}</p>
      </DialogHeader>
      <div className="qr-history">
        {item.chats.length>1&&<select aria-label="Conversación" value={chatIndex} onChange={e=>setChat(Number(e.target.value))}>
          {item.chats.map((c,i)=><option key={c.id} value={i}>{c.verified?'Vinculada':'Posible coincidencia'} · {c.name}</option>)}
        </select>}
        {chat?<>{!chat.verified&&<p className="qr-reason"><b>Posible coincidencia por {chat.folio?'folio '+chat.folio:'teléfono'}</b> · {chat.name} · {chat.linked?'Vinculada a otra ficha':'Sin vincular'}. Confirma la identidad antes de usar estos datos.</p>}
          <ReviewConversation archive={!!source.archive} item={{id:chat.id,linked:chat.linked,received_at:version.created_at,customer:{...client.details,name:chat.name||client.details.name}}}/>
        </>:<p className="qr-empty">Sin conversación vinculada ni coincidencias verificables por teléfono o folio. Revisa las versiones guardadas y otros canales.</p>}
      </div>
      <div className="review-decision">
        <h3>Documentos de la cotización</h3>
        <select aria-label="Versión guardada" value={version.id} onChange={e=>setVersion(e.target.value)} disabled={!!busy}>
          {item.versions.map(v=><option key={v.id} value={v.id}>{v.folio} · {day(v.created_at)}{v.id===item.quote_id?' · En revisión':''}</option>)}
        </select>
        <p>{version.issued_at?'Emitida el '+day(version.issued_at):'Sin emisión registrada'}. La versión guardada por sí sola no acredita el envío.</p>
        {onPreview&&<Button variant="outline" onClick={preview} disabled={!!busy}><FileText size={16}/>{busy==='preview'?'Abriendo…':'Ver propuesta guardada'}</Button>}
        {source.archive&&<OpenBills key={version.id} quoteId={version.id}/>}
        <hr/>
        {item.reviewed_at?<><h3>Revisada el {day(item.reviewed_at)}</h3><p className="qr-note">{item.decision_note}</p></>:item.can_review?<>
          <label htmlFor="review-note">Conclusión de la revisión</label>
          <textarea id="review-note" value={note} onChange={e=>setNote(e.target.value)} maxLength={1500} rows={3} placeholder="¿Qué confirmaste y cuál es el próximo paso?"/>
          <p>La conclusión quedará registrada. Para cambiar la etapa, abre la ficha.</p>
          <Button disabled={!!busy||!note.trim()} onClick={finish}><CheckCircle2 size={16}/>{busy==='save'?'Guardando…':'Marcar como revisada'}</Button>
        </>:<p>Asignada a Daniel · Solo lectura</p>}
        {error&&<p role="alert">{error}</p>}
        <Button variant="outline" disabled={!!busy} onClick={()=>onOpen(item.entry)}>Abrir ficha <ArrowUpRight size={16}/></Button>
      </div>
    </DialogContent>
  </Dialog>;
}

export function QuoteReviews({source,entries,owner,count,onOpen,onPreview,refresh}:Props){
  const [items,setItems]=useState<ReviewItem[]>(),[active,setActive]=useState('');
  const [done,setDone]=useState(0);
  const [query,setQuery]=useState(''),[closed,setClosed]=useState(false),[attempt,retry]=useState(0);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  useEffect(()=>{
    if(!source.reviews)return;
    const controller=new AbortController();
    source.reviews(controller.signal,step=>{if(!controller.signal.aborted)setDone(step)}).then(rows=>{
      if(!controller.signal.aborted){setItems(rows);setError('')}
    }).catch(e=>{if(!controller.signal.aborted)setError(e.message)});
    return ()=>controller.abort();
  },[source,count,attempt,entries]);
  const projects=new Map(entries.filter(e=>e.kind==='project').map(e=>[e.id,e]));
  const rows=(items??[]).flatMap(item=>{
    const entry=projects.get(item.project_id);
    return entry&&entry.client.id===item.client_id&&anchor(item)?[{...item,entry}]:[];
  });
  const selected=rows.find(r=>r.project_id===active);
  const filtered=rows.filter(r=>!owner||r.entry.client.owner_id===owner);
  const pending=filtered.filter(r=>!r.reviewed_at).length;
  const matches=filtered.filter(r=>!!r.reviewed_at===closed&&clean([r.entry.client.details.name,clientRef(r.entry.client.crm_number),r.entry.client.owner?.full_name,
    r.reason,r.decision_note,...r.versions.map(v=>v.folio)].join(' ')).includes(clean(query.trim())))
    .sort((a,b)=>closed?b.reviewed_at!.localeCompare(a.reviewed_at!):anchor(a).created_at.localeCompare(anchor(b).created_at));
  return <section className="qr-list" aria-label="Revisión de cotizaciones">
    <header><div><h2>Revisión de cotizaciones</h2><p>Asignadas a Daniel · {closed?'Revisadas recientemente':'Más antiguas primero'}</p></div>
      <div className="qr-switch"><button aria-pressed={!closed} onClick={()=>setClosed(false)}>Pendientes {pending}</button>
        <button aria-pressed={closed} onClick={()=>setClosed(true)}>Revisadas {filtered.length-pending}</button></div>
      <label><Search size={17}/><input type="search" aria-label="Buscar cotizaciones" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Cliente, folio o motivo"/></label>
    </header>
    {notice&&<p role="status">{notice}</p>}
    {error?<p role="alert">{error} <Button variant="outline" onClick={()=>{setError('');setDone(0);retry(x=>x+1)}}>Reintentar</Button></p>:!items?<LoadProgress label="Cargando revisiones" done={done} total={2}/>:<>
      {rows.length!==items.length&&<p role="alert">Hay proyectos que cambiaron. Actualiza el CRM para volver a consultar las fichas.</p>}
      {!matches.length&&<p className="qr-empty">{query||owner?'Sin resultados para estos filtros.':closed?'Aún no hay revisiones cerradas.':'No quedan cotizaciones pendientes.'}</p>}
      {matches.map(r=><button className="qr-row" key={r.project_id} onClick={()=>{setActive(r.project_id);setNotice('')}}>
        <span><small>{anchor(r).folio} · {day(anchor(r).created_at)}</small><strong>{r.entry.client.details.name}</strong><small>{clientRef(r.entry.client.crm_number)} · {r.entry.client.owner?.full_name}</small></span>
        <span>{r.decision_note??r.reason}</span>
        <span><b data-type={r.chats[0]?.verified?'direct':r.chats.length?'possible':'none'}>{r.chats[0]?.verified?'Chat vinculado':r.chats.length?'Posible coincidencia':'Sin chat'}</b>
          <small>{r.versions.length===1?'1 versión':r.versions.length+' versiones'} · {crmStages[r.entry.stage]}</small></span><ChevronRight size={17}/>
      </button>)}
    </>}
    {selected&&<ReviewDialog key={selected.project_id} item={selected} source={source} onPreview={onPreview} onOpen={onOpen} close={()=>setActive('')}
      done={result=>{setItems(list=>list?.map(r=>r.project_id===active?{...r,...result}:r));setActive('');setNotice(anchor(selected).folio+' quedó revisada.');void refresh()}}/>}
  </section>;
}
