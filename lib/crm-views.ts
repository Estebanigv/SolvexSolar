import {attentionReason,pendingFollowup,STALE_DAYS,WAIT_DAYS} from './crm-pipeline';
import {closedCrmEntry,contactDue,type CrmEntry} from './crm';
import {chileDate} from './quote-history';

export const smartViews={all:'Toda la cartera',attention:'Requiere atención',due:'Hoy y vencidos',overdue:'Vencidos',unplanned:'Sin próximo contacto',closing:'Cierre este mes',stale:`Sin gestión en ${STALE_DAYS} días`} as const;
export type SmartView=keyof typeof smartViews;
export const crmSorts={newest:'Más recientes primero',attention:'Prioridad de atención',recent:'Últimos cambios',value:'Mayor monto',closing:'Fecha de cierre'} as const;
export type CrmSort=keyof typeof crmSorts;
export const followupLabels={
 response:'Respuestas por revisar',overdue:'Vencidos',today:'Para hoy',email:'Correo sin respuesta',quote:'Envío por verificar',unplanned:'Sin fecha de contacto'
} as const;
export type FollowupKind=keyof typeof followupLabels;
export function followupGroups(entries:CrmEntry[],today:string){
 const groups:Record<FollowupKind,CrmEntry[]>={response:[],overdue:[],today:[],email:[],quote:[],unplanned:[]};
 for(const entry of entries){
  const pending=pendingFollowup(entry,today);
  if(pending)groups[pending.kind].push(entry);
 }
 return groups;
}
const dayNumber=(day:string)=>Date.parse(day.slice(0,10)+'T12:00:00Z')/86400000;
export function daysWithoutChanges(entry:CrmEntry,today:string){
 return Math.max(0,Math.floor(dayNumber(today)-dayNumber(chileDate(entry.updatedAt))));
}
export type SignalTone='green'|'yellow'|'red'|'closed';
export type SignalFilter='all'|SignalTone;
export function activitySignal(entry:CrmEntry,today:string):{tone:SignalTone;label:string}{
 if(closedCrmEntry(entry))return {tone:'closed',label:'Cerrada'};
 const days=daysWithoutChanges(entry,today);
 return {
  tone:days>=STALE_DAYS?'red':days>=WAIT_DAYS?'yellow':'green',
  label:days===0?'Actividad hoy':days===1?'1 día sin gestión':days+' días sin gestión',
 };
}
export function groupBySignal(entries:CrmEntry[],today:string){
 const groups:Record<SignalFilter,CrmEntry[]>={all:entries,green:[],yellow:[],red:[],closed:[]};
 for(const entry of entries)groups[activitySignal(entry,today).tone].push(entry);
 return groups;
}
export function matchesSmartView(entry:CrmEntry,view:SmartView,today:string){
 if(view==='all')return true;
 if(closedCrmEntry(entry))return false;
 switch(view){
  case 'attention':return !!attentionReason(entry,today);
  case 'due':return contactDue(entry,today);
  case 'overdue':return !!entry.nextContact&&entry.nextContact<today;
  case 'unplanned':return !entry.nextContact;
  case 'closing':return !!entry.expectedClose&&entry.expectedClose.slice(0,7)===today.slice(0,7);
  case 'stale':return activitySignal(entry,today).tone==='red';
 }
}
export function contactIndicator(entry:CrmEntry,today:string){
 if(closedCrmEntry(entry))return {tone:'closed',label:'Oportunidad cerrada'};
 if(!entry.nextContact)return {tone:'unplanned',label:'Sin próximo contacto'};
 const days=Math.floor(dayNumber(today)-dayNumber(entry.nextContact));
 if(days>0)return {tone:'overdue',label:`Vencido hace ${days} ${days===1?'día':'días'}`};
 if(days===0)return {tone:'today',label:'Contactar hoy'};
 return {tone:'upcoming',label:`Próximo contacto · ${entry.nextContact.split('-').reverse().join('/')}`};
}
export function dealDate(entry:CrmEntry){
 return entry.lastQuotedAt??entry.client.created_at;
}
const dealTime=(entry:CrmEntry)=>Date.parse(dealDate(entry)??'')||0;
export function sortCrmEntries(entries:CrmEntry[],sort:CrmSort,today:string){
 if(sort==='newest')return [...entries].sort((a,b)=>dealTime(b)-dealTime(a)||(b.client.crm_number??0)-(a.client.crm_number??0)||a.id.localeCompare(b.id));
 const priority={high:0,normal:1,low:2};
 const urgency=(e:CrmEntry)=>closedCrmEntry(e)?4:attentionReason(e,today)?0:!e.nextContact?1:2;
 const date=(s:string|null|undefined)=>s||'9999-12-31';
 return [...entries].sort((a,b)=>{
  let order=0;
  if(sort==='attention')order=urgency(a)-urgency(b)||date(a.nextContact).localeCompare(date(b.nextContact))||priority[a.contactProfile?.priority??'normal']-priority[b.contactProfile?.priority??'normal'];
  if(sort==='value')order=(b.amount??-1)-(a.amount??-1);
  if(sort==='closing')order=date(a.expectedClose).localeCompare(date(b.expectedClose));
  return order||b.updatedAt.localeCompare(a.updatedAt)||a.id.localeCompare(b.id);
 });
}
