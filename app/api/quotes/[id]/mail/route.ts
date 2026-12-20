import {createHash,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import nodemailer from 'nodemailer';
import {z} from 'zod';
import {protectedApi} from '@/lib/supabase/api';
import {checkOrigin,privateHeaders,AccessError} from '@/lib/supabase/server';
import {mailCommand} from '@/lib/supabase/quote-mail';
import {sender,recipient,quoteMessage} from '@/lib/quote-mail';
import type {SavedQuote} from '@/lib/quote';
import {loadIssued as load,approvedAttachment,montageCommand,type QuoteContext as Context} from '@/lib/supabase/montage';
import {quotePdf} from '@/lib/pdf';

export const maxDuration=60;
async function attachment(q:SavedQuote,montage?:Uint8Array){
 async function asset(name:string){
  const bytes=await readFile(join(process.cwd(),'public','proposal',name));
  return new Uint8Array(bytes).buffer;
 }
 const [logo,roof,home]=await Promise.all([asset('logo-transparent-v2.png'),asset('solar-roof.jpg'),q.input.proposalContent?undefined:asset('solar-home.jpg')]);
 return Buffer.from(await quotePdf(q,logo,{roof,home,montage}));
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
 const {db,id,q,to,info}=await delivery(context);
 const state=await montageCommand(db,id,'read');
 const montage=approvedAttachment(q,state);
 const params=new URL(request.url).searchParams;
 if(params.has('pdf')){
  if(params.has('revision')&&params.get('revision')!==(state.revision??''))throw new AccessError('El fotomontaje cambió. Vuelve a abrir la propuesta.',409);
  return new Response(new Uint8Array(await attachment(q,montage?.content)),{headers:{...privateHeaders,'Content-Type':'application/pdf','Content-Disposition':'inline; filename="'+q.folio+'.pdf"'}});
 }
 const {subject,html}=quoteMessage(q,info.expires,undefined,new Date(),!!montage);
 return Response.json({subject,html:montage?html.replace('cid:'+montage.cid,'data:image/jpeg;base64,'+state.image):html,
   montageRevision:state.revision,montageAvailable:state.panels>0&&!state.locked,recipient:to,previous:info.previous,sentAt:info.sentAt},{headers:privateHeaders});
})}

export async function POST(request:Request,context:Context){return protectedApi(async()=>{
 checkOrigin(request);
 if(Number(request.headers.get('content-length'))>4_000_000)throw new AccessError('El fotomontaje es demasiado grande.',413);
 const body=z.object({montageRevision:z.string().uuid().nullable().optional(),recipient:z.string().email(),folio:z.string(),previous:z.string().uuid().nullable()}).strict().parse(await request.json());
 const {db,id,q,to,info}=await delivery(context);
 if(to!==body.recipient||q.folio!==body.folio||body.previous!==info.previous)throw new AccessError('La cotización cambió. Vuelve a revisar el correo.',409);
 const pass=process.env.SOLVEX_SMTP_PASSWORD;
 if(!pass)throw new AccessError('El buzón no está disponible en este entorno.',503);
 const state=await montageCommand(db,id,'read');
 if(state.revision!==(body.montageRevision??null))throw new AccessError('El fotomontaje cambió. Vuelve a revisar el correo.',409);
 const montage=approvedAttachment(q,state);
 const pdf=await attachment(q,montage?.content);
 const token=randomBytes(32).toString('hex');
 const hash=createHash('sha256').update(token).digest('hex');
 const transport=nodemailer.createTransport({host:'smtp.hostinger.com',port:465,secure:true,auth:{user:sender,pass},
  connectionTimeout:10000,greetingTimeout:8000,socketTimeout:18000,disableFileAccess:true,disableUrlAccess:true});
 await mailCommand(db,'reserve',id,hash,body.previous??'');
 // After reservation the database prevents further edits until this send completes.
 try{
  const current=await montageCommand(db,id,'read');
  if(current.revision!==state.revision)throw new AccessError('El fotomontaje cambió. Revisa la propuesta antes de enviar.',409);
 }catch(e){await mailCommand(db,'failed',id,hash);throw e}
 try{
  await transport.sendMail({from:{name:'Solvex Solar',address:sender},to:{name:'',address:to},...quoteMessage(q,info.expires,token,new Date(),!!montage),
    attachments:[{filename:q.folio+'.pdf',content:pdf,contentType:'application/pdf'},...(montage?[montage]:[])]});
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
