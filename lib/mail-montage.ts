import {z} from 'zod';
import {montageCid} from './quote-mail';

export const montageSchema=z.object({
 reviewed:z.literal(true),
 image:z.string().max(3_900_000).regex(/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/)
}).strict();

export async function inlineMontage(value:unknown,folio:string){
 const {image}=montageSchema.parse(value);
 const bytes=Buffer.from(image.slice(image.indexOf(',')+1),'base64');
 const sharp=(await import('sharp')).default;
 const raw=sharp(bytes,{limitInputPixels:24_000_000});
 const meta=await raw.metadata();
 if(!['jpeg','png'].includes(meta.format)||!image.startsWith('data:image/'+meta.format+';')||(meta.pages??1)>1)throw Error('Formato no válido');
 // Strip EXIF and location data before sending. No public image URL.
 const content=await raw.rotate().resize(1320,1000,{fit:'inside',withoutEnlargement:true}).jpeg({quality:88}).toBuffer();
 return {filename:'Fotomontaje-'+folio+'.jpg',content,contentType:'image/jpeg',cid:montageCid,contentDisposition:'inline' as const};
}
