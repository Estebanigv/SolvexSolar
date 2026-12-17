'use client';
import {useState} from 'react';
import {ArrowUpRight,ChevronRight} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {intakeMatches,intakeRows,investment,sourceStages,type Intake} from '@/lib/crm-intake';
import {crmStages,type CrmEntry,type CrmClient} from '@/lib/crm';
import {contactSources} from '@/lib/crm-work';
import {clientRef,quoteTimestamp} from '@/lib/crm-pipeline';
import {money} from '@/lib/quote';
import type {CrmSource} from './crm';
import type {CrmTeamMember} from '@/lib/crm-assignment';

const original=(r:Intake)=>r.solar.stage||'Sin oportunidad';
const stateNames:Record<string,string>={open:'Abierta',lost:'Perdida',abandoned:'Abandonada',won:'Ganada'};
export function SolarInfo({item:r}:{item:Intake}){
 const s=r.solar;
 const values=[
  ['Contacto original',r.customer.name],['Teléfono',r.customer.phone],['Correo',r.customer.email],['Ingreso original',quoteTimestamp(r.received_at)],['Ejecutivo original',s.owner||'Sin ejecutivo'],
  ['Etapa original',original(r)],['Estado original',stateNames[s.state]],['Monto de referencia',s.value?money(s.value):''],
  ['Motivo de pérdida',s.loss],['Gasto mensual',s.spend],['Instalación',s.site],['Inversión',s.intent],
  ['Ubicación',[r.customer.commune,r.customer.region].filter(Boolean).join(', ')],
  ['Origen',[contactSources[s.channel],s.form].filter(Boolean).join(' · ')],['Campaña',s.campaign],['Contenido',s.content],['Anuncio',s.ad],
  ['Etiquetas',s.tags.join(', ')],['Última nota visible',s.note],
 ];
 return <section className="crm-detail-section solar-info">
  <h3>Ficha solar de ingreso</h3>
  {s.invalidWhatsapp&&<p role="status">Número de WhatsApp marcado como inválido. Verifica el teléfono antes de contactar.</p>}
  <dl>{values.filter(([,v])=>v).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  {r.id.startsWith('demo-')?null:<a href={'https://app.getlaunchpro.com/v2/location/k2R9j4MPy9egmim3u3F9/contacts/detail/'+encodeURIComponent(r.id)} target="_blank" rel="noreferrer">Consultar origen en LaunchPro (requiere acceso) <ArrowUpRight size={15}/></a>}
 </section>
}

type Props={allClients:CrmClient[];entries:CrmEntry[];pending:Intake[];source:CrmSource;onOpen:(entry:CrmEntry)=>void;refresh:()=>Promise<boolean>};
function Review({item,clients,source,done,close}:{item:Intake;clients:CrmClient[];source:CrmSource;done:()=>void;close:()=>void}){
 const [team,setTeam]=useState<CrmTeamMember[]>([]);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [action,setAction]=useState<'linked'|'created'|'archived'>('linked'),[target,setTarget]=useState('');
 const matches=clients.filter(c=>intakeMatches(item,c));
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
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)close()}}><DialogContent className="crm-dialog solar-review">
  <DialogHeader><DialogTitle>{item.customer.name}</DialogTitle><DialogDescription>{item.customer.phone} · {item.customer.email||'Sin correo'}</DialogDescription></DialogHeader>
  <div className="crm-form">
   <p>{matches.length?matches.length+' posibles coincidencias por nombre, correo o teléfono. Compara los datos antes de vincular.':'Sin coincidencias directas en los clientes activos.'}</p>
   <label>Acción<select value={action} disabled={busy} onChange={e=>void change(e.target.value as typeof action)}>
    <option value="linked">Vincular con cliente actual</option><option value="created">Crear lead y asignar</option><option value="archived">Archivar sin crear lead</option>
   </select></label>
   {action!=='archived'&&<label>{action==='linked'?'Cliente de Solvex':'Responsable'}<select disabled={busy} value={target} onChange={e=>setTarget(e.target.value)}>
    <option value="">Seleccionar…</option>
    {action==='linked'?sorted.map(c=><option key={c.id} value={c.id}>{matches.includes(c)?'★ ':''}{clientRef(c.crm_number)} · {c.details.name} · {c.details.phone} · {c.details.email}</option>):team.map(m=><option key={m.id} value={m.id}>{m.full_name}</option>)}
   </select></label>}
   <p className="crm-field-help">{action==='linked'?'Se conservan el responsable, las cotizaciones y la etapa de Solvex.':action==='created'?'Etapa inicial · '+crmStages[item.initial_stage]:'Saldrá de la bandeja y se conservará en el respaldo de importación.'}</p>
   {error&&<p role="alert" className="crm-error">{error}</p>}
   <div className="crm-actions"><Button variant="outline" disabled={busy} onClick={close}>Cancelar</Button><Button disabled={busy||!source.resolveIntake||(!target&&action!=='archived')} onClick={()=>void submit()}>{busy?'Procesando…':action==='linked'?'Confirmar vínculo':action==='created'?'Crear y asignar':'Confirmar archivo'}</Button></div>
  </div>
  <SolarInfo item={item}/>
 </DialogContent></Dialog>
}

export function CrmIntake({allClients,entries,pending,source,onOpen,refresh}:Props){
 const [scope,setScope]=useState(pending.length?'review':'all'),[step,setStep]=useState(''),[intent,setIntent]=useState(''),[channel,setChannel]=useState(''),[query,setQuery]=useState('');
 const [review,setReview]=useState<Intake|null>(null),[message,setMessage]=useState('');
 const rows=intakeRows(entries,pending);
 const clean=(s:string)=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 const inScope=rows.filter(({item:r})=>(scope==='all'||(scope==='review'?!r.resolution:!!r.resolution))&&(!intent||investment(r)===intent)&&(!channel||r.solar.channel===channel)&&clean([r.customer.name,r.customer.phone,r.customer.email,r.customer.commune,r.solar.owner,r.solar.campaign].join(' ')).includes(clean(query.trim())));
 const filtered=inScope.filter(({item})=>!step||original(item)===step);
 const stages=[...sourceStages,'Sin oportunidad'].map(name=>({name,count:inScope.filter(({item})=>original(item)===name).length})).filter(s=>s.count);
 const max=Math.max(1,...stages.map(s=>s.count));
 const clients=[...new Map(allClients.map(c=>[c.id,c])).values()];
 const totals=filtered.map(r=>r.item);
 return <div className="solar-panel">
  <div className="solar-heading"><div><h3>Captación solar</h3><p>Compara la etapa de ingreso con el seguimiento actual en Solvex.</p></div>
   <div className="crm-view">{[['all','Todo',rows.length],['linked','En cartera',rows.length-pending.length],['review','Mi revisión',pending.length]].map(([v,label,n])=><button key={v} aria-pressed={scope===v} onClick={()=>{setScope(String(v));setStep('');setQuery('');setIntent('');setChannel('')}}>{label} · {n}</button>)}</div></div>
  {message&&<p role="status">{message}</p>}
  <div className="crm-metrics">
   <div><span>Contactos</span><strong>{totals.length}</strong><small>{totals.filter(r=>r.opportunity_id).length} con oportunidad</small></div>
   <div><span>Listos para invertir</span><strong>{totals.filter(r=>investment(r)==='Listo para invertir').length}</strong><small>Según el formulario</small></div>
   <div><span>Buscan financiamiento</span><strong>{totals.filter(r=>investment(r)==='Busca financiamiento').length}</strong><small>Consultan alternativas de pago</small></div>
   <div><span>Valor histórico</span><strong>{money(totals.reduce((sum,r)=>sum+r.solar.value,0))}</strong><small>Incluye oportunidades cerradas</small></div>
  </div>
  <div className="solar-filters">
   <input aria-label="Buscar en captación" placeholder="Cliente, teléfono, comuna o campaña" value={query} onChange={e=>{setQuery(e.target.value);setStep('')}}/>
   <select aria-label="Origen de ingreso" value={channel} onChange={e=>{setChannel(e.target.value);setStep('')}}><option value="">Todos los orígenes</option>{[...new Set(rows.map(r=>r.item.solar.channel))].map(k=><option key={k} value={k}>{contactSources[k]}</option>)}</select>
   <select aria-label="Intención de compra" value={intent} onChange={e=>{setIntent(e.target.value);setStep('')}}><option value="">Toda intención de compra</option>{[...new Set(rows.map(r=>investment(r.item)))].map(k=><option key={k}>{k}</option>)}</select>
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
    <span>{original(r)}<small>{r.solar.spend||'Gasto sin informar'}</small></span>
    <span><b>{entry?crmStages[entry.stage]:r.reason==='match'?'Posible duplicado':'Sin ejecutivo'}</b><small>{entry?entry.client.owner?.full_name:'Revisar caso'}</small></span><ChevronRight size={16}/>
   </button>)}
   {!filtered.length&&<p className="crm-empty">No hay contactos en esta selección.</p>}
   </div>
  </div>
  {review&&<Review item={review} clients={clients} source={source} close={()=>setReview(null)} done={()=>{setReview(null);setStep('');setMessage('Caso resuelto.');void refresh().then(ok=>{if(!ok)setMessage('Caso resuelto. Actualiza el CRM para ver los cambios.')})}}/>}
 </div>
}
