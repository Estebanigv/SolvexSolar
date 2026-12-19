import {z} from 'zod';
import {protectedApi} from '@/lib/supabase/api';
import {requireCrmClient,requireCrmMember} from '@/lib/supabase/crm-access';
import {AccessError,databaseError,privateHeaders} from '@/lib/supabase/server';

export function GET(request:Request){
  return protectedApi(async()=>{
    const {db,user,profile,canViewAll}=await requireCrmMember();
    const params=new URL(request.url).searchParams;
    const client=params.get('client');
    const offset=z.coerce.number().int().min(0).parse(params.get('offset')??0);
    const review=params.get('review');
    if(review!==null){
      if(client!==null)throw new AccessError('Elige una sola conversación.',400);
      if(profile.role!=='admin')throw new AccessError('Revisión no disponible.',404);
      z.string().regex(/^[a-zA-Z0-9]{20}$/).parse(review);
      let query=db.from('crm_messages')
        .select('id,sent_at,body,outgoing,attachment,has_audio,channel,ad_ref,file:crm_chat_files(filename,size_bytes,matched_by),crm_intake!inner(id)')
        .eq('intake_id',review).eq('channel','launchpro')
        .is('crm_intake.resolution',null).is('crm_intake.client_id',null)
        .order('sent_at').order('position').order('id').range(offset,offset+199);
      // RLS also checks that the original reviewer is still responsible for the case.
      query=canViewAll
        ?query.or(`and(reviewer_id.eq.${user.id},chat_review_by.eq.${user.id}),chat_observer_id.eq.${user.id}`,{referencedTable:'crm_intake'})
        :query.eq('crm_intake.reviewer_id',user.id).eq('crm_intake.chat_review_by',user.id);
      const {data,error}=await query;
      if(error)databaseError(error);
      if(!offset&&!data?.length)throw new AccessError('Revisión no disponible.',404);
      return Response.json(data,{headers:privateHeaders});
    }
    if(client===null){
      const {data,error}=await db.from('crm_inbox').select('*')
        .order('sent_at',{ascending:false}).order('client_id').range(offset,offset+199);
      if(error)databaseError(error);
      return Response.json(data,{headers:privateHeaders});
    }
    z.string().uuid().parse(client);
    await requireCrmClient(db,user.id,client,canViewAll);
    const {data,error}=await db.from('crm_messages')
      .select('id,sent_at,body,outgoing,attachment,has_audio,channel,ad_ref,file:crm_chat_files(filename,size_bytes,matched_by),crm_intake!inner(client_id)')
      .eq('crm_intake.client_id',client).order('sent_at').order('position').order('id')
      .range(offset,offset+199);
    if(error)databaseError(error);
    return Response.json(data,{headers:privateHeaders});
  });
}
