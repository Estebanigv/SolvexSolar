import {clientRef,type SentEmail} from './crm-pipeline';
import {z} from 'zod';
import type {QuoteInput, SavedQuote} from './quote';
import {dateSchema, chileDate} from './quote-history';
import {projectStage,stageKeys,type CrmStage,closingFields,type Followup,type ClosingFields} from './followup';
import type {ContactProfile} from './crm-work';

export {crmStages,stageKeys,type CrmStage} from './followup';
export const leadFollowupSchema = z.object({
  client_id: z.string().uuid(), status: z.enum(stageKeys),
  next_contact: dateSchema.nullable(), expected: z.string().datetime({offset:true}).nullable(),...closingFields,
});
export const crmNoteSchema = z.object({client_id:z.string().uuid(),body:z.string().trim().min(1).max(4000)});
export type CrmClient = {id:string;details:QuoteInput['customer'];updated_at:string;created_at?:string;crm_number?:number;deleted_at?:string|null;owner_id:string;owner?:{full_name:string;identification_color?:string|null}|null};
export type CrmLead = ClosingFields&{stage_since?:string|null;client_id:string;status:CrmStage;next_contact:string|null;updated_at:string};
export type MailEvent={id:string;sent_at:string;recipient:string;decision:'accepted'|'declined'|null;responded_at:string|null;comment:string|null;reviewed_at:string|null};
export type CrmQuote = {mail?:MailEvent[];id:string;project_id:string;client_id:string;created_at:string;sent_on:string|null;sent_channel?:string|null;sent_recorded_at?:string|null;email_reply_on?:string|null;is_test?:boolean;deleted_at?:string|null;owner_id:string;payload:Pick<SavedQuote,'folio'|'calculation'>;followup?:(Followup&{stage_since?:string|null})|null};
export type CrmEntry = {
  id:string;kind:'lead'|'project';client:CrmClient;stage:CrmStage;
  nextContact:string|null;expected:string|null;amount:number|null;
  mail?:(MailEvent&{folio:string;quoteId:string})[];
  quoteId:string|null;folio:string|null;revisions:number;updatedAt:string;
  stageSince?:string|null;firstQuotedAt?:string;lastQuotedAt?:string;lastSentOn?:string|null;lastEmail?:SentEmail|null;
  contactProfile?:ContactProfile|null;
  intake?:import('./crm-intake').Intake[];
  expectedClose?:string|null;lostReason?:string|null;
};
export type ClientActivity = {client_id:string;last_activity_at:string};
export function withClientActivity(entries:CrmEntry[],activity:ClientActivity[]){
  const latest=new Map(activity.map(row=>[row.client_id,row.last_activity_at]));
  return entries.map(entry=>{
    const at=latest.get(entry.client.id);
    return at&&Date.parse(at)>Date.parse(entry.updatedAt)?{...entry,updatedAt:at}:entry;
  });
}
export type CrmNote = {id:string;body:string;created_at:string;author_id:string;author?:{full_name:string}|null};

export type ArchivedProject=CrmEntry&{archivedAt:string};
export type ProjectArchive={project_id:string;client_id:string;archived_at:string};
export function splitProjectArchives(rows:CrmEntry[],archives:ProjectArchive[]){
  // Group all revisions before hiding projects. The last archived project
  // must not turn its client back into a brand new lead.
  const byProject=new Map(archives.map(a=>[a.project_id,a]));
  const entries:CrmEntry[]=[],archivedProjects:ArchivedProject[]=[];
  for(const row of rows){
    const archived=row.kind==='project'?byProject.get(row.id):undefined;
    if(archived&&archived.client_id===row.client.id)archivedProjects.push({...row,archivedAt:archived.archived_at});
    else entries.push(row);
  }
  return {entries,archivedProjects};
}

export type CrmTarget = {projectId?:string;clientId?:string;area?:'tasks'|'opportunities'|'logistics';pending?:boolean};
export function quoteCrmTarget(quote:Pick<SavedQuote,'id'|'projectId'|'isTest'|'input'>):CrmTarget|null{
  if(quote.id==='draft'||(quote.isTest??quote.input.isTest))return null;
  return {projectId:quote.projectId||quote.id};
}
export function findCrmTarget(entries:CrmEntry[],target:CrmTarget){
  return entries.find(entry=>target.projectId?entry.kind==='project'&&entry.id===target.projectId:!!target.clientId&&entry.client.id===target.clientId)??null;
}

// A test or discarded quote must not create a second, fictitious "Nuevo lead".
// Independently captured leads still exist even if someone ran a simulation.
export function commercialClients(clients:CrmClient[],quotes:Pick<CrmQuote,'client_id'|'deleted_at'|'is_test'>[],
  leads:Pick<CrmLead,'client_id'>[],intake:{client_id:string|null}[]){
  const quoted=new Set(quotes.map(q=>q.client_id));
  const active=new Set(quotes.filter(q=>!q.is_test&&!q.deleted_at).map(q=>q.client_id));
  for(const l of leads)active.add(l.client_id);
  for(const i of intake)if(i.client_id)active.add(i.client_id);
  return clients.filter(c=>!c.deleted_at&&(!quoted.has(c.id)||active.has(c.id)));
}

// Projects, not quote revisions, are sales opportunities. Unquoted clients remain leads.
export function buildCrmEntries(clients:CrmClient[],quotes:CrmQuote[],leads:CrmLead[],initialStages=new Map<string,CrmStage>()):CrmEntry[]{
  const customers=new Map(clients.filter(c=>!c.deleted_at).map(c=>[c.id,c]));
  const projects=new Map<string,CrmQuote[]>();
  for(const q of quotes){
    if(q.deleted_at||q.is_test||!customers.has(q.client_id))continue;
    projects.set(q.project_id,[...(projects.get(q.project_id)??[]),q]);
  }
  const quoted=new Set<string>();
  const entries:CrmEntry[]=[];
  for(const [id,versions] of projects){
    versions.sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id));
    const latest=versions[0],tracking=latest.followup;
    const sends=versions.filter(q=>q.sent_on).sort((a,b)=>b.sent_on!.localeCompare(a.sent_on!)||(b.sent_recorded_at??'').localeCompare(a.sent_recorded_at??'')||b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id));
    const mail=versions.flatMap(q=>(q.mail??[]).map(m=>({...m,quoteId:q.id,folio:q.payload.folio})))
      .sort((a,b)=>b.sent_at.localeCompare(a.sent_at));
    const email=sends.find(q=>q.sent_channel==='email');
    const stage=projectStage(tracking?.status,!!sends.length,initialStages.get(id));
    quoted.add(latest.client_id);
    entries.push({id,kind:'project',client:customers.get(latest.client_id)!,
      stage,
      stageSince:tracking?.stage_since??(!tracking&&!sends.length?versions[versions.length-1].created_at:null),firstQuotedAt:versions[versions.length-1].created_at,lastQuotedAt:latest.created_at,lastSentOn:sends[0]?.sent_on??null,
      lastEmail:email?{quoteId:email.id,folio:email.payload.folio,sentOn:email.sent_on!,recordedAt:email.sent_recorded_at??null,replyOn:email.email_reply_on??null}:null,
      nextContact:tracking?.next_contact??null,expected:tracking?.updated_at??null,
      expectedClose:tracking?.expected_close??null,lostReason:tracking?.lost_reason??null,
      amount:latest.payload.calculation.total,quoteId:latest.id,folio:latest.payload.folio,
      mail,revisions:versions.length,updatedAt:[...mail.map(m=>m.reviewed_at||m.responded_at||m.sent_at),latest.created_at,tracking?.updated_at??'',...sends.flatMap(q=>[q.sent_on!+'T12:00:00Z',q.email_reply_on?q.email_reply_on+'T12:00:00Z':''])].sort().at(-1)!});
  }
  const tracking=new Map(leads.map(l=>[l.client_id,l]));
  for(const client of customers.values())if(!quoted.has(client.id)){
    const lead=tracking.get(client.id);
    entries.push({id:client.id,kind:'lead',client,stage:lead?projectStage(lead.status,false):'new',stageSince:lead?lead.stage_since:client.created_at,
      nextContact:lead?.next_contact??null,expected:lead?.updated_at??null,
      expectedClose:lead?.expected_close??null,lostReason:lead?.lost_reason??null,
      amount:null,quoteId:null,folio:null,revisions:0,updatedAt:lead?.updated_at??client.created_at??client.updated_at});
  }
  return entries.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)||a.id.localeCompare(b.id));
}
export const closedCrmEntry=(entry:CrmEntry)=>entry.stage==='accepted'||entry.stage==='rejected';
export const contactDue=(entry:CrmEntry,today=chileDate())=>!closedCrmEntry(entry)&&!!entry.nextContact&&entry.nextContact<=today;
export function filterCrmEntries(entries:CrmEntry[],search:string,owner:string,due:boolean,today=chileDate()){
  const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es');
  const query=normalize(search.trim()),digits=query.replace(/\D/g,'');
  const byPhone=digits.length>=4&&/^[+\d ().-]+$/.test(query);
  return entries.filter(e=>{
    if(owner&&e.client.owner_id!==owner||due&&!contactDue(e,today))return false;
    if(!query)return true;
    const customer=e.client.details,records=e.intake??[];
    if(byPhone&&[customer.phone,...records.map(r=>r.customer.phone)].some(phone=>phone.replace(/\D/g,'').includes(digits)))return true;
    return normalize([customer.name,customer.email,customer.phone,customer.commune,e.folio,
      ...records.flatMap(r=>[r.id,r.solar.service,r.solar.stage,r.solar.site,r.solar.intent,r.solar.campaign,
        r.solar.source,r.customer.name,r.customer.commune,r.customer.email,r.customer.phone]),
      clientRef(e.client.crm_number),...e.contactProfile?.tags??[]].join(' ')).includes(query);
  });
}
