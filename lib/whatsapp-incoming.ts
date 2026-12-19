import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';

export function verifyMeta(raw:Uint8Array,signature:string|null,secret:string){
  if(!secret||!signature||!/^sha256=[0-9a-f]{64}$/i.test(signature))return false;
  const digest=createHmac('sha256',secret).update(raw).digest();
  return timingSafeEqual(digest,Buffer.from(signature.slice(7),'hex'));
}
const delivery=z.object({
  object:z.literal('whatsapp_business_account'),
  entry:z.array(z.object({id:z.string(),changes:z.array(z.object({field:z.string(),value:z.unknown()}))})),
});
const attachmentFields={id:z.string().regex(/^\d+$/),sha256:z.string().optional(),mime_type:z.string().optional(),caption:z.string().optional()};
const valueSchema=z.object({
  messaging_product:z.literal('whatsapp'),
  metadata:z.object({phone_number_id:z.string()}),
  contacts:z.array(z.object({wa_id:z.string(),profile:z.object({name:z.string()}).optional()})).default([]),
  messages:z.array(z.object({
    from:z.string().regex(/^[1-9]\d{7,14}$/),id:z.string().min(1),timestamp:z.string().regex(/^\d{10}$/),type:z.string(),
    text:z.object({body:z.string()}).optional(),
    audio:z.object({id:z.string().regex(/^\d+$/),sha256:z.string().optional()}).optional(),
    image:z.object(attachmentFields).optional(),video:z.object({caption:z.string().optional()}).optional(),
    document:z.object({...attachmentFields,filename:z.string().optional()}).optional(),
    button:z.object({text:z.string()}).optional(),
    interactive:z.object({button_reply:z.object({title:z.string()}).optional(),list_reply:z.object({title:z.string()}).optional()}).optional(),
    referral:z.object({source_type:z.string().optional(),source_id:z.string().optional(),headline:z.string().optional()}).optional(),
  })).default([]),
});
const hash=(text:string)=>createHash('sha256').update(text).digest('hex').slice(0,20);
export function incoming(raw:unknown,account:string,line:string){
  return delivery.parse(raw).entry.filter(e=>e.id===account).flatMap(e=>e.changes.filter(c=>c.field==='messages').flatMap(c=>{
    const v=valueSchema.parse(c.value);
    if(v.metadata.phone_number_id!==line)return [];
    return v.messages.map((m,position)=>{
      const body=m.text?.body??m.image?.caption??m.video?.caption??m.document?.caption??m.document?.filename??
        m.button?.text??m.interactive?.button_reply?.title??m.interactive?.list_reply?.title??'';
      const attachment=m.type==='audio'?'voice':['image','video','document'].includes(m.type)?m.type:body?null:'other';
      const ad=m.referral?.source_type==='ad'?m.referral.source_id?.slice(0,128):undefined;
      return {id:hash(line+':'+m.id),thread:hash(line+':'+m.from),sent:new Date(Number(m.timestamp)*1000).toISOString(),
        phone:m.from,name:v.contacts.find(c=>c.wa_id===m.from)?.profile?.name.trim().slice(0,100),body,attachment,
        ad,headline:ad?m.referral?.headline?.slice(0,300):undefined,position,media:m.audio,file:m.type==='image'?m.image:m.type==='document'?m.document:undefined};
    });
  }));
}

type Media={id:string;sha256?:string};
export const fileFormats:Record<string,string>={
  'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx'
};
export async function downloadMedia(media:Media,line:string,version:string,token:string,kind:'voice'|'image'|'document'){
  if(!/^\d+$/.test(media.id))throw Error('Invalid media id');
  const init={headers:{Authorization:'Bearer '+token},redirect:'error' as const,signal:AbortSignal.timeout(20000)};
  const details=await fetch('https://graph.facebook.com/'+version+'/'+media.id+'?phone_number_id='+line,init);
  if(!details.ok)throw Error('Media unavailable');
  const meta=z.object({url:z.string(),mime_type:z.string(),file_size:z.coerce.number().int().min(128).max(12000000),sha256:z.string()}).parse(await details.json());
  const url=new URL(meta.url);
  const mime=meta.mime_type.split(';')[0].trim();
  const allowed=kind==='voice'?/^audio\/(mpeg|ogg|aac|mp4|amr)$/.test(mime):Object.hasOwn(fileFormats,mime)&&mime.startsWith(kind==='image'?'image/':'application/');
  if(url.origin!=='https://lookaside.fbsbx.com'||url.username||url.password||!allowed)throw Error('Invalid media');
  const response=await fetch(url,init);
  if(!response.ok||!response.body)throw Error('Download failed');
  const reader=response.body.getReader(),parts:Uint8Array[]=[];
  let length=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    length+=value.length;
    if(length>meta.file_size){await reader.cancel();throw Error('Oversize')}
    parts.push(value);
  }
  const buffer=Buffer.concat(parts);
  const sum=createHash('sha256').update(buffer).digest();
  if(length!==meta.file_size||[meta.sha256,media.sha256].some(s=>s&&s!==sum.toString('hex')&&s!==sum.toString('base64')))throw Error('Invalid checksum');
  return {buffer,checksum:sum.toString('hex'),mime};
}
export async function voice(media:Media,line:string,version:string,token:string){
  const {buffer,checksum,mime}=await downloadMedia(media,line,version,token,'voice');
  return {audio:buffer.toString('base64'),checksum,mime};
}
