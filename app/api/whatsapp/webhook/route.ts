import {createClient} from '@supabase/supabase-js';
import {supabaseUrl} from '@/lib/supabase/config';
import {verifyMeta,incoming,voice} from '@/lib/whatsapp-incoming';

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
    for(const {media,...message} of events){
      if(media){
        const prior=await db.from('crm_messages').select('id').eq('id',message.id).maybeSingle();
        if(prior.error)return reply(503);
        if(prior.data)continue;
      }
      const audio=media?await voice(media,cfg.line,cfg.version,cfg.token):{};
      const {error}=await db.rpc('crm_incoming_whatsapp',{event:{...message,...audio},reviewer:cfg.reviewer});
      if(error)return reply(503);
    }
    return reply(200,'OK');
  }catch{return reply(503)}
}
