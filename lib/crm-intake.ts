import {z} from 'zod';
import type {CrmEntry,CrmLead,CrmClient} from './crm';
import type {ContactProfile} from './crm-work';

export type Intake={
 id:string; opportunity_id:string|null; client_id:string|null; reason:'unassigned'|'match'|null;
 resolution:'linked'|'created'|null; received_at:string; initial_stage:CrmLead['status'];
 customer:CrmClient['details'];
 solar:{source:string;form:string;channel:ContactProfile['source'];owner:string;stage:string;state:string;value:number;
 loss:string;spend:string;site:string;intent:string;campaign:string;ad:string;content:string;note:string;tags:string[];invalidWhatsapp:boolean};
};
export const decisionSchema=z.object({
 item:z.string().min(1).max(100),decision:z.enum(['linked','created','archived']),target:z.string().uuid().nullable()
}).refine(x=>(x.decision==='archived')===(x.target===null));

export function attachIntake(entries:CrmEntry[],records:Intake[]){
 const byClient=new Map<string,Intake[]>();
 for(const r of records)if(r.client_id)byClient.set(r.client_id,[...byClient.get(r.client_id)??[],r]);
 return entries.map(e=>{
  const intake=byClient.get(e.client.id);
  if(!intake)return e;
  // Preserve every actual project, revision, current stage and locally edited follow-up.
  const row=intake.find(r=>r.resolution==='created');
  if(!row||e.kind==='project'||e.expected)return {...e,intake};
  return {...e,intake,stage:row.initial_stage,stageSince:null,lostReason:row.solar.loss||null};
 });
}
export const channelOf=(e:CrmEntry)=>e.contactProfile?.source??e.intake?.[0]?.solar.channel??'unknown';
export const investment=(r:Intake)=>r.solar.intent.includes('listo para invertir')?'Listo para invertir':r.solar.intent.includes('alternativas de pago')?'Busca financiamiento':r.solar.intent?'En evaluación':'Sin respuesta';
export const sourceStages=['Lead Recibido','Lead no Contesta','No Contesta 2do Llamado','Lead en Curso','Se solicita Boleta Luz','Dimensionar','Se envía Pre-Cotización','Se agenda Visita Tecnica','Crédito Verde','Se envía cotización','Cliente en Negociación','Postergado','Cliente Ganado','Cliente Perdido'];
export function intakeMatches(row:Intake,client:CrmClient){
 const a=row.customer,b=client.details;
 const phone=(s:string)=>s.replace(/\D/g,'').slice(-9);
 return !!a.phone&&phone(a.phone)===phone(b.phone)||!!a.email&&a.email.trim().toLowerCase()===b.email.trim().toLowerCase()||a.name.trim().toLowerCase()===b.name.trim().toLowerCase();
}
export function intakeRows(entries:CrmEntry[],pending:Intake[]){
 const rows=new Map<string,{item:Intake;entry?:CrmEntry}>();
 for(const e of entries)for(const item of e.intake??[])if(!rows.has(item.id))rows.set(item.id,{item,entry:e});
 for(const item of pending)rows.set(item.id,{item});
 return [...rows.values()].sort((a,b)=>b.item.received_at.localeCompare(a.item.received_at));
}
