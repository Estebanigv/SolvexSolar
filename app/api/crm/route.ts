import {attachIntake,type Intake} from '@/lib/crm-intake';
import {z} from 'zod';
import {protectedApi} from '@/lib/supabase/api';
import {checkOrigin,privateHeaders,AccessError,databaseError} from '@/lib/supabase/server';
import {withClientActivity,type ClientActivity,buildCrmEntries,commercialClients,splitProjectArchives,leadFollowupSchema,type CrmClient,type CrmStage,type CrmQuote,type CrmLead,type ProjectArchive} from '@/lib/crm';
import type {Followup} from '@/lib/followup';
import type {WorkPlan} from '@/lib/crm-pipeline';
import type {ContactProfile} from '@/lib/crm-work';
import {requireCrmClient,requireCrmMember} from '@/lib/supabase/crm-access';
import {reviewCount} from '@/lib/supabase/crm-reviews';

import {portfolioStream,progressType,type ProgressUpdate} from '@/lib/crm-load';

export async function GET(request:Request){return protectedApi(async()=>{
  const member=await requireCrmMember();
  if(request?.headers.get('accept')===progressType){
    return portfolioStream(update=>protectedApi(()=>readPortfolio(member,update)),privateHeaders);
  }
  return readPortfolio(member);
})}

async function readPortfolio({db,user,profile,canViewAll}:Awaited<ReturnType<typeof requireCrmMember>>,update?:ProgressUpdate){
  update?.(1);
  // Read every page, rather than silently omitting older leads or quote revisions.
  async function read<T>(table:string,columns:string,active:boolean|'abandoned'=false,projectIds?:string[]):Promise<T[]>{
    const rows:T[]=[];
    for(let offset=0;offset<20000;offset+=500){
      let query=db.from(table).select(columns).order(['crm_leads','crm_contact_profiles','crm_client_activity'].includes(table)?'client_id':['quote_followups','crm_project_archives','crm_initial_stages'].includes(table)?'project_id':table==='crm_logistics'?'opportunity_id':'id').range(offset,offset+499);
      if(active==='abandoned')query=query.not('deleted_at','is',null);
      else if(active)query=query.is('deleted_at',null);
      if((table==='clients'||table==='crm_client_activity')&&!canViewAll)query=query.eq('owner_id',user.id);
      if(['quotes','crm_leads','crm_contact_profiles','crm_logistics'].includes(table)){
        query=query.is('client.deleted_at',null);
        if(!canViewAll)query=query.eq('client.owner_id',user.id);
      }
      if(projectIds)query=query.in('project_id',projectIds);
      const {data,error}=await query;
      if(error)databaseError(error);
      rows.push(...(data??[]) as unknown as T[]);
      if((data?.length??0)<500)return rows;
    }
    throw new AccessError('La cartera supera el tamaño de esta vista. Solicita una vista paginada antes de continuar.',422);
  }
  const main=Promise.all([
    // RLS returns only assigned reviews and snapshots for visible, active clients.
    read<CrmClient>('clients','id,details,crm_number,created_at,updated_at,owner_id,owner:profiles!clients_owner_id_fkey(full_name,identification_color)',true),
    read<Omit<CrmQuote,'payload'>&{folio:string;total:number}>('quotes','id,client_id,project_id,created_at,sent_on,sent_channel,sent_recorded_at,email_reply_on,mail:quote_mail_events(id,recipient,sent_at,decision,responded_at,comment,reviewed_at),is_test,deleted_at,owner_id,folio:payload->>folio,total:payload->calculation->total,client:clients!inner(owner_id,deleted_at)'),
  ]).then(result=>{update?.(2);return result});
  const commercial=Promise.all([
    read<CrmLead>('crm_leads','client_id,status,stage_since,next_contact,expected_close,lost_reason,updated_at,client:clients!inner(owner_id,deleted_at)'),
    read<ContactProfile>('crm_contact_profiles','client_id,source,tags,priority,updated_at,client:clients!inner(owner_id,deleted_at)'),
    read<WorkPlan>('crm_logistics','opportunity_id,client_id,kind,approval,approved_on,origin,destination,drive_minutes,planned_on,installed_on,updated_at,client:clients!inner(owner_id,deleted_at)'),
    read<Intake>('crm_intake','id,opportunity_id,client_id,reason,resolution,received_at,customer,solar,initial_stage,chat_review_by,chat_observer_id'),
    reviewCount(db,canViewAll&&profile.role==='admin'),
    profile.role==='admin'?read<CrmClient>('clients','id,details,crm_number,updated_at,deleted_at,owner_id,owner:profiles!clients_owner_id_fkey(full_name,identification_color)','abandoned'):[],
    read<ProjectArchive>('crm_project_archives','project_id,client_id,archived_at'),
    read<ClientActivity>('crm_client_activity','client_id,last_activity_at'),
    read<{project_id:string;initial_stage:CrmStage}>('crm_initial_stages','project_id,initial_stage'),
  ]);
  const [[clients,quotes],[leads,profiles,plans,intake,pendingQuotes,abandoned,archives,activity,initialStages]]=await Promise.all([main,commercial]);
  update?.(3);
  const activeClients=commercialClients(clients,quotes,leads,intake);
  const projectIds=[...new Set(quotes.filter(q=>!q.is_test&&!q.deleted_at).map(q=>q.project_id))];
  const followups:(Followup&{project_id:string})[]=[];
  // Bound concurrency while avoiding a serial round trip per hundred projects.
  for(let start=0;start<projectIds.length;start+=400){
    const batch=projectIds.slice(start,start+400);
    const pages=await Promise.all(Array.from({length:Math.ceil(batch.length/100)},(_,i)=>
      read<Followup&{project_id:string}>('quote_followups','project_id,status,stage_since,next_contact,expected_close,lost_reason,updated_at',false,batch.slice(i*100,i*100+100))));
    followups.push(...pages.flat());
  }
  update?.(4);
  const tracking=new Map(followups.map(f=>[f.project_id,f]));
  const trials=profile.role==='admin'?quotes.filter(q=>q.is_test&&!q.deleted_at&&q.owner_id===user.id&&clients.some(c=>c.id===q.client_id&&c.owner_id===user.id))
    .map(q=>({id:q.id,folio:q.folio,project:q.project_id,mail:(q.mail??[]).map(m=>({...m,quoteId:q.id,folio:q.folio}))})):[];
  const commercialProfiles=new Map(profiles.map(p=>[p.client_id,p]));
  const initial=new Map(initialStages.map(row=>[row.project_id,row.initial_stage]));
  const all=attachIntake(buildCrmEntries(activeClients,quotes.map(q=>({...q,payload:{folio:q.folio,calculation:{total:q.total} as CrmQuote['payload']['calculation']},followup:tracking.get(q.project_id)})),leads,initial),intake).map(entry=>({...entry,contactProfile:commercialProfiles.get(entry.client.id)??null}));
  const {entries,archivedProjects}=splitProjectArchives(withClientActivity(all,activity),archives);
  const activeIds=new Set(entries.map(e=>e.id));
  return Response.json({
    entries,trials,abandoned,archivedProjects:profile.role==='admin'?archivedProjects:[],
    plans:plans.filter(p=>activeIds.has(p.opportunity_id)),pendingQuotes,canViewAll,
    canTrashLeads:profile.role==='admin',currentUserId:user.id,pendingIntake:intake.filter(r=>!r.client_id&&!r.resolution),
  },{headers:privateHeaders});
}

export async function PATCH(request:Request){return protectedApi(async()=>{
  checkOrigin(request);
  const {db,profile}=await requireCrmMember();
  if(profile.role!=='admin')throw new AccessError('Solo los administradores pueden cambiar el estado de actividad.',403);
  const body=await request.json();
  if(body&&typeof body==='object'&&'project' in body){
    const input=z.object({
      project:z.string().uuid(),client:z.string().uuid(),quote:z.string().uuid(),
      expected_owner:z.string().uuid(),restore_at:z.string().datetime({offset:true}).nullable(),
    }).strict().parse(body);
    const {data,error}=await db.rpc('crm_set_project_archive',{
      p_client:input.client,p_project:input.project,p_quote:input.quote,p_owner:input.expected_owner,p_restore_at:input.restore_at,
    });
    if(error?.code==='40001')throw new AccessError('El proyecto cambió o ya no está en tu cartera. Actualiza el CRM antes de continuar.',409);
    if(error)databaseError(error);
    if(!data)throw new AccessError('No se pudo confirmar el cambio del proyecto.',503);
    return Response.json({archivedAt:input.restore_at?null:data},{headers:privateHeaders});
  }
  const input=z.object({
    client:z.string().uuid(),expected_owner:z.string().uuid(),expected_updated_at:z.string().datetime({offset:true}),
  }).strict().parse(body);
  const {data,error}=await db.rpc('crm_trash_lead',input);
  if(error?.code==='40001')throw new AccessError('El lead cambió o ya no está en tu cartera. Actualiza el CRM antes de continuar.',409);
  if(error?.code==='55000')throw new AccessError('Este cliente ya tiene una cotización activa. Actualiza el CRM para ver su proyecto.',409);
  if(error)databaseError(error);
  if(!data)throw new AccessError('No se pudo confirmar el traslado a la papelera. Actualiza el CRM.',503);
  return Response.json({deleted_at:data},{headers:privateHeaders});
})}

export async function PUT(request:Request){return protectedApi(async()=>{
  checkOrigin(request);const {db,user,canViewAll}=await requireCrmMember();
  const body=leadFollowupSchema.parse(await request.json());
  const {client_id,expected,...values}=body;
  await requireCrmClient(db,user.id,client_id,canViewAll);
  const result=expected
    ?await db.from('crm_leads').update(values).eq('client_id',client_id).eq('updated_at',expected).select().maybeSingle()
    :await db.from('crm_leads').insert({client_id,...values}).select().single();
  if(result.error?.code==='23505'||(!result.error&&!result.data))throw new AccessError('Este lead cambió en otra sesión. Actualiza el CRM antes de guardar.',409);
  if(result.error)databaseError(result.error);
  return Response.json({lead:result.data},{headers:privateHeaders});
})}
