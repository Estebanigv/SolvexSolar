import {protectedApi} from '@/lib/supabase/api';
import {requireMember,checkOrigin,privateHeaders,AccessError,databaseError} from '@/lib/supabase/server';
import {decisionSchema} from '@/lib/crm-intake';

export async function POST(request:Request){return protectedApi(async()=>{
 checkOrigin(request);
 const {db}=await requireMember(true);
 const values=decisionSchema.parse(await request.json());
 const {error}=await db.rpc('resolve_crm_intake',values);
 if(error?.code==='40001')throw new AccessError('El caso ya se resolvió o no está en tu bandeja. Actualiza el CRM.',409);
 if(error?.code==='23505')throw new AccessError('El teléfono o correo ya figura en Clientes. Revisa también la papelera antes de vincular.',409);
 if(error?.code==='22023')throw new AccessError('El cliente o responsable ya no está disponible.',422);
 if(error)databaseError(error);
 return Response.json({ok:true},{headers:privateHeaders});
})}
