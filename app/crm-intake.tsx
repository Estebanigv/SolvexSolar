'use client';
import {useEffect,useState} from 'react';
import {ReviewConversation} from './crm-conversations';
import {ArrowUpRight,ChevronRight,MessagesSquare} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {fromWebsite,intakeSearch,intakeMatches,intakeRows,investment,sourceStages,type Intake} from '@/lib/crm-intake';
import {crmStages,type CrmEntry,type CrmClient} from '@/lib/crm';
import {contactSources} from '@/lib/crm-work';
import {clientRef,quoteTimestamp} from '@/lib/crm-pipeline';
import {money} from '@/lib/quote';
import type {CrmSource} from './crm';
import type {CrmTeamMember} from '@/lib/crm-assignment';

const original=(r:Intake)=>r.solar.stage||'Sin oportunidad';
const stateNames:Record<string,string>={open:'Abierta',lost:'Perdida',abandoned:'Abandonada',won:'Ganada'};
export function SolarInfo({item:r}:{item:Intake}){
 const s=r.solar,web=fromWebsite(r);
 const values=[
  ...(web?[
   ['Referencia',r.id],['Servicio solicitado',s.service],['Conexión eléctrica',s.connection],
   ['Boletas adjuntas',s.attachments?s.attachments+' en el correo de la solicitud':'Sin adjuntos'],
   ['Página de entrada',s.landing],['Medio',s.medium],
  ]:[]),
  ['Contacto original',r.customer.name],['Teléfono',r.customer.phone],['Correo',r.customer.email],['Ingreso original',quoteTimestamp(r.received_at)],['Ejecutivo original',s.owner||'Sin ejecutivo'],
  ['Etapa original',original(r)],['Estado original',stateNames[s.state]],['Monto de referencia',s.value?money(s.value):''],
  ['Motivo de pérdida',s.loss],['Gasto mensual',s.spend],['Instalación',s.site],['Inversión',s.intent],
  ['Ubicación',[r.customer.commune,r.customer.region].filter(Boolean).join(', ')],
  ['Origen',[contactSources[s.channel],s.form].filter(Boolean).join(' · ')],['Campaña',s.campaign],['Contenido',s.content],[web?'Fuente de campaña':'Anuncio',s.ad],
  ['Etiquetas',s.tags.join(', ')],[web||r.id.startsWith('SVX-WA-')?'Mensaje del cliente':'Última nota visible',s.note],
 ];
 return <section className="crm-detail-section solar-info">
  <h3>{web?'Solicitud de solvexsolar.cl':'Ficha solar de ingreso'}</h3>
  {s.invalidWhatsapp&&<p role="status">Número de WhatsApp marcado como inválido. Verifica el teléfono antes de contactar.</p>}
  <dl>{values.filter(([,v])=>v).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  {web||r.id.startsWith('SVX-WA-')||r.id.startsWith('demo-')?null:<a href={'https://app.getlaunchpro.com/v2/location/k2R9j4MPy9egmim3u3F9/contacts/detail/'+encodeURIComponent(r.id)} target="_blank" rel="noreferrer">Consultar origen en LaunchPro (requiere acceso) <ArrowUpRight size={15}/></a>}
 </section>
}

type Props={reviewer:string;allClients:CrmClient[];entries:CrmEntry[];pending:Intake[];source:CrmSource;onOpen:(entry:CrmEntry)=>void;refresh:()=>Promise<boolean>};
function Review({item,clients,source,done,close,withChat}:{withChat:boolean;item:Intake;clients:CrmClient[];source:CrmSource;done:()=>void;close:()=>void}){
 const [team,setTeam]=useState<CrmTeamMember[]>([]);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [action,setAction]=useState<'linked'|'created'|'archived'>('linked'),[target,setTarget]=useState('');
 const [suggestions,setSuggestions]=useState<{id:string;number:number;owner:string;via:string}[]>([]);
 const [matchError,setMatchError]=useState(false);
 useEffect(()=>{
  let current=true;
  source.intakeCandidates?.(item.id).then(rows=>{if(current)setSuggestions(rows)}).catch(()=>{if(current)setMatchError(true)});
  return()=>{current=false};
 },[source,item.id]);
 const matches=clients.filter(c=>intakeMatches(item,c));
 const count=matches.length+suggestions.length;
 const sorted=[...matches,...clients.filter(c=>!matches.includes(c))];
 async function change(next:typeof action){
  setAction(next);setTarget('');setError('');
  if(next==='created'&&!team.length){
   setBusy(true);
   try{setTeam((await source.team()).members)}catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
 }
 async function submit(){
  if(!source.resolveIntake||busy)return;
  setBusy(true);setError('');
  try{await source.resolveIntake(item.id,action,target||null);done()}catch(e){setError((e as Error).message);setBusy(false)}
 }
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)close()}}><DialogContent className="crm-dialog solar-review" data-history={withChat}>
  <DialogHeader><DialogTitle>{item.customer.name}</DialogTitle><DialogDescription>{item.customer.phone} · {item.customer.email||'Sin correo'}</DialogDescription></DialogHeader>
  {withChat&&<ReviewConversation item={item} archive={!!source.archive}/>}
  <div className="review-decision">
  <div className="crm-form">
   {withChat&&<h3>Resolver caso</h3>}
   <p>{count?'Posibles coincidencias ('+count+'). Compara los datos antes de vincular.':'Sin coincidencias directas en tu cartera.'}</p>
   {matchError&&<p role="alert">No se pudieron comprobar coincidencias externas. Vuelve a abrir la solicitud para reintentar.</p>}
   {suggestions.length>0&&<p>Hay coincidencias en otras carteras. Vincular conserva al ejecutivo actual y mantiene privada su ficha.</p>}
   <label>Acción<select value={action} disabled={busy} onChange={e=>void change(e.target.value as typeof action)}>
    <option value="linked">Vincular con cliente actual</option><option value="created">Crear lead y asignar</option><option value="archived">Archivar sin crear lead</option>
   </select></label>
   {action!=='archived'&&<label>{action==='linked'?'Cliente de Solvex':'Responsable'}<select disabled={busy} value={target} onChange={e=>setTarget(e.target.value)}>
    <option value="">Seleccionar…</option>
    {action==='linked'&&suggestions.map(c=><option key={c.id} value={c.id}>★ {clientRef(c.number)} · {c.owner} · Coincide el {c.via}</option>)}
    {action==='linked'?sorted.map(c=><option key={c.id} value={c.id}>{matches.includes(c)?'★ ':''}{clientRef(c.crm_number)} · {c.details.name} · {c.details.phone} · {c.details.email}</option>):team.map(m=><option key={m.id} value={m.id}>{m.full_name}</option>)}
   </select></label>}
   <p className="crm-field-help">{action==='linked'?'Se conservan el responsable, las cotizaciones y la etapa de Solvex.':action==='created'?'Etapa inicial · '+crmStages[item.initial_stage]:'Saldrá de la bandeja y se conservará como registro archivado.'}</p>
   {error&&<p role="alert" className="crm-error">{error}</p>}
   <div className="crm-actions"><Button variant="outline" disabled={busy} onClick={close}>Cancelar</Button><Button disabled={busy||!source.resolveIntake||(!target&&action!=='archived')} onClick={()=>void submit()}>{busy?'Procesando…':action==='linked'?'Confirmar vínculo':action==='created'?'Crear y asignar':'Confirmar archivo'}</Button></div>
  </div>
  <SolarInfo item={item}/>
  </div>
 </DialogContent></Dialog>
}

export function CrmIntake({reviewer,allClients,entries,pending,source,onOpen,refresh}:Props){
 const observing=(r:Intake)=>!!reviewer&&r.chat_observer_id===reviewer&&!!r.chat_review_by&&!r.client_id&&!r.resolution;
 const observed=pending.filter(observing).length;
 const own=pending.length-observed;
 const webCount=pending.filter(fromWebsite).length;
 const waCount=pending.filter(r=>r.id.startsWith('SVX-WA-')).length;
 const [scope,setScope]=useState(webCount?'web':waCount?'whatsapp':own?'review':observed?'observed':'all'),[step,setStep]=useState(''),[intent,setIntent]=useState(''),[channel,setChannel]=useState(''),[query,setQuery]=useState('');
 const [review,setReview]=useState<Intake|null>(null),[message,setMessage]=useState('');
 const withChat=(r:Intake)=>!!reviewer&&r.chat_review_by===reviewer&&!r.client_id&&!r.resolution;
 const histories=pending.filter(withChat).length;
 const selected=pending.find(r=>r.id===review?.id);
 const rows=intakeRows(entries,pending);
 const tabs:[string,string,number][]=[['web','Web por asignar',webCount],...(waCount||scope==='whatsapp'?[['whatsapp','WhatsApp por asignar',waCount] as [string,string,number]]:[]),['review','Mi revisión',own-webCount-waCount],...(observed||scope==='observed'?[['observed','Revisión de Daniel',observed] as [string,string,number]]:[]),...(histories||scope==='history'?[['history','Con historial',histories] as [string,string,number]]:[]),['linked','En cartera',rows.length-pending.length],['all','Todo',rows.length]];
 function chooseTab(id:string){setScope(id);setStep('');setQuery('');setIntent('');setChannel('');setMessage('')}
 const inScope=rows.filter(({item:r})=>
  (scope==='all'||(scope==='observed'?observing(r):scope==='history'?withChat(r):scope==='linked'?!!r.resolution:!observing(r)&&!r.resolution&&fromWebsite(r)===(scope==='web')&&r.id.startsWith('SVX-WA-')===(scope==='whatsapp')))&&
  (!intent||investment(r)===intent)&&(!channel||r.solar.channel===channel)&&intakeSearch(r,query));
 const filtered=inScope.filter(({item})=>!step||original(item)===step);
 const stages=[...new Set([...sourceStages,...inScope.map(({item})=>original(item))])].map(name=>({name,count:inScope.filter(({item})=>original(item)===name).length})).filter(s=>s.count);
 const max=Math.max(1,...stages.map(s=>s.count));
 const clients=[...new Map(allClients.map(c=>[c.id,c])).values()];
 const totals=filtered.map(r=>r.item);
 return <div className="solar-panel">
  <div className="solar-heading"><div><h3>Captación solar</h3><p>{scope==='observed'?'Consulta los casos pendientes de Daniel.':'Revisa cada solicitud antes de vincularla o asignarla al equipo.'}</p></div>
   <div className="intake-tabs" role="group" aria-label="Bandejas de captación">{tabs.map(([id,label,n])=><button key={id} aria-pressed={scope===id} onClick={()=>chooseTab(id)}>{label} <strong>{n}</strong></button>)}</div></div>
  {message&&<p role="status">{message}</p>}
  {scope==='observed'?<div className="site-summary"><MessagesSquare size={18}/> Solo lectura. Daniel conserva la asignación y decide cómo resolver cada caso.</div>:scope==='history'?<div className="site-summary"><MessagesSquare size={18}/> Abre un caso para revisar sus mensajes y archivos antes de decidir.</div>:scope==='web'?<div className="site-summary">
   <strong>{webCount===0?'Sin solicitudes web pendientes':webCount===1?'1 solicitud web pendiente':webCount+' solicitudes web pendientes'}</strong>
   <span>{pending.filter(r=>fromWebsite(r)&&r.reason==='match').length} con posibles coincidencias</span>
   <span>{pending.filter(r=>fromWebsite(r)&&r.solar.attachments).length} con boletas en el correo</span>
  </div>:<div className="crm-metrics">
   <div><span>Contactos</span><strong>{totals.length}</strong><small>{totals.filter(r=>r.opportunity_id).length} con oportunidad</small></div>
   <div><span>Listos para invertir</span><strong>{totals.filter(r=>investment(r)==='Listo para invertir').length}</strong><small>Según el formulario</small></div>
   <div><span>Buscan financiamiento</span><strong>{totals.filter(r=>investment(r)==='Busca financiamiento').length}</strong><small>Consultan alternativas de pago</small></div>
   <div><span>Valor histórico</span><strong>{money(totals.reduce((sum,r)=>sum+r.solar.value,0))}</strong><small>Incluye oportunidades cerradas</small></div>
  </div>}
  <div className="solar-filters" data-web={scope==='web'}>
   <input aria-label="Buscar en captación" placeholder="Cliente, referencia, teléfono o comuna" value={query} onChange={e=>{setQuery(e.target.value);setStep('')}}/>
   {scope!=='web'&&<><select aria-label="Origen de ingreso" value={channel} onChange={e=>{setChannel(e.target.value);setStep('')}}><option value="">Todos los orígenes</option>{[...new Set(rows.map(r=>r.item.solar.channel))].map(k=><option key={k} value={k}>{contactSources[k]}</option>)}</select>
   <select aria-label="Intención de compra" value={intent} onChange={e=>{setIntent(e.target.value);setStep('')}}><option value="">Toda intención de compra</option>{[...new Set(rows.map(r=>investment(r.item)))].map(k=><option key={k}>{k}</option>)}</select></>}
  </div>
  <div className="solar-grid">
   <aside><h4>Etapa de origen</h4>
    <button aria-pressed={!step} onClick={()=>setStep('')}>Todas las etapas <b>{inScope.length}</b></button>
    {stages.map(s=><button key={s.name} aria-pressed={step===s.name} onClick={()=>setStep(step===s.name?'':s.name)}>{s.name}<b>{s.count}</b><i style={{width:s.count/max*100+'%'}}/></button>)}
   </aside>
   <div className="solar-list">
   <div className="solar-columns"><span>Contacto</span><span>Ingreso original</span><span>Estado en Solvex</span></div>
   {filtered.map(({item:r,entry})=><button key={r.id} onClick={()=>entry?onOpen(entry):setReview(r)}>
    <span><b>{r.customer.name==='User'?'Sin nombre':r.customer.name}</b><small>{r.customer.commune||r.customer.phone} · {contactSources[r.solar.channel]}</small></span>
    <span>{fromWebsite(r)?quoteTimestamp(r.received_at):original(r)}<small>{fromWebsite(r)?r.id+' · ':''}{r.solar.spend||'Gasto sin informar'}</small></span>
    <span><b>{entry?crmStages[entry.stage]:observing(r)?'En revisión por Daniel':r.reason==='match'?'Posible duplicado':'Sin ejecutivo'}</b><small>{entry?entry.client.owner?.full_name:withChat(r)||observing(r)?<span className="review-chat-label"><MessagesSquare size={14}/> Ver historial</span>:fromWebsite(r)?r.solar.service||r.solar.site:'Revisar caso'}</small></span><ChevronRight size={16}/>
   </button>)}
   {!filtered.length&&<p className="crm-empty">{query||step||intent||channel?'Sin coincidencias con los filtros actuales.':scope==='web'?'Las nuevas solicitudes del sitio aparecerán aquí para su revisión.':'No hay contactos en esta selección.'}</p>}
   </div>
  </div>
  {selected&&observing(selected)&&<Dialog open onOpenChange={open=>{if(!open)setReview(null)}}>
   <DialogContent className="crm-dialog solar-review" data-history="true">
    <DialogHeader><DialogTitle>{selected.customer.name==='User'?'Contacto sin nombre':selected.customer.name}</DialogTitle>
     <DialogDescription>Revisión de Daniel · Solo lectura</DialogDescription>
    </DialogHeader>
    <ReviewConversation key={selected.id} item={selected} archive={!!source.archive}/>
    <div className="review-decision"><SolarInfo item={selected}/></div>
   </DialogContent>
  </Dialog>}
  {selected&&!observing(selected)&&<Review key={selected.id} item={selected} withChat={withChat(selected)} clients={clients} source={source} close={()=>setReview(null)} done={()=>{setReview(null);setStep('');setMessage('Caso resuelto.');void refresh().then(ok=>{if(!ok)setMessage('Caso resuelto. Actualiza el CRM para ver los cambios.')})}}/>}
 </div>
}
