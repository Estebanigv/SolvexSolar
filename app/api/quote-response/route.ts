import {createHash} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {supabaseKey,supabaseUrl} from '@/lib/supabase/config';
import {checkOrigin,privateHeaders} from '@/lib/supabase/server';
import {protectedApi} from '@/lib/supabase/api';
import {mailCommand} from '@/lib/supabase/quote-mail';
import {responseInput} from '@/lib/quote-mail';

export async function POST(request:Request){return protectedApi(async()=>{
 checkOrigin(request);
 const {token,action,comment}=responseInput.parse(await request.json());
 const db=createClient(supabaseUrl,supabaseKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const data=await mailCommand(db,action,null,createHash('sha256').update(token).digest('hex'),comment);
 return Response.json(data,{headers:privateHeaders});
})}
