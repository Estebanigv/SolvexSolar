import type {SavedQuote} from './quote';
import {isIssued} from './quote-issuance';
import {usesSupabase} from './supabase/config';

export async function savedMontage(quote:SavedQuote,signal?:AbortSignal){
 if(!usesSupabase||!isIssued(quote)||!quote.calculation.panels||!quote.id?.match(/^[a-f0-9-]{36}$/i))return;
 const response=await fetch('/api/quotes/'+quote.id+'/montage',{cache:'no-store',signal});
 if(!response.ok)throw Error('No se pudo verificar el fotomontaje de la propuesta.');
 const data=await response.json() as {image:string|null};
 return data.image?Uint8Array.from(atob(data.image),c=>c.charCodeAt(0)):undefined;
}
