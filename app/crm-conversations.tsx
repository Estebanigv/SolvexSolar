'use client';
import {LoadProgress} from './load-progress';
import {SlimScroll} from './slim-scroll';

import {useEffect,useRef,useState} from 'react';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {LoaderCircle,FileText,Download,ArrowLeft,ArrowUpRight,AudioLines,Inbox,MessageCircle,Search} from 'lucide-react';
import {crmStages,type CrmEntry} from '@/lib/crm';
import {channelOf,type Intake} from '@/lib/crm-intake';
import {contactSources} from '@/lib/crm-work';
import {whatsappNumber,whatsappUrl} from '@/lib/document-share';
import {clientRef} from '@/lib/crm-pipeline';
import './crm-conversations.css';

type Row={channel?:string;client_id:string;sent_at:string;outgoing:boolean;preview:string;attachment:string|null;messages:number;audios:number};
type ChatFile={filename:string;size_bytes:number;matched_by:string};
type Message=Pick<Row,'sent_at'|'outgoing'|'attachment'>&{id:string;file?:ChatFile|null;body:string;has_audio:boolean;channel?:string;ad_ref?:string|null};
const fileLabels:Record<string,string>={voice:'Nota de voz',image:'Imagen',document:'Documento',video:'Video',other:'Adjunto'};
const format=(options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',...options});
const dayFormat=format({day:'numeric',month:'long',year:'numeric'});
const timeFormat=format({hour:'2-digit',minute:'2-digit',hour12:false});
const shortFormat=format({day:'numeric',month:'short'});
const day=(date:string)=>dayFormat.format(new Date(date));
const clean=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

async function readAll<T,>(client:string,signal:AbortSignal,review:boolean,progress:(done:number)=>void){
  const items:T[]=[];
  for(;;){
    const params=new URLSearchParams({offset:String(items.length)});
    if(client)params.set(review?'review':'client',client);
    const response=await fetch('/api/crm/conversations?'+params,{cache:'no-store',signal});
    if(!response.ok)throw Error();
    if(!items.length)progress(2);
    const page:T[]=await response.json();
    items.push(...page);
    if(page.length<200)return items;
  }
}
function useArchive<T>(client:string,enabled:boolean,review=false){
  const [state,setState]=useState<{items?:T[];error?:boolean}>({});
  const [attempt,retry]=useState(0),[done,setDone]=useState(1);
  useEffect(()=>{
    if(!enabled)return;
    const controller=new AbortController();
    let busy=false;
    function refresh(){
      if(busy||controller.signal.aborted)return;
      busy=true;
      readAll<T>(client,controller.signal,review,step=>{if(!controller.signal.aborted)setDone(step)}).then(items=>{
        if(!controller.signal.aborted)setState(prev=>JSON.stringify(prev.items)===JSON.stringify(items)?prev:{items});
    }).catch(()=>{if(!controller.signal.aborted)setState({error:true})}).finally(()=>{busy=false});
    }
    refresh();
    const timer=setInterval(()=>{if(!document.hidden)refresh()},45000);
    return ()=>{clearInterval(timer);controller.abort()};
  },[client,enabled,attempt,review]);
  return {...state,done,again:()=>{setDone(1);setState({});retry(n=>n+1)}};
}
function Loading({error,again,done}:{done:number;error?:boolean;again:()=>void}){
  return <div className="svx-blank" role="status">{error?<><strong>No se pudo abrir el historial.</strong><button onClick={again}>Volver a intentar</button></>:<LoadProgress done={done} total={3} label={done===1?'Buscando conversaciones':'Reuniendo mensajes'}/>}</div>;
}
const PdfPreview=dynamic(()=>import('./bill-pdf-preview'),{ssr:false,loading:()=> <p role="status">Cargando visor…</p>});
function FilePreview({url,name,photo}:{url:string;name:string;photo:boolean}){
  const [pdf,setPdf]=useState<File>();
  const [failed,setFailed]=useState(false);
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    if(photo)return;
    const controller=new AbortController();
    fetch(url,{cache:'no-store',signal:controller.signal}).then(async response=>{
      if(!response.ok||response.headers.get('content-type')!=='application/pdf')throw Error();
      const blob=await response.blob();
      if(!controller.signal.aborted)setPdf(new File([blob],name,{type:blob.type}));
    }).catch(()=>{if(!controller.signal.aborted)setFailed(true)});
    return ()=>controller.abort();
  },[url,name,photo]);
  if(failed)return <p role="alert">Archivo no disponible. Vuelve a abrir la conversación.</p>;
  return <>
    {!pdf&&!ready&&<span className="svx-loading" role="status"><LoaderCircle className="svx-spin" size={18}/> Cargando archivo…</span>}
    {photo?<Image unoptimized width={1100} height={850} src={url} alt={name} onLoad={()=>setReady(true)} onError={()=>setFailed(true)}/>:pdf&&<PdfPreview file={pdf} attachment/>}
  </>;
}
function Attachment({message:m}:{message:Message}){
  const [open,setOpen]=useState(false);
  const [status,setStatus]=useState<'loading'|'ready'|'failed'>('loading');
  const [attempt,setAttempt]=useState(0);
  const file=m.file!;
  const url='/api/crm/conversations/file?message='+encodeURIComponent(m.id);
  const kb=file.size_bytes/1024;
  const size=kb<1024?Math.ceil(kb)+' KB':(kb/1024).toFixed(1).replace('.',',')+' MB';
  const isPhoto=m.attachment==='image';
  const preview=isPhoto||file.filename.toLowerCase().endsWith('.pdf');
  const show=(e:React.MouseEvent)=>{if(preview&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey){e.preventDefault();setOpen(true)}};
  return <div className="svx-attachment">
    {open&&<Dialog open onOpenChange={setOpen}><DialogContent className="svx-viewer">
      <DialogHeader><DialogTitle>{isPhoto?'Foto de WhatsApp':'Documento de WhatsApp'}</DialogTitle><DialogDescription>{file.filename}</DialogDescription></DialogHeader>
      <FilePreview url={url} name={file.filename} photo={isPhoto}/>
      <a href={url} target="_blank" rel="noreferrer">Abrir original en otra pestaña <ArrowUpRight size={16}/></a>
    </DialogContent></Dialog>}
    {isPhoto&&<a href={url} onClick={show} target="_blank" rel="noreferrer" className="svx-photo" aria-label="Abrir imagen original">
      {status==='loading'&&<span role="status" className="svx-loading"><LoaderCircle className="svx-spin" size={18}/> Cargando foto…</span>}
      {status==='failed'&&<span>Vista previa no disponible</span>}
      <Image key={attempt} unoptimized width={300} height={204} loading="lazy" alt="Imagen de la conversación"
        src={url+'&thumb=1&v='+attempt} style={{opacity:status==='ready'?1:0}}
        onLoad={()=>setStatus('ready')} onError={()=>setStatus('failed')}/>
    </a>}
    {status==='failed'&&<button onClick={()=>{setStatus('loading');setAttempt(n=>n+1)}}>Reintentar</button>}
    <div className="svx-file-row">
      {!isPhoto&&<FileText size={24} aria-hidden/>}
      <a target="_blank" rel="noreferrer" href={url} onClick={show}>
        <strong>{isPhoto?'Ver original':file.filename}</strong>
        <span>{file.filename.split('.').pop()?.toUpperCase()} · {size}</span>
      </a>
      <a aria-label={'Descargar '+file.filename} title="Descargar" href={url+'&download=1'} download><Download size={17}/></a>
    </div>
    {file.matched_by==='gallery'&&<em>Álbum · Orden aproximado</em>}
  </div>;
}

function VoicePlayer({message:m}:{message:Message}){
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  return <><audio controls preload="none" aria-label={'Nota de voz del '+day(m.sent_at)}
    src={'/api/crm/conversations/audio?message='+encodeURIComponent(m.id)}
    onPlay={({currentTarget})=>{setBusy(currentTarget.readyState<currentTarget.HAVE_FUTURE_DATA);setFailed(false)}}
    onWaiting={({currentTarget})=>setBusy(!currentTarget.paused)}
    onCanPlay={()=>setBusy(false)} onPlaying={()=>setBusy(false)} onPause={()=>setBusy(false)}
    onError={()=>{setBusy(false);setFailed(true)}}/>
    {busy&&<span role="status" className="svx-loading"><LoaderCircle size={14} className="svx-spin"/> Cargando audio…</span>}
    {failed&&<em role="alert">No se pudo cargar el audio.</em>}
  </>;
}

const sample=['Hola, ¿pueden cotizar paneles para mi casa?','¡Hola! Claro. ¿Nos puedes compartir tu consumo mensual de luz?','Sí, tengo la última boleta. ¿Podemos agendar una visita?'];
function demoMessages(updatedAt:string){
  return sample.map((body,i):Message=>({id:String(i),sent_at:new Date(Date.parse(updatedAt)-(2-i)*120000).toISOString(),body,outgoing:i===1,attachment:null,has_audio:false}));
}
export function Conversation({entry,archive,onOpen,onBack}:{entry:CrmEntry;archive:boolean;onOpen?:(entry:CrmEntry)=>void;onBack?:()=>void}){
  return <Thread entry={entry} archive={archive} onOpen={onOpen} onBack={onBack}/>;
}
type ReviewSource=Pick<Intake,'id'|'received_at'|'customer'>&{linked?:boolean};
export function ReviewConversation({item,archive}:{item:ReviewSource;archive:boolean}){
  return <Thread key={item.id} review={item} archive={archive}/>;
}
type ThreadProps=({entry:CrmEntry;review?:never}|{entry?:never;review:ReviewSource}) & {
  archive:boolean;onOpen?:(entry:CrmEntry)=>void;onBack?:()=>void;
};
function Thread({entry,review,archive,onOpen,onBack}:ThreadProps){
  const {name,phone}=entry?entry.client.details:review.customer;
  const {items,error,again,done}=useArchive<Message>(entry?entry.client.id:review.id,archive,!!review&&!review.linked);
  const [draft,setDraft]=useState('');
  const [query,setQuery]=useState('');
  const [showSearch,setShowSearch]=useState(false);
  const [media,setMedia]=useState('all');
  const scroll=useRef<HTMLDivElement>(null);
  const data=archive?items:demoMessages(entry?entry.updatedAt:review.received_at);
  const messages=data?.filter(row=>(media==='all'||(media==='voice'?row.has_audio:row.attachment===media&&row.file))&&clean(row.body+' '+(row.file?.filename??'')).includes(clean(query.trim())));
  const number=whatsappNumber(phone);
  const valid=entry&&number&&!entry.intake?.some(r=>r.solar.invalidWhatsapp&&r.customer.phone.replace(/\D/g,'').slice(-9)===number.slice(-9));
  const href=valid&&archive?whatsappUrl(phone,draft.trim()):null;
  const campaign=entry?.intake?.find(r=>r.solar.campaign)?.solar.campaign;
  const loaded=!!items;
  useEffect(()=>{
    const box=scroll.current;
    if(box)box.scrollTop=query||media!=='all'?0:box.scrollHeight;
  },[loaded,query,media]);
  return <section className="svx-thread" aria-label={'Conversación con '+name}>
    <div className="svx-thread-head">
      {onBack&&<button className="svx-back" aria-label="Volver a conversaciones" onClick={onBack}><ArrowLeft size={18}/></button>}
      {entry?<div><strong>{name}</strong><small>{phone||'Sin teléfono'} · {crmStages[entry.stage]}</small></div>:<div><strong>{archive?'Historial de WhatsApp':'Conversación de ejemplo'}</strong><small>Solo lectura</small></div>}
      <button aria-label="Buscar en la conversación" aria-pressed={showSearch} onClick={()=>{setQuery('');setShowSearch(!showSearch)}}><Search size={17}/></button>
      {entry&&onOpen&&<button onClick={()=>onOpen(entry)}>Ficha <ArrowUpRight size={15}/></button>}
    </div>
    {showSearch&&<input type="search" className="svx-find" aria-label="Buscar en los mensajes" placeholder="Buscar en los mensajes" value={query} onChange={e=>setQuery(e.target.value)}/>}
    {entry&&<div className="svx-origin">
      <span>{clientRef(entry.client.crm_number)} · {contactSources[channelOf(entry)]}{campaign?' · '+campaign:''}{entry.client.owner?.full_name?' · '+entry.client.owner.full_name:''}</span>
    </div>}
    {data?.some(r=>r.file||r.has_audio)&&<div className="svx-media-tabs" role="group" aria-label="Filtrar mensajes">
      {Object.entries({all:'Todo',image:'Fotos',document:'Documentos',voice:'Audios'}).map(([key,label])=>{
        const n=key==='all'?data.length:data.filter(r=>key==='voice'?r.has_audio:r.attachment===key&&r.file).length;
        return n>0&&<button key={key} aria-pressed={media===key} onClick={()=>setMedia(key)}>{key==='voice'&&<AudioLines size={14}/>}{label} {n}</button>;
      })}
    </div>}
    <div className="svx-log" ref={scroll}>
      {!messages?<Loading done={done} error={error} again={again}/>:!messages.length?<div className="svx-blank"><MessageCircle/>{data?.length?'Sin coincidencias.':'Esta ficha aún no tiene mensajes importados.'}</div>:messages.map((m,i)=><div key={m.id}>
        {(!i||day(messages[i-1].sent_at)!==day(m.sent_at))&&<div className="svx-day">{day(m.sent_at)}</div>}
        <article className={m.outgoing?'svx-bubble svx-out':'svx-bubble'}>
          {m.ad_ref&&<em>Meta Ads · Anuncio {m.ad_ref}</em>}
          {m.has_audio?<VoicePlayer message={m}/>:m.file?<Attachment message={m}/>:m.attachment&&<em>{fileLabels[m.attachment]} · Sin archivo verificado</em>}
          {m.body&&<p>{m.channel==='launchpro'&&m.attachment==='document'?m.body.replace(/^\d{13}_[a-zA-Z0-9-]+\.(pdf|docx)\s*/i,''):m.body}</p>}
          <small>{m.outgoing?'Equipo Solvex':'Cliente'} · {!archive?'Ejemplo':m.channel==='whatsapp'?'WhatsApp':'LaunchPro'} · <time dateTime={m.sent_at}>{timeFormat.format(new Date(m.sent_at))}</time></small>
        </article>
      </div>)}
    </div>
    {entry&&<div className="svx-compose">
      {href&&<div><textarea rows={1} maxLength={1500} aria-label="Preparar respuesta en WhatsApp" placeholder="Preparar respuesta…" value={draft} onChange={e=>setDraft(e.target.value)}/><a href={href} target="_blank" rel="noreferrer"><MessageCircle size={16}/> Abrir WhatsApp</a></div>}
      <small>{!archive?'Demostración con mensajes de ejemplo.':href?data?.some(r=>r.channel==='whatsapp')?'Recepción por WhatsApp. Confirma el envío en la aplicación.':'Historial importado. Confirma el envío en WhatsApp. Los envíos externos no se registran aquí.':'Sin número válido de WhatsApp para responder.'}</small>
    </div>}
  </section>;
}
export function Conversations({entries,archive,onOpen}:{entries:CrmEntry[];archive:boolean;onOpen:(entry:CrmEntry)=>void}){
  const {items,error,again,done}=useArchive<Row>('',archive);
  const [filter,setFilter]=useState('all');
  const [query,setQuery]=useState('');
  const [selected,setSelected]=useState('');
  const contacts=new Map<string,CrmEntry>();
  for(const e of entries){
    const current=contacts.get(e.client.id);
    if(!current||current.updatedAt<e.updatedAt)contacts.set(e.client.id,e);
  }
  const rows=archive?items:[...contacts.values()].map((e):Row=>({client_id:e.client.id,sent_at:e.updatedAt,outgoing:false,preview:sample[2],attachment:null,messages:3,audios:0}));
  if(!rows)return <Loading done={done} error={error} again={again}/>;
  const list=rows.flatMap(row=>{
    const e=contacts.get(row.client_id);
    if(!e||filter==='audio'&&!row.audios||filter==='incoming'&&row.outgoing)return [];
    const {name,phone,email}=e.client.details;
    const text=[name,phone,phone.replace(/\D/g,''),email,row.preview,e.client.owner?.full_name,clientRef(e.client.crm_number)].join(' ');
    if(!clean(text).includes(clean(query.trim())))return [];
    return [{row,e}];
  });
  const current=list.find(x=>x.e.client.id===selected);
  const active=current??list[0];
  return <div className={'svx-inbox'+(current?' svx-open':'')}>
    <aside>
      <div className="svx-title"><strong>Conversaciones</strong><span>{list.length}</span></div>
      <label><Search size={16}/><input type="search" aria-label="Buscar conversaciones" placeholder="Nombre, teléfono o último mensaje" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <div className="svx-switch">{[['all','Todas'],['incoming','Cliente escribió al final'],['audio','Audios']].map(([id,text])=><button key={id} aria-pressed={filter===id} onClick={()=>setFilter(id)}>{text}</button>)}</div>
      <SlimScroll className="svx-list" variant="inbox" label="Lista de conversaciones">{list.map(({row,e})=>{
        const {name}=e.client.details;
        return <button key={e.client.id} aria-current={active?.row===row?'true':undefined} onClick={()=>setSelected(e.client.id)}>
          <span className="svx-initials">{name.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase()}</span>
          <span><strong>{name}</strong><small>{row.channel==='whatsapp'?'WhatsApp · ':row.outgoing?'Equipo · ':''}{row.attachment==='document'?'Documento':row.preview||fileLabels[row.attachment??'']||'Mensaje'}</small>
          <small>{row.messages} {row.messages===1?'mensaje':'mensajes'}{row.audios?' · '+row.audios+' de voz':''}</small></span>
          <span className="svx-ref"><time>{shortFormat.format(new Date(row.sent_at))}</time><br/>{clientRef(e.client.crm_number)}</span>
        </button>;
      })}{!list.length&&<div className="svx-blank">Sin conversaciones para este filtro.</div>}</SlimScroll>
    </aside>
    {active?<Conversation key={active.e.client.id} entry={active.e} archive={archive} onOpen={onOpen} onBack={()=>setSelected('')}/>:<div className="svx-blank"><Inbox/>No hay mensajes para mostrar.</div>}
  </div>;
}
