import 'server-only';
import {z} from 'zod';
import {requireCrmClient,requireCrmMember} from './crm-access';
import {AccessError,databaseError} from './server';
import type {SavedQuote} from '../quote';
import {isIssued} from '../quote-issuance';
import type {SupabaseClient} from '@supabase/supabase-js';
import {montageCid} from '../quote-mail';

export type QuoteContext={params:Promise<{id:string}>};
export async function loadIssued(context:QuoteContext){
 const id=z.string().uuid().parse((await context.params).id);
 const {db,user,canViewAll,profile}=await requireCrmMember();
 const {data,error}=await db.from('quotes').select('payload,client_id,is_test,owner_id').eq('id',id).is('deleted_at',null).maybeSingle();
 if(error)databaseError(error);
 if(!data||!isIssued(data.payload)||(data.is_test&&(profile.role!=='admin'||user.id!==data.owner_id)))throw new AccessError('La cotización emitida no está disponible.',404);
 await requireCrmClient(db,user.id,data.client_id,canViewAll);
 return {db,id,q:{...data.payload,isTest:data.is_test} as SavedQuote};
}

type Result={locked:boolean;revision:string|null;image:string|null;panels:number;method:string|null};
export async function montageCommand(db:SupabaseClient,id:string,action:'read'|'attempt'|'remove'|'approve',version:string|null=null,image:string|null=null,method:string|null=null){
 const secret=process.env.SOLVEX_DELIVERY_SECRET;
 if(!secret)throw new AccessError('El almacenamiento de fotomontajes no está configurado.',503);
 const {data,error}=await db.rpc('quote_montage',{p_quote:id,p_secret:secret,p_action:action,p_version:version,p_image:image,p_method:method});
 if(error)databaseError(error);
 if(data?.error==='quota')throw new AccessError('Alcanzaste el límite diario de cinco generaciones. Puedes preparar una distribución manual.',429);
 if(data?.error==='locked')throw new AccessError('Esta propuesta ya no admite cambios. Crea una nueva versión.',409);
 if(!data||data.error)throw new AccessError('El fotomontaje cambió. Vuelve a abrir la propuesta.',409);
 return data as Result;
}
export function approvedAttachment(q:SavedQuote,saved:Result){
 if(!saved.image)return null;
 if(saved.panels!==q.calculation.panels)throw new AccessError('Revisa la cantidad de paneles.',409);
 return {filename:'Fotomontaje-'+q.folio+'.jpg',content:Buffer.from(saved.image,'base64'),contentType:'image/jpeg',cid:montageCid,contentDisposition:'inline' as const};
}
