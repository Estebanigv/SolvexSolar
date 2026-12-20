import 'server-only';
import {z} from 'zod';
import {AccessError} from './supabase/server';
import {sketchPrompt} from './gemini';

export function roofAgent(){
 if(process.env.SOLVEX_ROOF_ENABLED!=='true')return null;
 const url=process.env.SOLVEX_ROOF_URL,key=process.env.SOLVEX_ROOF_KEY,name=process.env.SOLVEX_ROOF_PROVIDER?.trim();
 if(!url||!key||!name||!URL.canParse(url))return null;
 const parsed=new URL(url);
 if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.search||parsed.hash)return null;
 return {url,key,name};
}
export async function cleanPhoto(input:Uint8Array){
 try{
  const sharp=(await import('sharp')).default;
  const source=sharp(input,{limitInputPixels:24000000});
  const meta=await source.metadata();
  if(!['jpeg','png'].includes(meta.format)||(meta.pages??1)>1)throw Error();
  const bytes=await source.rotate().resize(1600,1200,{fit:'inside',withoutEnlargement:true}).jpeg({quality:88}).toBuffer();
  if(bytes.length>2200000)throw Error();
  return bytes;
 }catch{throw new AccessError('Usa una fotografía JPG o PNG válida de hasta 24 megapíxeles.',422)}
}

export async function requestRoof(agent:NonNullable<ReturnType<typeof roofAgent>>,photo:Buffer,panels:number){
 const prompt=sketchPrompt({style:'fotomontaje',panels,instructions:''});
 try{
  const response=await fetch(agent.url,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(85000),
   headers:{'Content-Type':'application/json',Authorization:'Bearer '+agent.key},
   body:JSON.stringify({panels,prompt,image:photo.toString('base64'),mime:'image/jpeg',store:false})});
  if(!response.ok||!response.body){await response.body?.cancel();throw Error()}
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];
  let size=0;
  while(true){
   const {done,value}=await reader.read();if(done)break;
   size+=value.length;if(size>7000000){await reader.cancel();throw Error()}
   chunks.push(value);
  }
  const output=z.object({image:z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/),mime:z.enum(['image/jpeg','image/png']),panels:z.literal(panels)}).parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  return await cleanPhoto(Buffer.from(output.image,'base64'));
 }catch{throw new AccessError('El agente no devolvió un fotomontaje válido. Puedes usar el modo manual. No se realizó otro intento.',502)}
}
