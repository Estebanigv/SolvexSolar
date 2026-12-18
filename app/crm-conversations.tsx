'use client';

import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowUpRight,AudioLines,Inbox,MessageCircle,Search} from 'lucide-react';
import {crmStages,type CrmEntry} from '@/lib/crm';
import {channelOf} from '@/lib/crm-intake';
import {contactSources} from '@/lib/crm-work';
import {whatsappNumber,whatsappUrl} from '@/lib/document-share';
import {clientRef} from '@/lib/crm-pipeline';
import './crm-conversations.css';

type Row={channel?:string;client_id:string;sent_at:string;outgoing:boolean;preview:string;attachment:string|null;messages:number;audios:number};
type Message=Pick<Row,'sent_at'|'outgoing'|'attachment'>&{id:string;body:string;has_audio:boolean;channel?:string;ad_ref?:string|null};
const fileLabels:Record<string,string>={voice:'Nota de voz',image:'Imagen',document:'Documento',video:'Video',other:'Adjunto'};
const stamp=(date:string,options:Intl.DateTimeFormatOptions)=>new Date(date).toLocaleString('es-CL',{timeZone:'America/Santiago',...options});
const day=(date:string)=>stamp(date,{day:'numeric',month:'long',year:'numeric'});
const clean=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

async function readAll<T,>(client:string,signal:AbortSignal){
  const items:T[]=[];
  for(;;){
    const params=new URLSearchParams({offset:String(items.length)});
    if(client)params.set('client',client);
    const response=await fetch('/api/crm/conversations?'+params,{cache:'no-store',signal});
    if(!response.ok)throw Error();
    const page:T[]=await response.json();
    items.push(...page);
    if(page.length<200)return items;
  }
}
function useArchive<T>(client:string,enabled:boolean){
  const [state,setState]=useState<{items?:T[];error?:boolean}>({});
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    if(!enabled)return;
    const controller=new AbortController();
    let busy=false;
    function refresh(){
      if(busy||controller.signal.aborted)return;
      busy=true;
      readAll<T>(client,controller.signal).then(items=>{
      if(!controller.signal.aborted)setState(prev=>JSON.stringify(prev.items)===JSON.stringify(items)?prev:{items});
    }).catch(()=>{if(!controller.signal.aborted)setState({error:true})}).finally(()=>{busy=false});
    }
    refresh();
    const timer=setInterval(()=>{if(!document.hidden)refresh()},45000);
    return ()=>{clearInterval(timer);controller.abort()};
  },[client,enabled,attempt]);
  return {...state,again:()=>{setState({});retry(n=>n+1)}};
}
function Loading({error,again}:{error?:boolean;again:()=>void}){
  return <div className="svx-blank" role="status">{error?<><strong>No se pudo abrir el historial.</strong><button onClick={again}>Volver a intentar</button></>:'Cargando conversaciones…'}</div>;
}
const sample=['Hola, ¿pueden cotizar paneles para mi casa?','¡Hola! Claro. ¿Nos puedes compartir tu consumo mensual de luz?','Sí, tengo la última boleta. ¿Podemos agendar una visita?'];
function demoMessages(e:CrmEntry){
  return sample.map((body,i):Message=>({id:String(i),sent_at:new Date(Date.parse(e.updatedAt)-(2-i)*120000).toISOString(),body,outgoing:i===1,attachment:null,has_audio:false}));
}
export function Conversation({entry,archive,onOpen,onBack}:{entry:CrmEntry;archive:boolean;onOpen?:(entry:CrmEntry)=>void;onBack?:()=>void}){
  const {client}=entry;
  const {name,phone}=client.details;
  const {items,error,again}=useArchive<Message>(client.id,archive);
  const [draft,setDraft]=useState('');
  const [query,setQuery]=useState('');
  const [showSearch,setShowSearch]=useState(false);
  const [onlyAudio,setOnlyAudio]=useState(false);
  const scroll=useRef<HTMLDivElement>(null);
  const data=archive?items:demoMessages(entry);
  const messages=data?.filter(row=>(!onlyAudio||row.has_audio)&&clean(row.body).includes(clean(query.trim())));
  const number=whatsappNumber(phone);
  const valid=number&&!entry.intake?.some(r=>r.solar.invalidWhatsapp&&r.customer.phone.replace(/\D/g,'').slice(-9)===number.slice(-9));
  const href=valid&&archive?whatsappUrl(phone,draft.trim()):null;
  const campaign=entry.intake?.find(r=>r.solar.campaign)?.solar.campaign;
  useEffect(()=>{
    const box=scroll.current;
    if(box)box.scrollTop=query||onlyAudio?0:box.scrollHeight;
  },[items,query,onlyAudio]);
  return <section className="svx-thread" aria-label={'Conversación con '+name}>
    <div className="svx-thread-head">
      {onBack&&<button className="svx-back" aria-label="Volver a conversaciones" onClick={onBack}><ArrowLeft size={18}/></button>}
      <div><strong>{name}</strong><small>{phone||'Sin teléfono'} · {crmStages[entry.stage]}</small></div>
      <button aria-label="Buscar en la conversación" aria-pressed={showSearch} onClick={()=>{setQuery('');setShowSearch(!showSearch)}}><Search size={17}/></button>
      {onOpen&&<button onClick={()=>onOpen(entry)}>Ficha <ArrowUpRight size={15}/></button>}
    </div>
    {showSearch&&<input type="search" className="svx-find" aria-label="Buscar en los mensajes" placeholder="Buscar en los mensajes" value={query} onChange={e=>setQuery(e.target.value)}/>}
    <div className="svx-origin">
      <span>{clientRef(client.crm_number)} · {contactSources[channelOf(entry)]}{campaign?' · '+campaign:''}{client.owner?.full_name?' · '+client.owner.full_name:''}</span>
      {!!data?.some(r=>r.has_audio)&&<button aria-pressed={onlyAudio} onClick={()=>setOnlyAudio(!onlyAudio)}><AudioLines size={14}/> {onlyAudio?'Ver todo':'Audios'}</button>}
    </div>
    <div className="svx-log" ref={scroll}>
      {!messages?<Loading error={error} again={again}/>:!messages.length?<div className="svx-blank"><MessageCircle/>{data?.length?'Sin coincidencias.':'Esta ficha aún no tiene mensajes importados.'}</div>:messages.map((m,i)=><div key={m.id}>
        {(!i||day(messages[i-1].sent_at)!==day(m.sent_at))&&<div className="svx-day">{day(m.sent_at)}</div>}
        <article className={m.outgoing?'svx-bubble svx-out':'svx-bubble'}>
          {m.ad_ref&&<em>Meta Ads · Anuncio {m.ad_ref}</em>}
          {m.has_audio?<audio controls preload="none" aria-label={'Nota de voz del '+day(m.sent_at)} src={'/api/crm/conversations/audio?message='+encodeURIComponent(m.id)}/>:m.attachment&&<em>{fileLabels[m.attachment]} · Archivo no importado</em>}
          {m.body&&<p>{m.body}</p>}
          <small>{m.outgoing?'Equipo Solvex':'Cliente'} · {!archive?'Ejemplo':m.channel==='whatsapp'?'WhatsApp':'LaunchPro'} · <time dateTime={m.sent_at}>{stamp(m.sent_at,{hour:'2-digit',minute:'2-digit',hour12:false})}</time></small>
        </article>
      </div>)}
    </div>
    <div className="svx-compose">
      {href&&<div><textarea rows={1} maxLength={1500} aria-label="Preparar respuesta en WhatsApp" placeholder="Preparar respuesta…" value={draft} onChange={e=>setDraft(e.target.value)}/><a href={href} target="_blank" rel="noreferrer"><MessageCircle size={16}/> Abrir WhatsApp</a></div>}
      <small>{!archive?'Demostración con mensajes de ejemplo.':href?data?.some(r=>r.channel==='whatsapp')?'Recepción por WhatsApp. Confirma el envío en la aplicación.':'Historial importado. Confirma el envío en WhatsApp. Los envíos externos no se registran aquí.':'Sin número válido de WhatsApp para responder.'}</small>
    </div>
  </section>;
}
export function Conversations({entries,archive,onOpen}:{entries:CrmEntry[];archive:boolean;onOpen:(entry:CrmEntry)=>void}){
  const {items,error,again}=useArchive<Row>('',archive);
  const [filter,setFilter]=useState('all');
  const [query,setQuery]=useState('');
  const [selected,setSelected]=useState('');
  const contacts=new Map<string,CrmEntry>();
  for(const e of entries){
    const current=contacts.get(e.client.id);
    if(!current||current.updatedAt<e.updatedAt)contacts.set(e.client.id,e);
  }
  const rows=archive?items:[...contacts.values()].map((e):Row=>({client_id:e.client.id,sent_at:e.updatedAt,outgoing:false,preview:sample[2],attachment:null,messages:3,audios:0}));
  if(!rows)return <Loading error={error} again={again}/>;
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
      <div className="svx-list">{list.map(({row,e})=>{
        const {name}=e.client.details;
        return <button key={e.client.id} aria-current={active?.row===row?'true':undefined} onClick={()=>setSelected(e.client.id)}>
          <span className="svx-initials">{name.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase()}</span>
          <span><strong>{name}</strong><small>{row.channel==='whatsapp'?'WhatsApp · ':row.outgoing?'Equipo · ':''}{row.preview||fileLabels[row.attachment??'']||'Mensaje'}</small>
          <small>{row.messages} {row.messages===1?'mensaje':'mensajes'}{row.audios?' · '+row.audios+' de voz':''}</small></span>
          <span className="svx-ref"><time>{stamp(row.sent_at,{day:'numeric',month:'short'})}</time><br/>{clientRef(e.client.crm_number)}</span>
        </button>;
      })}{!list.length&&<div className="svx-blank">Sin conversaciones para este filtro.</div>}</div>
    </aside>
    {active?<Conversation key={active.e.client.id} entry={active.e} archive={archive} onOpen={onOpen} onBack={()=>setSelected('')}/>:<div className="svx-blank"><Inbox/>No hay mensajes para mostrar.</div>}
  </div>;
}
