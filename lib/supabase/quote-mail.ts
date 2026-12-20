import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {AccessError,databaseError} from './server';
import type {MailInfo} from '../quote-mail';

const errors:Record<string,string>={
 expired:'La vigencia terminó. Solicita una cotización actualizada.',
 superseded:'Esta propuesta ya no está disponible. Revisa el último correo o solicita una nueva versión.',
 busy:'Hay un envío reciente en curso. Espera dos minutos y vuelve a revisar.',
 answered:'El cliente ya respondió. Revisa la oportunidad en el CRM.',
 changed:'El registro cambió. Cierra esta ventana y vuelve a abrirlo.'
};
export async function mailCommand(db:SupabaseClient,action:'preview'|'reserve'|'sent'|'failed'|'review'|'lookup'|'accepted'|'declined',id:string|null,hash='',note=''){
 const secret=process.env.SOLVEX_DELIVERY_SECRET;
 if(!secret)throw new AccessError('El correo de Solvex no está configurado en este entorno.',503);
 const {data,error}=await db.rpc('quote_mail_command',{p_secret:secret,p_action:action,p_quote:id,p_hash:hash,p_note:note});
 if(error)databaseError(error);
 if(!data||data.error)throw new AccessError(errors[data?.error]??'La cotización no está disponible. Revisa el enlace o consulta con Solvex.',409);
 return data as MailInfo;
}
