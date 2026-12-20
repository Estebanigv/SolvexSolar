import {z} from 'zod';
import {protectedApi} from '@/lib/supabase/api';
import {AccessError,checkOrigin,privateHeaders} from '@/lib/supabase/server';
import {loadIssued,montageCommand,type QuoteContext} from '@/lib/supabase/montage';
import {inlineMontage,montageSchema} from '@/lib/mail-montage';
import {cleanPhoto,requestRoof,roofAgent} from '@/lib/roof-agent';
export const maxDuration=100;
const revision=z.string().uuid().nullable();
const json=(data:unknown)=>Response.json(data,{headers:privateHeaders});

export async function GET(_:Request,context:QuoteContext){return protectedApi(async()=>{
 const {id,db}=await loadIssued(context);
 const state=await montageCommand(db,id,'read');
 return json({...state,provider:roofAgent()?.name??null});
})}

export async function POST(request:Request,context:QuoteContext){return protectedApi(async()=>{
 checkOrigin(request);
 const {id,db,q}=await loadIssued(context);
 const agent=roofAgent();
 if(!agent)throw new AccessError('El agente de IA aún no está conectado.',503);
 if(Number(request.headers.get('content-length'))>4100000)throw new AccessError('Reduce el tamaño de la foto.',413);
 const form=await request.formData();
 const file=form.get('photo');
 if(form.get('consent')!=='true'||form.get('provider')!==agent.name||form.has('panels'))throw new AccessError('Confirma el permiso y el proveedor antes de generar.',400);
 if(!(file instanceof File)||!file.size||file.size>4000000)throw new AccessError('Usa una foto de hasta 4 MB.',400);
 const version=revision.parse(form.get('revision')||null);
 const panels=z.number().int().min(1).max(200).parse(q.calculation.panels);
 const photo=await cleanPhoto(new Uint8Array(await file.arrayBuffer()));
 await montageCommand(db,id,'attempt',version);
 const image=await requestRoof(agent,photo,panels);
 return json({image:image.toString('base64'),panels});
})}

export async function PUT(request:Request,context:QuoteContext){return protectedApi(async()=>{
 checkOrigin(request);
 const {id,db,q}=await loadIssued(context);
 if(Number(request.headers.get('content-length'))>4000000)throw new AccessError('Reduce el tamaño del montaje.',413);
 const {revision:version,panels,method,montage}=z.object({revision,panels:z.number().int().positive(),method:z.enum(['manual','upload','agent']),montage:montageSchema}).strict().parse(await request.json());
 if(panels!==q.calculation.panels)throw new AccessError('La cantidad de paneles cambió. Revisa esta versión.',409);
 const image=await inlineMontage(montage,q.folio).catch(()=>{throw new AccessError('La imagen no es válida.',422)});
 const encoded=image.content.toString('base64');
 const saved=await montageCommand(db,id,'approve',version,encoded,method);
 return json({revision:saved.revision,image:encoded});
})}
export async function DELETE(request:Request,context:QuoteContext){return protectedApi(async()=>{
 checkOrigin(request);
 const {id,db}=await loadIssued(context);
 const body=z.object({revision:z.string().uuid()}).parse(await request.json());
 return json(await montageCommand(db,id,'remove',body.revision));
})}
