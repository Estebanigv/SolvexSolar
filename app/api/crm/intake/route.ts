import {protectedApi} from '@/lib/supabase/api';
import {requireMember,checkOrigin,privateHeaders,AccessError,databaseError} from '@/lib/supabase/server';
import {decisionSchema} from '@/lib/crm-intake';
import {reviewCount} from '@/lib/supabase/crm-reviews';

// Refresh just the caller's unresolved reviews, without reloading quotes or open forms.
export async function GET(request:Request){return protectedApi(async()=>{
 const {db,user}=await requireMember(true);
 const item=new URL(request.url).searchParams.get('item');
 if(item!==null){
  if(!item||item.length>100)throw new AccessError('Solicitud no válida.',400);
  const {data,error}=await db.rpc('crm_intake_candidates',{item});
  if(error)databaseError(error);
  return Response.json(data??[],{headers:privateHeaders});
 }
 const [{data,error},permission]=await Promise.all([db.from('crm_intake')
  .select('id,opportunity_id,client_id,reason,resolution,received_at,customer,solar,initial_stage,chat_review_by,chat_observer_id')
  .or(`reviewer_id.eq.${user.id},chat_observer_id.eq.${user.id}`).is('resolution',null).is('client_id',null).order('received_at',{ascending:false}).limit(501),
  db.rpc('crm_can_view_all')]);
 if(error)databaseError(error);
 if(permission.error)databaseError(permission.error);
 const canViewAll=permission.data===true;
 const pendingQuotes=await reviewCount(db,canViewAll);
 return Response.json({reviewer:user.id,canViewAll,pendingQuotes,items:data&&data.length<=500?data:null},{headers:privateHeaders});
})}

export async function POST(request:Request){return protectedApi(async()=>{
 checkOrigin(request);
 const {db}=await requireMember(true);
 const values=decisionSchema.parse(await request.json());
 const {error}=await db.rpc('resolve_crm_intake',values);
 if(error?.code==='40001')throw new AccessError('El caso ya se resolvió o no está en tu bandeja. Actualiza el CRM.',409);
 if(error?.code==='23505')throw new AccessError('El teléfono o correo ya figura en Clientes. Revisa también la papelera antes de vincular.',409);
 if(error?.code==='22023')throw new AccessError('El cliente o responsable ya no está disponible.',422);
 if(error)databaseError(error);
 return Response.json({ok:true},{headers:privateHeaders});
})}
