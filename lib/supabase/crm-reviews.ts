import type {requireMember} from './server';

export async function reviewCount(db:Awaited<ReturnType<typeof requireMember>>['db'],enabled:boolean){
  if(!enabled)return null;
  // The select policy only returns the designated reviewer's and observer's rows.
  const {data,error}=await db.from('crm_quote_reviews').select('reviewed_at');
  if(error)return undefined;
  return data?.length?data.filter(row=>!row.reviewed_at).length:null;
}
