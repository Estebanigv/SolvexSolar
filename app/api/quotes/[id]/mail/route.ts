import {createHash,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import nodemailer from 'nodemailer';
import {z} from 'zod';
import {protectedApi} from '@/lib/supabase/api';
import {checkOrigin,privateHeaders,databaseError,AccessError} from '@/lib/supabase/server';
import {requireCrmMember,requireCrmClient} from '@/lib/supabase/crm-access';
import {mailCommand} from '@/lib/supabase/quote-mail';
import {sender,recipient,quoteMessage} from '@/lib/quote-mail';
import type {SavedQuote} from '@/lib/quote';
import {quotePdf} from '@/lib/pdf';

export const maxDuration=60;
type Context={params:Promise<{id:string}>};
async function load(context:Context){
 const id=z.string().uuid().parse((await context.params).id);
 const {db,user,canViewAll,profile}=await requireCrmMember();
 const {data,error}=await db.from('quotes').select('payload,client_id,is_test,owner_id').eq('id',id).is('deleted_at',null).maybeSingle();
 if(error)databaseError(error);
 if(!data||(data.is_test&&(profile.role!=='admin'||user.id!==data.owner_id)))throw new AccessError('La cotización ya no está disponible.',404);
 await requireCrmClient(db,user.id,data.client_id,canViewAll);
 return {db,id,q:{...data.payload,isTest:data.is_test} as SavedQuote};
}
async function attachment(q:SavedQuote){
 async function asset(name:string){
  const bytes=await readFile(join(process.cwd(),'public','proposal',name));
  return new Uint8Array(bytes).buffer;
 }
 const [logo,roof,home]=await Promise.all([asset('logo-transparent-v2.png'),asset('solar-roof.jpg'),q.input.proposalContent?undefined:asset('solar-home.jpg')]);
 return Buffer.from(await quotePdf(q,logo,{roof,home}));
}
async function delivery(context:Context){
 const {db,id,q}=await load(context);
 // The database verifies the test enrollment, owner and fixed address on preview and reserve.
 const to=recipient(q,q.isTest===true);
 if(!to)throw new AccessError('Revisa el correo del cliente y emite una versión con una dirección válida.',422);
 const info=await mailCommand(db,'preview',id);
 if(info.folio!==q.folio||info.total!==q.calculation.total)throw new AccessError('Revisa la versión emitida.',409);
 return {db,id,q,to,info};
}
export async function GET(request:Request,context:Context){return protectedApi(async()=>{
 const {q,to,info}=await delivery(context);
 if(new URL(request.url).searchParams.has('pdf')){
  return new Response(new Uint8Array(await attachment(q)),{headers:{...privateHeaders,'Content-Type':'application/pdf','Content-Disposition':'inline; filename="'+q.folio+'.pdf"'}});
 }
 const {subject,html}=quoteMessage(q,info.expires);
 return Response.json({subject,html,recipient:to,previous:info.previous,sentAt:info.sentAt},{headers:privateHeaders});
})}

export async function POST(request:Request,context:Context){return protectedApi(async()=>{
 checkOrigin(request);
 const body=z.object({recipient:z.string().email(),folio:z.string(),previous:z.string().uuid().nullable()}).strict().parse(await request.json());
 const {db,id,q,to,info}=await delivery(context);
 if(to!==body.recipient||q.folio!==body.folio||body.previous!==info.previous)throw new AccessError('La cotización cambió. Vuelve a revisar el correo.',409);
 const pass=process.env.SOLVEX_SMTP_PASSWORD;
 if(!pass)throw new AccessError('El buzón no está disponible en este entorno.',503);
 const pdf=await attachment(q);
 const token=randomBytes(32).toString('hex');
 const hash=createHash('sha256').update(token).digest('hex');
 const transport=nodemailer.createTransport({host:'smtp.hostinger.com',port:465,secure:true,auth:{user:sender,pass},
  connectionTimeout:10000,greetingTimeout:8000,socketTimeout:18000,disableFileAccess:true,disableUrlAccess:true});
 await mailCommand(db,'reserve',id,hash,body.previous??'');
 try{
  await transport.sendMail({from:{name:'Solvex Solar',address:sender},to:{name:'',address:to},...quoteMessage(q,info.expires,token),
    attachments:[{filename:q.folio+'.pdf',content:pdf,contentType:'application/pdf'}]});
 }catch(error){
  const e=error as {command?:string;responseCode?:number};
  if(e.command==='DATA'&&!e.responseCode)throw new AccessError('Se interrumpió la confirmación del buzón. Verifica el envío antes de repetirlo.',502);
  await mailCommand(db,'failed',id,hash);
  throw new AccessError('El buzón no confirmó el envío. Revisa la dirección e inténtalo de nuevo.',502);
 }
 // Idempotent database completion. Never repeat the SMTP operation automatically.
 try{await mailCommand(db,'sent',id,hash)}
 catch{try{await mailCommand(db,'sent',id,hash)}catch{
  throw new AccessError('El buzón aceptó el correo pero falta confirmar el registro en CRM. Avisa al administrador antes de reenviar.',503);
 }}
 return Response.json({ok:true},{headers:privateHeaders});
})}
export async function PATCH(request:Request,context:Context){return protectedApi(async()=>{
 checkOrigin(request);
 const {event}=z.object({event:z.string().uuid()}).strict().parse(await request.json());
 const {db,id}=await load(context);
 await mailCommand(db,'review',id,'',event);
 return Response.json({ok:true},{headers:privateHeaders});
})}
