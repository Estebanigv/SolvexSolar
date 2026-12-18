import {z} from 'zod';
import {protectedApi} from '@/lib/supabase/api';
import {requireCrmMember} from '@/lib/supabase/crm-access';
import {AccessError,databaseError,privateHeaders} from '@/lib/supabase/server';

export function GET(request:Request){
  return protectedApi(async()=>{
    const {db}=await requireCrmMember();
    const id=z.string().regex(/^[a-zA-Z0-9]{20}$/).parse(new URL(request.url).searchParams.get('message'));
    // The clip policy also checks the parent message and current client owner.
    const {data,error}=await db.from('crm_voice_clips').select('content,media_type').eq('message_id',id).maybeSingle();
    if(error)databaseError(error);
    if(!data?.content?.startsWith('\\x'))throw new AccessError('Audio no disponible.',404);
    const bytes=Buffer.from(data.content.slice(2),'hex');
    const size=bytes.length,range=request.headers.get('range');
    const headers={...privateHeaders,'Content-Type':bytes.toString('ascii',0,4)==='OggS'?'audio/ogg':data.media_type,'Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff'};
    if(!range)return new Response(bytes,{headers:{...headers,'Content-Length':String(size)}});
    const match=/^bytes=(\d*)-(\d*)$/.exec(range);
    const start=match?.[1]?Number(match[1]):Math.max(0,size-Number(match?.[2]));
    const end=match?.[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1;
    if(!match||start>end)return new Response(null,{status:416,headers:{...headers,'Content-Range':'bytes */'+size}});
    return new Response(bytes.subarray(start,end+1),{status:206,headers:{...headers,
      'Content-Length':String(end-start+1),'Content-Range':'bytes '+start+'-'+end+'/'+size}});
  });
}
