import {createClient} from '@supabase/supabase-js';
import {supabaseUrl} from '@/lib/supabase/config';
import {createHash} from 'node:crypto';
import {verifyMeta,incoming,voice,downloadMedia,fileFormats} from '@/lib/whatsapp-incoming';

export const maxDuration=60;

function settings(){
  const {WHATSAPP_ENABLED,WHATSAPP_VERIFY_TOKEN:verify,WHATSAPP_WABA_ID:account,WHATSAPP_PHONE_NUMBER_ID:line,
    WHATSAPP_APP_SECRET:secret,WHATSAPP_ACCESS_TOKEN:token,WHATSAPP_GRAPH_VERSION:version,
    WHATSAPP_REVIEWER_ID:reviewer,SUPABASE_SECRET_KEY:key}=process.env;
  if(WHATSAPP_ENABLED!=='true'||!verify||verify.length<24||!secret||!token||!key||!reviewer||
    !account||!line||!version||!/^v\d+\.\d+$/.test(version)||!/^\d+$/.test(line)||!/^\d+$/.test(account))return null;
  return {verify,account,line,secret,token,version,reviewer,key};
}
const reply=(status:number,body='')=>new Response(body,{status,headers:{'Cache-Control':'no-store','Content-Type':'text/plain'}});
export function GET(request:Request){
  const cfg=settings();
  if(!cfg)return reply(404);
  const p=new URL(request.url).searchParams,challenge=p.get('hub.challenge');
  if(p.get('hub.mode')!=='subscribe'||p.get('hub.verify_token')!==cfg.verify||!challenge||!/^\d+$/.test(challenge))return reply(403);
  return reply(200,challenge);
}
export async function POST(request:Request){
  const cfg=settings();
  if(!cfg)return reply(404);
  const raw=new Uint8Array(await request.arrayBuffer());
  if(raw.length>2000000)return reply(413);
  if(!verifyMeta(raw,request.headers.get('x-hub-signature-256'),cfg.secret))return reply(403);
  try{
    const events=incoming(JSON.parse(new TextDecoder().decode(raw)),cfg.account,cfg.line);
    const db=createClient(supabaseUrl,cfg.key,{auth:{persistSession:false,autoRefreshToken:false}});
    for(const {media,file,...message} of events){
      if(media){
        const prior=await db.from('crm_messages').select('id').eq('id',message.id).maybeSingle();
        if(prior.error)return reply(503);
        if(prior.data)continue;
      }
      const audio=media?await voice(media,cfg.line,cfg.version,cfg.token):{};
      const {error}=await db.rpc('crm_incoming_whatsapp',{event:{...message,...audio},reviewer:cfg.reviewer});
      if(error)return reply(503);
      if(file&&(!file.mime_type||Object.hasOwn(fileFormats,file.mime_type.split(';')[0]))){
        const prior=await db.from('crm_chat_files').select('message_id').eq('message_id',message.id).maybeSingle();
        if(prior.error)return reply(503);
        if(prior.data)continue;
        const image=message.attachment==='image';
        const {buffer,mime,checksum}=await downloadMedia(file,cfg.line,cfg.version,cfg.token,image?'image':'document');
        const ext=fileFormats[mime];
        const object_key=checksum+'.'+ext;
        const bucket=db.storage.from('crm-archivos');
        async function upload(key:string,content:Buffer,type:string){
          const result=await bucket.upload(key,content,{contentType:type,upsert:false,cacheControl:'0'});
          if(result.error&&String(result.error.statusCode)!=='409')throw result.error;
        }
        let thumb_key=null;
        if(image){
          const sharp=(await import('sharp')).default;
          const photo=sharp(buffer,{limitInputPixels:40000000});
          const format=(await photo.metadata()).format;
          if(format!==(ext==='jpg'?'jpeg':ext))throw Error('Invalid image');
          const thumb=await photo.rotate().resize(480,400,{fit:'inside',withoutEnlargement:true}).webp({quality:78}).toBuffer();
          thumb_key=createHash('sha256').update(thumb).digest('hex')+'.webp';
          await upload(thumb_key,thumb,'image/webp');
        }else if(ext==='pdf'?buffer.toString('ascii',0,5)!=='%PDF-':!buffer.includes('word/document.xml')){
          throw Error('Invalid document');
        }
        await upload(object_key,buffer,mime);
        const result=await db.from('crm_chat_files').insert({message_id:message.id,object_key,thumb_key,
          filename:(image?'Foto-':'Documento-')+message.id.slice(-6)+'.'+ext,size_bytes:buffer.length,matched_by:'whatsapp'});
        if(result.error&&result.error.code!=='23505')return reply(503);
      }
    }
    return reply(200,'OK');
  }catch{return reply(503)}
}
