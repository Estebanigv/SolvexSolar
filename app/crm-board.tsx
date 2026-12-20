'use client';
import {useRef,useState,useEffect,useMemo} from 'react';
import {DropdownMenu as Menu} from 'radix-ui';
import {ArrowUp,Check,Ellipsis,CalendarClock,MessagesSquare,NotebookPen,ListChecks,PanelRightOpen,CalendarDays,ChevronDown,ChevronLeft,ChevronRight,Clock3,Mail,MapPin,MessageCircle,Phone,Plus,Archive,TriangleAlert} from 'lucide-react';
import {CrmOwnerBadge} from './crm-ownership';
import {activitySignal,contactIndicator,type SignalFilter} from '@/lib/crm-views';
import {STALE_DAYS,WAIT_DAYS,attentionReason,pendingFollowup,clientRef,daysBetween,shortDate,quoteTimestamp} from '@/lib/crm-pipeline';
import {crmStages,type CrmEntry,type CrmStage} from '@/lib/crm';
import {channelOf,investment} from '@/lib/crm-intake';
import {contactSources} from '@/lib/crm-work';
import {money} from '@/lib/quote';
import {chileDate} from '@/lib/quote-history';

export function ContactLinks({entry,compact=false}:{entry:CrmEntry;compact?:boolean}){
 const {name,email,phone}=entry.client.details;
 const digits=phone.replace(/\D/g,'');
 const whatsapp=digits.length===9?'56'+digits:digits;
 const invalid=entry.intake?.some(r=>r.solar.invalidWhatsapp&&r.customer.phone.replace(/\D/g,'').slice(-9)===digits.slice(-9));
 return <div className={compact?'deal-links':'crm-contact-links'}>
  {digits.length>=8&&<a aria-label={'Llamar a '+name} title={'Llamar a '+name} href={'tel:'+phone.replace(/[^\d+]/g,'')}><Phone size={15}/>{!compact&&'Llamar'}</a>}
  {whatsapp.length>=8&&!invalid&&<a aria-label={'WhatsApp de '+name} title={'WhatsApp de '+name} href={'https://wa.me/'+whatsapp} target="_blank" rel="noreferrer"><MessageCircle size={16}/>{!compact&&'WhatsApp'}</a>}
  {email&&<a aria-label={'Correo de '+name} title={'Correo de '+name} href={'mailto:'+email}><Mail size={16}/>{!compact&&'Correo'}</a>}
 </div>
}
const signalOptions=[
 {key:'all',label:'Todos los colores',range:''},
 {key:'green',label:'Verde',range:`0–${WAIT_DAYS-1} días`},
 {key:'yellow',label:'Amarillo',range:`${WAIT_DAYS}–${STALE_DAYS-1} días`},
 {key:'red',label:'Rojo',range:`${STALE_DAYS}+ días`},
 {key:'closed',label:'Cerradas',range:''},
] as const;

export function PipelineLegend({groups,signal,onSignal,loading}:{
 groups:Record<SignalFilter,CrmEntry[]>;signal:SignalFilter;onSignal:(tone:SignalFilter)=>void;loading:boolean;
}){
 return <div className="pipeline-legend">
  <div className="signal-filters" role="group" aria-label="Filtrar por semáforo de gestión">
   <span>Semáforo</span>
   {signalOptions.map(({key,label,range})=>
    <button key={key} type="button" data-signal={key} title={range?label+' · '+range+' sin gestión':label} aria-pressed={signal===key}
     onClick={()=>onSignal(signal===key?'all':key)}>
     {signal===key&&<Check size={15} strokeWidth={3} aria-hidden="true"/>}
     <b>{key==='all'?<>Todos<span> los colores</span></>:label}</b>{range&&<span> {range}</span>} <strong>{loading?'—':groups[key].length}</strong>
    </button>
   )}
  </div>
  <details>
   <summary>Leyenda de colores <ChevronDown size={15} aria-hidden="true"/></summary>
   <div className="pipeline-guide">
   <strong>Color de la línea superior de cada etapa</strong>
   <ul>{Object.entries(crmStages).map(([key,label])=>
    <li className="crm-legend-stage" key={key} data-stage={key}>{label}</li>
   )}</ul>
   <strong>Semáforo de gestión</strong>
   <p>{signalOptions.filter(item=>item.range).map(item=>item.label+' '+item.range).join(' · ')}</p>
   <p>Cuenta días calendario en horario de Chile desde el ingreso o la última gestión. Incluye seguimientos, cotizaciones, envíos y respuestas de correo registradas. Las notas, las tareas completadas y los mensajes enviados al cliente cuentan para todos sus proyectos.</p>
   <p>La etapa comercial no confirma un envío. Revisa el registro de envíos en la ficha. Las oportunidades ganadas o perdidas quedan en gris.</p>
  </div>
  </details>
 </div>
}

export function ActivitySignal({entry,today}:{entry:CrmEntry;today:string}){
 const {tone,label}=activitySignal(entry,today);
 return <span className="activity-signal" data-signal={tone} title={tone==='closed'?crmStages[entry.stage]:'Última gestión o ingreso · '+shortDate(chileDate(entry.updatedAt))}>{label}</span>;
}

export function NextStep({entry,today}:{entry:CrmEntry;today:string}){
 const alert=attentionReason(entry,today);
 const indicator=contactIndicator(entry,today);
 const date=entry.nextContact;
 const Icon=alert?TriangleAlert:CalendarDays;
 return <span className="deal-next" data-tone={alert?'alert':indicator.tone}>
  <Icon size={14}/>{alert||indicator.label}
  {alert&&date&&date>today&&<small>Próximo contacto el {shortDate(date)}</small>}
 </span>
}
function FollowButton({entry,today,busy,openAction}:Pick<Props,'today'|'busy'|'openAction'>&{entry:CrmEntry}){
 const kind=pendingFollowup(entry,today)?.kind;
 const review=kind==='response'||kind==='quote'||kind==='email';
 const label=review?'Revisar':entry.nextContact?'Editar fecha':'Agendar';
 return <button className="deal-follow-button" disabled={busy}
  onClick={()=>openAction(entry,review?'timing':'follow')}>
  <NextStep entry={entry} today={today}/>
  <b>{label}</b><span className="sr-only"> para {entry.client.details.name}</span>
 </button>
}
export function DealAge({entry,today}:{entry:CrmEntry;today:string}){
 const date=entry.lastQuotedAt??entry.client.created_at;
 if(!date)return null;
 const age=daysBetween(chileDate(date),today);
 return <time className="deal-age" title={quoteTimestamp(date)} dateTime={date}><Clock3 size={13}/><span>{entry.kind==='lead'?'Ingreso':'Cotización'} {age<=0?'hoy':age===1?'ayer':'hace '+age+' días'}</span></time>
}
export function DeleteLeadButton({entry,onDelete,busy,compact=false}:{
 entry:CrmEntry;onDelete?:(entry:CrmEntry)=>void;busy:boolean;compact?:boolean;
}){
 if(!onDelete)return null;
 const label=entry.kind==='project'?'Marcar como abandonado el proyecto '+entry.folio:'Marcar como abandonado a '+entry.client.details.name;
 return <button type="button" className={'crm-delete-lead'+(compact?' crm-card-delete':'')}
   disabled={busy} title={label} aria-label={label}
   onClick={()=>onDelete(entry)}><Archive size={16} aria-hidden="true"/>{!compact&&'Abandonar'}</button>;
}
export type CrmPanel='overview'|'messages'|'tasks'|'notes'|'activity';
export type OpenAction=(entry:CrmEntry,panel:CrmPanel|'follow'|'timing')=>void;

export function ClientAvatar({name}:{name:string}){
 const parts=name.trim().split(/\s+/);
 const initials=(parts[0][0]??'')+(parts.length>1?parts[1][0]:'');
 return <span className="deal-avatar" aria-hidden="true" data-color={name.length%5}>{initials.toUpperCase()}</span>
}

export function DealActions({entry,openAction,onDelete,busy}:Pick<Props,'openAction'|'onDelete'|'busy'>&{entry:CrmEntry}){
 return <Menu.Root>
  <Menu.Trigger type="button" className="deal-menu-trigger" disabled={busy} aria-label={'Acciones de '+entry.client.details.name} title="Acciones rápidas"><Ellipsis size={17}/>Acciones</Menu.Trigger>
  <Menu.Portal><Menu.Content className="deal-menu" align="end" sideOffset={4} collisionPadding={10}>
   <Menu.Label>{entry.folio||entry.client.details.name}</Menu.Label>
   <Menu.Item onSelect={()=>openAction(entry,'follow')}><CalendarClock/>Etapa y próximo contacto</Menu.Item>
   <Menu.Item onSelect={()=>openAction(entry,'messages')}><MessagesSquare/>Ver conversación</Menu.Item>
   <Menu.Item onSelect={()=>openAction(entry,'notes')}><NotebookPen/>Agregar nota</Menu.Item>
   <Menu.Item onSelect={()=>openAction(entry,'tasks')}><ListChecks/>Gestionar tareas</Menu.Item>
   <Menu.Item onSelect={()=>openAction(entry,'overview')}><PanelRightOpen/>Abrir ficha</Menu.Item>
   {onDelete&&<><Menu.Separator/><Menu.Item className="deal-archive" onSelect={()=>onDelete(entry)}><Archive/>Marcar como abandonado</Menu.Item></>}
  </Menu.Content></Menu.Portal>
 </Menu.Root>
}

type Props={
 openAction:OpenAction;
 onDelete?:(entry:CrmEntry)=>void;
 entries:CrmEntry[];today:string;stages:[string,string][];busy:boolean;
 select:(e:CrmEntry)=>void;start:(e:CrmEntry|null)=>void;drop:(stage:CrmStage,id:string)=>void;
 quote?:(e:CrmEntry)=>void;disabled:boolean;
};
export function DealBoard({entries,today,stages,busy,select,start,drop,quote,disabled,onDelete,openAction}:Props){
 const board=useRef<HTMLDivElement>(null);
 const navigation=useRef<HTMLDivElement>(null);
 const [target,setTarget]=useState('');
 const [edges,setEdges]=useState({prev:false,next:false});
 const [chosen,setChosen]=useState('');
 const [focus,setFocus]=useState('');
 const [range,setRange]=useState({first:0,last:-1});
 const columns=useMemo(()=>stages.map(([key,label])=>{
  const rows=entries.filter(e=>e.stage===key);
  const alerts=rows.filter(e=>attentionReason(e,today));
  return {key,label,rows,alerts,total:rows.reduce((sum,e)=>sum+(e.amount??0),0)};
 }),[entries,stages,today]);
 const mobile=stages.some(([key])=>key===chosen)?chosen:stages.find(([key])=>entries.some(e=>e.stage===key))?.[0]??stages[0]?.[0];
 const index=stages.findIndex(([key])=>key===mobile);
 useEffect(()=>{
  const el=board.current;if(!el)return;
  const toolbar=el.closest('.app-main')?.querySelector<HTMLElement>('.workspace-toolbar');
  const rail=navigation.current;
  const mobileLayout=window.matchMedia('(max-width:700px)');
  // El desplazamiento horizontal del tablero impide usar sticky en sus encabezados.
  const pinTitles=()=>{
   if(!rail||!el.clientWidth)return;
   const bounds=el.getBoundingClientRect();
   const down=bounds.top<0;
   if(rail.hasAttribute('data-down')!==down)rail.toggleAttribute('data-down',down);
   const offset=mobileLayout.matches?0:Math.max(0,rail.getBoundingClientRect().bottom-bounds.top);
   const value=offset?'translateY('+offset+'px)':'';
   for(const column of el.children){
    const header=column.firstElementChild as HTMLElement;
    if(header.style.transform!==value)header.style.transform=value;
   }
  };
  const track=()=>{
   if(!el.clientWidth)return;
   const prev=el.scrollLeft>2,next=el.scrollLeft+el.clientWidth<el.scrollWidth-2;
   const bounds=el.getBoundingClientRect();
   const visible=Array.from(el.children,child=>{
    const r=child.getBoundingClientRect();
    return r.width>0&&r.left+r.width/2>bounds.left&&r.left+r.width/2<bounds.right;
   });
   const first=visible.indexOf(true),last=visible.lastIndexOf(true);
   setRange(old=>old.first===first&&old.last===last?old:{first,last});
   setEdges(old=>old.prev===prev&&old.next===next?old:{prev,next});
  };
  const measure=()=>{
   const top=toolbar&&getComputedStyle(toolbar).position==='sticky'?toolbar.offsetHeight:0;
   rail?.style.setProperty('--toolbar-height',top+'px');
   el.style.setProperty('--board-offset',(top+(rail?.offsetHeight??0))+'px');
   track();
   pinTitles();
  };
  const resize=new ResizeObserver(measure);resize.observe(el);
  if(rail)resize.observe(rail);
  if(toolbar)resize.observe(toolbar);
  if(el.firstElementChild)resize.observe(el.firstElementChild);
  window.addEventListener('scroll',pinTitles,{passive:true});
  mobileLayout.addEventListener('change',measure);
  el.addEventListener('scroll',track);measure();
  return ()=>{
   resize.disconnect();
   el.removeEventListener('scroll',track);
   window.removeEventListener('scroll',pinTitles);
   mobileLayout.removeEventListener('change',measure);
  };
 },[stages.length]);
 function returnToStages(){
  const el=board.current;
  if(!el)return;
  const rail=navigation.current;
  if(rail&&el.getBoundingClientRect().top<rail.getBoundingClientRect().bottom-1){
   el.scrollIntoView({block:'start',inline:'nearest',behavior:'instant'});
  }
 }
 function jump(i:number){
  const el=board.current,child=el?.children[i];
  if(!el||!child)return;
  returnToStages();
  const left=child.getBoundingClientRect().left-el.children[0].getBoundingClientRect().left;
  el.scrollTo({left,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
 }
 function shift(dir:number){
  jump(range.first+dir);
 }
 const stageSummary=range.first>=0&&range.last>range.first&&range.last-range.first+1<stages.length
  ?`Etapas ${range.first+1}–${range.last+1} de ${stages.length}`
  :stages.length===1?'1 etapa':`${stages.length} etapas`;
 return <>
  <div className="deal-rail" ref={navigation}>
   <span aria-live="polite">{entries.length} {entries.length===1?'oportunidad':'oportunidades'} · {stageSummary}</span>
  <button className="rail-top" aria-label="Volver a la búsqueda y los filtros" title="Volver a los filtros" onClick={event=>{
    const input=board.current?.closest('.crm-sales')?.querySelector<HTMLInputElement>('.deal-tools input');
    input?.scrollIntoView({block:'center',behavior:'instant'});
    if(event.detail===0)input?.focus({preventScroll:true});
   }}><ArrowUp size={17}/><span>Filtros</span></button>
   <div className="rail-desktop">
    <select aria-label="Ir a etapa" value="" onChange={e=>jump(Number(e.target.value))}><option disabled value="">Ir a etapa</option>{columns.map(({key,label,rows},i)=><option key={key} value={i}>{label} ({rows.length})</option>)}</select>
    <button disabled={!edges.prev} aria-label="Etapas anteriores" onClick={()=>shift(-1)}><ChevronLeft size={17}/><span>Anterior</span></button>
    <button disabled={!edges.next} aria-label="Etapas siguientes" onClick={()=>shift(1)}><span>Siguiente</span><ChevronRight size={17}/></button>
   </div>
   <div className="rail-mobile">
    <button disabled={index<=0} aria-label="Etapa anterior" onClick={()=>{returnToStages();setChosen(stages[index-1][0])}}><ChevronLeft size={18}/></button>
    <select aria-label="Etapa comercial" value={mobile} onChange={e=>{returnToStages();setChosen(e.target.value)}}>{columns.map(({key,label,rows})=><option key={key} value={key}>{label} ({rows.length})</option>)}</select>
    <button disabled={index>=stages.length-1} aria-label="Etapa siguiente" onClick={()=>{returnToStages();setChosen(stages[index+1][0])}}><ChevronRight size={18}/></button>
   </div>
  </div>
  <div className="deal-track">
  <div ref={board} className="crm-board" aria-label="Etapas comerciales" tabIndex={0}>
   {columns.map(({key,label,rows,alerts,total},i)=>{
    const stage=key as CrmStage;
    const focused=focus===stage&&alerts.length>0;
    const shown=focused?alerts:rows;
    const outside=range.last>=0&&(i<range.first||i>range.last);
    return <section key={stage} className="crm-column" data-outside={outside} data-mobile-active={stage===mobile} data-stage={stage}
     data-target={stage===target} onDragOver={e=>{e.preventDefault();setTarget(stage)}}
     onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setTarget('')}}
     onDrop={e=>{e.preventDefault();setTarget('');drop(stage,e.dataTransfer.getData('text/plain'))}}>
     <header>
      <div><i/><h3>{label}</h3><span>{rows.length}</span></div>
      <div className="stage-stats">
       <p title="Monto total de la etapa">{total?money(total):rows.some(e=>e.kind==='lead')?'Por cotizar':'Sin monto'}</p>
       {alerts.length>0&&<button aria-pressed={focused} aria-label={(focused?'Mostrar todas las oportunidades de ':'Ver solo las que requieren atención en ')+label} onClick={()=>{returnToStages();setFocus(focused?'':stage)}}>
        <TriangleAlert size={13}/>{focused?'Ver todas':alerts.length+' en alerta'}
       </button>}
      </div>
     </header>
     <div className="crm-column-body">{shown.map(entry=>{
      const contact=entry.client.details,solar=entry.intake?.[0],ref=entry.folio||clientRef(entry.client.crm_number)||'Lead';
      const source=channelOf(entry);
      return <article key={entry.id} className="deal" data-overdue={!!entry.nextContact&&entry.nextContact<today&&!!attentionReason(entry,today)}>
       <button className="deal-body" draggable={!busy} disabled={busy} onDragStart={e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',entry.id);start(entry)}} onDragEnd={()=>{setTarget('');start(null)}} onClick={()=>select(entry)}>
        <span className="deal-meta">{ref}</span>
        <span className="deal-person"><ClientAvatar name={contact.name}/><span><strong className="deal-name">{contact.name}</strong>
        {contact.commune&&<span className="deal-place"><MapPin size={13}/>{contact.commune}</span>}</span></span>
        {entry.amount!==null?<b className="deal-value">{money(entry.amount)}</b>:!!solar?.solar.value&&<span className="deal-place">Referencia {money(solar.solar.value)}</span>}
        <span className="deal-tags">
         {entry.contactProfile?.priority==='high'&&<b>Prioridad alta</b>}
         {source!=='unknown'&&<span>{contactSources[source]}</span>}
         {solar?.solar.intent&&<span>{investment(solar)}</span>}
         {entry.contactProfile?.tags.slice(0,2).map(tag=><span key={tag}>{tag}</span>)}
        </span>
        {entry.expectedClose&&<span className="deal-place">Cierre previsto el {shortDate(entry.expectedClose)}</span>}
        <DealAge entry={entry} today={today}/><ActivitySignal entry={entry} today={today}/>
       </button>
       {entry.stage!=='accepted'&&entry.stage!=='rejected'&&<FollowButton entry={entry} today={today} busy={busy} openAction={openAction}/>}
       <DealActions entry={entry} openAction={openAction} onDelete={onDelete} busy={busy}/>
       <footer><CrmOwnerBadge client={entry.client}/><ContactLinks entry={entry} compact/>
        {entry.kind==='lead'&&quote&&entry.stage!=='rejected'&&<button disabled={busy||disabled} title={disabled?'Guarda tu borrador antes de cotizar':'Cotizar'} aria-label={'Cotizar para '+contact.name} onClick={()=>quote(entry)}><Plus size={15}/>Cotizar</button>}
       </footer>
      </article>
     })}{!rows.length&&<div className="crm-column-empty">Sin oportunidades</div>}</div>
    </section>
   })}
  </div>
  </div>
 </>
}
