import {z} from 'zod';
import {protectedApi} from '@/lib/supabase/api';
import {requireCrmClient,requireCrmMember} from '@/lib/supabase/crm-access';
import {databaseError,privateHeaders} from '@/lib/supabase/server';

export function GET(request:Request){
  return protectedApi(async()=>{
    const {db,user,canViewAll}=await requireCrmMember();
    const params=new URL(request.url).searchParams;
    const client=params.get('client');
    const offset=z.coerce.number().int().min(0).parse(params.get('offset')??0);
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
