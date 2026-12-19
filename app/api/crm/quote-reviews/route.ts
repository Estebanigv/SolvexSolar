import {z} from 'zod';
import {protectedApi} from '@/lib/supabase/api';
import {requireCrmMember} from '@/lib/supabase/crm-access';
import {AccessError,checkOrigin,databaseError,privateHeaders} from '@/lib/supabase/server';

async function requireSupervisor(){
  const member=await requireCrmMember();
  if(member.profile.role!=='admin'||!member.canViewAll)throw new AccessError('Bandeja no disponible.',403);
  return member;
}

export function GET(){return protectedApi(async()=>{
  const {db}=await requireSupervisor();
  const {data,error}=await db.from('crm_quote_review_queue').select('*').order('project_id');
  if(error)databaseError(error);
  return Response.json(data??[],{headers:privateHeaders});
})}

export function PATCH(request:Request){return protectedApi(async()=>{
  checkOrigin(request);
  const {db,user}=await requireSupervisor();
  const {project,quote,note}=z.object({
    project:z.string().uuid(),quote:z.string().uuid(),note:z.string().trim().min(1).max(1500)
  }).strict().parse(await request.json());
  const {data,error}=await db.from('crm_quote_reviews').update({decision_note:note})
    .eq('project_id',project).eq('quote_id',quote).eq('reviewer_id',user.id)
    .is('reviewed_at',null).select('reviewed_at,decision_note').maybeSingle();
  if(error)databaseError(error);
  if(!data)throw new AccessError('La revisión ya se cerró o no está asignada a tu cuenta. Actualiza la bandeja.',409);
  return Response.json(data,{headers:privateHeaders});
})}
