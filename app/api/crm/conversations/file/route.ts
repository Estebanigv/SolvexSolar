import {z} from 'zod';
import {protectedApi} from '@/lib/supabase/api';
import {requireMember,AccessError,databaseError,privateHeaders} from '@/lib/supabase/server';

const mediaTypes:Record<string,string>={
  jpg:'image/jpeg',png:'image/png',webp:'image/webp',pdf:'application/pdf',
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
export function GET(request:Request){
  return protectedApi(async()=>{
    const {db}=await requireMember();
    const params=new URL(request.url).searchParams;
    const id=z.string().regex(/^[a-zA-Z0-9]{20}$/).parse(params.get('message'));
    // Both the attachment row and the storage object require visibility of the parent message.
    const {data,error}=await db.from('crm_chat_files').select('object_key,thumb_key,filename').eq('message_id',id).maybeSingle();
    if(error)databaseError(error);
    const thumb=params.get('thumb')==='1';
    const key=thumb?data?.thumb_key:data?.object_key;
    if(!key||!data)throw new AccessError('Archivo no disponible.',404);
    const ext=key.split('.').pop()!;
    if(!Object.hasOwn(mediaTypes,ext))throw new AccessError('Formato no disponible.',415);
    const blob=await db.storage.from('crm-archivos').download(key);
    if(blob.error||!blob.data)throw new AccessError('Archivo no disponible.',404);
    const disposition=ext==='docx'||params.get('download')==='1'?'attachment':'inline';
    const filename=thumb?'vista.webp':data.filename.replace(/[^a-zA-Z0-9_.-]/g,'_');
    return new Response(blob.data,{headers:{...privateHeaders,
      'X-Content-Type-Options':'nosniff','Content-Type':mediaTypes[ext],
      'Content-Disposition':disposition+'; filename="'+filename+'"',
      'Content-Length':String(blob.data.size),'Cross-Origin-Resource-Policy':'same-origin',
      'Referrer-Policy':'no-referrer'}});
  });
}
