import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {createClient} from '@supabase/supabase-js';
const require=createRequire(import.meta.url);
for(const [name,path] of [['managementHistory','app/api/quote-history/route.ts'],['reviews','app/api/crm/quote-reviews/route.ts'],['files','app/api/crm/conversations/file/route.ts'],['inbox','app/api/crm/conversations/route.ts'],['voice','app/api/crm/conversations/audio/route.ts'],['crm','app/api/crm/route.ts'],['notes','app/api/crm/notes/route.ts'],['tasks','app/api/crm/tasks/route.ts'],['contact','app/api/crm/contact/route.ts'],['followup','app/api/projects/[id]/followup/route.ts'],['crmFollowup','app/api/crm/projects/[id]/followup/route.ts'],['assignment','app/api/crm/assignment/route.ts']]){
  await build({entryPoints:[path],outfile:`.sites-runtime/${name}-route-test.cjs`,bundle:true,platform:'node',format:'cjs',plugins:[{
    name:'crm-database-test',setup(build){
      build.onResolve({filter:/^@\/lib\/supabase\/config$/},()=>({path:'config',namespace:'config-test'}));
      build.onLoad({filter:/.*/,namespace:'config-test'},()=>({contents:'export const usesSupabase=true'}));
      build.onResolve({filter:/^(?:@\/lib\/supabase\/server|\.\/server)$/},()=>({path:'server',namespace:'crm-test'}));
      build.onLoad({filter:/.*/,namespace:'crm-test'},()=>({loader:'js',contents:`
        export class AccessError extends Error{constructor(message,status){super(message);this.status=status}}
        export const privateHeaders={'Cache-Control':'private, no-store'};
        export function databaseError(error){throw new AccessError('Database error',error.code==='42501'?403:503)}
        export function checkOrigin(request){if(request.headers.get('origin')!=='https://crm.test')throw new AccessError('Origin',403)}
        export async function requireMember(){if(globalThis.__crmRoute.denied)throw new AccessError('Access',401);return {db:globalThis.__crmRoute.db,user:{id:globalThis.__crmRoute.userId},profile:{role:globalThis.__crmRoute.role??(globalThis.__crmRoute.supervisor?'admin':'sales')}}}
      `}));
    }
  }]});
}
const route=require('../.sites-runtime/crm-route-test.cjs'),notes=require('../.sites-runtime/notes-route-test.cjs');
const tasks=require('../.sites-runtime/tasks-route-test.cjs'),contact=require('../.sites-runtime/contact-route-test.cjs');
const followup=require('../.sites-runtime/followup-route-test.cjs');
const crmFollowup=require('../.sites-runtime/crmFollowup-route-test.cjs');
const assignment=require('../.sites-runtime/assignment-route-test.cjs');
const requests=[];
const userId='00000000-0000-4000-8000-000000000002';
const id='00000000-0000-4000-8000-000000000001';
const db=createClient('https://crm-test.invalid','test',{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:async(input,init)=>{
  const url=new URL(String(input)),method=init.method;requests.push({url,method,body:init.body?JSON.parse(init.body):null});
  if(url.pathname.endsWith('/rpc/crm_can_view_all'))return globalThis.__crmRoute.permissionFailure?Response.json({code:'XX000'},{status:500}):Response.json(globalThis.__crmRoute.supervisor===true);
  if(url.pathname.endsWith('/crm_quote_reviews')){
    if(method==='GET')return Response.json([{reviewed_at:null},{reviewed_at:'2026-12-10'}]);
    assert.equal(url.searchParams.get('reviewer_id'),'eq.'+userId);
    assert.equal(url.searchParams.get('reviewed_at'),'is.null');
    assert.equal(url.searchParams.get('project_id'),'eq.'+id);
    assert.equal(url.searchParams.get('quote_id'),'eq.'+id);
    assert.deepEqual(JSON.parse(init.body),{decision_note:'Revisión de prueba'});
    return Response.json(globalThis.__crmRoute.stale?null:{reviewed_at:'2026-12-11',decision_note:'Revisión de prueba'});
  }
  if(url.pathname.endsWith('/rpc/crm_set_project_archive')){
    const params=JSON.parse(init.body);
    assert.deepEqual(params,{p_client:id,p_project:id,p_quote:id,p_owner:userId,p_restore_at:params.p_restore_at});
    if(globalThis.__crmRoute.stale)return Response.json({code:'40001'},{status:400});
    return Response.json('2026-12-19T17:45:00+00:00');
  }
  if(url.pathname.endsWith('/rpc/crm_trash_lead')){
    assert.deepEqual(JSON.parse(init.body),{client:id,expected_owner:userId,expected_updated_at:'2026-10-26T12:00:00Z'});
    const code=globalThis.__crmRoute.trashError;
    return code?Response.json({code},{status:400}):Response.json('2026-10-26T13:00:00Z');
  }
  if(url.pathname.endsWith('/rpc/crm_team'))return Response.json([{id:userId,full_name:'Team member'}]);
  if(url.pathname.endsWith('/rpc/crm_reassign_client')){
    if(globalThis.__crmRoute.assignmentError)return Response.json({code:globalThis.__crmRoute.assignmentError},{status:400});
    assert.deepEqual(Object.keys(JSON.parse(init.body)).sort(),['client_id','expected_owner_id','expected_updated_at','new_owner_id']);
    return Response.json({client_id:id,owner_id:userId});
  }
  if(url.pathname.endsWith('/crm_chat_files')){
    assert.equal(url.searchParams.get('message_id'),'eq.12345678901234567890');
    return Response.json(globalThis.__crmRoute.foreign?null:{object_key:'example.pdf',thumb_key:'thumb.webp',filename:'Documento.pdf'});
  }
  if(url.pathname.includes('/object/crm-archivos/')){
    return new Response(url.pathname.endsWith('thumb.webp')?'preview':'original');
  }
  if(url.pathname.endsWith('/crm_voice_clips')){
    assert.equal(url.searchParams.get('message_id'),'eq.12345678901234567890');
    return Response.json(globalThis.__crmRoute.foreign?null:{content:'\\x4f676753001122334455',media_type:'audio/mpeg'});
  }
  if(url.pathname.endsWith('/crm_client_activity')){
    assert.equal(url.searchParams.get('owner_id'),globalThis.__crmRoute.supervisor?null:'eq.'+userId);
    return Response.json([{client_id:'older-client',last_activity_at:'2026-10-27T12:00:00Z'}]);
  }
  if(url.pathname.endsWith('/crm_inbox'))return Response.json([{client_id:id}]);
  if(url.pathname.endsWith('/crm_messages')){
    if(url.searchParams.has('intake_id')){
      assert.equal(url.searchParams.get('intake_id'),'eq.12345678901234567890');
      if(globalThis.__crmRoute.supervisor){
        assert.equal(url.searchParams.get('crm_intake.or'),`(and(reviewer_id.eq.${userId},chat_review_by.eq.${userId}),chat_observer_id.eq.${userId})`);
      }else{
        assert.equal(url.searchParams.get('crm_intake.reviewer_id'),'eq.'+userId);
        assert.equal(url.searchParams.get('crm_intake.chat_review_by'),'eq.'+userId);
      }
      assert.equal(url.searchParams.get('crm_intake.resolution'),'is.null');
      assert.equal(url.searchParams.get('crm_intake.client_id'),'is.null');
      assert.equal(url.searchParams.get('channel'),'eq.launchpro');
      return Response.json(globalThis.__crmRoute.foreign?[]:[{body:'Solo lectura'}]);
    }
    assert.equal(url.searchParams.get('crm_intake.client_id'),'eq.'+id);
    assert.equal(url.searchParams.get('limit'),'200');
    assert.match(url.searchParams.get('select'),/crm_intake!inner/);
    return Response.json([{body:'Demo'}]);
  }
  if(method==='PATCH'){
    assert.equal(url.searchParams.get(url.pathname.endsWith('/crm_tasks')?'id':url.pathname.endsWith('/quote_followups')?'project_id':'client_id'),'eq.'+id);
    assert.equal(url.searchParams.get('updated_at'),'eq.2026-10-26T12:00:00Z');
    return Response.json([]); // Stale revision must surface as a conflict.
  }
  if(method==='POST')return Response.json({code:'23505',message:'Duplicate'},{status:409});
  if(url.pathname.endsWith('/crm_tasks')){
    assert.equal(url.searchParams.get('client.owner_id'),globalThis.__crmRoute.supervisor?null:'eq.'+userId);
    if(url.searchParams.has('id'))return Response.json(globalThis.__crmRoute.foreign?null:{id});
    assert.equal(url.searchParams.get('client.deleted_at'),'is.null');
    assert.equal(url.searchParams.get('client_id'),'eq.'+id);
    assert.equal(url.searchParams.get('status'),'eq.completed');
    assert.equal(url.searchParams.get('offset'),'100');
    assert.equal(url.searchParams.get('limit'),'100');
    return new Response('[]',{headers:{'content-type':'application/json','content-range':'*/100'}});
  }
  if(url.pathname.endsWith('/clients')){
    assert.equal(url.searchParams.get('owner_id'),globalThis.__crmRoute.supervisor?null:'eq.'+userId);
    if(url.searchParams.has('id'))return Response.json(globalThis.__crmRoute.foreign?null:{id});
    if(url.searchParams.get('deleted_at')==='not.is.null')return Response.json([{id:'gone',owner_id:userId,deleted_at:'2026-11-05'}]);
    assert.equal(url.searchParams.get('deleted_at'),'is.null');
    const offset=Number(url.searchParams.get('offset'));
    return Response.json(offset===0?Array.from({length:500},(_,i)=>({id:`client-${i}`,owner_id:'owner',details:{name:`Client ${i}`},updated_at:'2026-10-26T12:00:00Z'})):[{id:'older-client',owner_id:'owner',details:{name:'Older client'},updated_at:'2026-01-01T12:00:00Z'}]);
  }
  if(url.pathname.endsWith('/client_notes')){
    assert.equal(url.searchParams.get('offset'),'50');
    assert.equal(url.searchParams.get('limit'),'50');
    return new Response('[]',{headers:{'content-type':'application/json','content-range':'*/50'}});
  }
  if(url.pathname.endsWith('/quotes')&&url.searchParams.get('select')?.includes('purge_started_at')){
    return new Response('[]',{headers:{'content-type':'application/json','content-range':'*/0'}});
  }
  if(url.pathname.endsWith('/quotes')){
    assert.equal(url.searchParams.get('client.owner_id'),globalThis.__crmRoute.supervisor?null:'eq.'+userId);
    if(url.searchParams.has('project_id'))return Response.json(globalThis.__crmRoute.foreign?null:{id});
  }
  return Response.json([]);
}}});
globalThis.__crmRoute={db,userId};
{
  const inbox=require('../.sites-runtime/inbox-route-test.cjs'),voice=require('../.sites-runtime/voice-route-test.cjs');
  const chat=()=>inbox.GET(new Request('https://crm.test/api/crm/conversations?client='+id));
  const files=require('../.sites-runtime/files-route-test.cjs');
  const attachment=(query='')=>files.GET(new Request('https://crm.test/api/crm/conversations/file?message=12345678901234567890'+query));
  const clip=(range)=>voice.GET(new Request('https://crm.test/api/crm/conversations/audio?message=12345678901234567890',{headers:range?{range}:{}}));
  globalThis.__crmRoute.denied=true;
  assert.equal((await attachment()).status,401);
  assert.equal((await clip()).status,401);
  assert.equal((await chat()).status,401);
  globalThis.__crmRoute.denied=false;
  globalThis.__crmRoute.foreign=true;
  assert.equal((await chat()).status,404);
  assert.equal((await attachment()).status,404);
  assert.ok(!requests.some(r=>r.url.pathname.includes('crm-archivos/')));
  assert.equal((await clip()).status,404);
  globalThis.__crmRoute.foreign=false;
  assert.deepEqual(await (await chat()).json(),[{body:'Demo'}]);
  assert.deepEqual(await (await inbox.GET(new Request('https://crm.test/api/crm/conversations'))).json(),[{client_id:id}]);
  const review=(extra='')=>inbox.GET(new Request('https://crm.test/api/crm/conversations?review=12345678901234567890'+extra));
  assert.equal((await review()).status,404);
  globalThis.__crmRoute.role='admin';
  assert.equal((await review('&client='+id)).status,400);
  globalThis.__crmRoute.foreign=true;
  assert.equal((await review()).status,404);
  globalThis.__crmRoute.foreign=false;
  const pending=await review();
  assert.match(pending.headers.get('cache-control'),/no-store/);
  assert.deepEqual(await pending.json(),[{body:'Solo lectura'}]);
  globalThis.__crmRoute.supervisor=true;
  assert.equal((await review()).status,200);
  globalThis.__crmRoute.foreign=true;
  assert.equal((await review()).status,404);
  globalThis.__crmRoute.foreign=false;
  delete globalThis.__crmRoute.supervisor;
  delete globalThis.__crmRoute.role;
  const original=await attachment();
  assert.equal(original.status,200);
  assert.match(original.headers.get('cache-control'),/no-store/);
  assert.match(original.headers.get('content-disposition'),/^inline/);
  assert.equal(original.headers.get('content-type'),'application/pdf');
  assert.equal(await original.text(),'original');
  const preview=await attachment('&thumb=1');
  assert.equal(preview.headers.get('content-type'),'image/webp');
  assert.equal(await preview.text(),'preview');
  assert.match((await attachment('&download=1')).headers.get('content-disposition'),/^attachment/);
  const whole=await clip();
  assert.equal(whole.status,200);
  assert.match(whole.headers.get('cache-control'),/no-store/);
  assert.equal(whole.headers.get('content-type'),'audio/ogg');
  const part=await clip('bytes=0-3');
  assert.equal(part.status,206);assert.equal(await part.text(),'OggS');
  assert.equal(part.headers.get('content-range'),'bytes 0-3/10');
  assert.equal((await clip('bytes=-2')).headers.get('content-range'),'bytes 8-9/10');
  assert.equal((await clip('bytes=11-')).status,416);
  requests.length=0;
}
const request=(method,body,origin='https://crm.test')=>new Request('https://crm.test/api/crm',{method,headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
try{
  const history=require('../.sites-runtime/managementHistory-route-test.cjs');
  for(const activeOnly of [true,false]){
    const start=requests.length;
    const response=await history.GET(new Request('https://crm.test/api/quote-history?view=list&activeOnly='+activeOnly));
    assert.equal(response.status,200);
    const params=requests.slice(start).find(r=>r.url.pathname.endsWith('/quotes')).url.searchParams;
    assert.equal(params.get('select').includes('client:clients!inner(deleted_at)'),activeOnly);
    assert.equal(params.get('client.deleted_at'),activeOnly?'is.null':null);
    assert.equal(params.get('is_test'),activeOnly?'eq.false':null);
    assert.equal(params.get('deleted_at'),'is.null');
  }
  requests.length=0;
  const response=await route.GET();assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);
  const initial=await response.json();assert.equal(initial.entries.length,501,'Read older client pages');assert.equal(initial.currentUserId,userId,'Identity for My leads comes from the server');
  assert.equal(initial.entries.find(e=>e.id==='older-client').updatedAt,'2026-10-27T12:00:00Z');
  assert.deepEqual(initial.abandoned,[]);
  assert.equal(initial.canTrashLeads,false,'Sales cannot delete leads');
  const progressive=()=>route.GET(new Request('https://crm.test/api/crm',{headers:{Accept:'application/x-ndjson'}}));
  const stream=await progressive();
  assert.match(stream.headers.get('cache-control'),/no-store/);
  assert.match(stream.headers.get('content-type'),/application\/x-ndjson/);
  const frames=(await stream.text()).trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(frames.slice(0,-1),[1,2,3,4].map(step=>({step})));
  assert.deepEqual(frames.at(-1).result,initial,'Streaming and JSON must return the same visible portfolio');
  const edit={client_id:id,status:'qualified',next_contact:null,expected:'2026-10-26T12:00:00Z'};
  assert.equal((await route.PUT(request('PUT',edit))).status,409);
  const closing={expected_close:'2026-11-20',lost_reason:'  Proyecto postergado  '};
  assert.equal((await route.PUT(request('PUT',{...edit,status:'no_answer',...closing}))).status,409);
  assert.equal(requests.at(-1).body.lost_reason,'Proyecto postergado');
  const context={params:Promise.resolve({id})};
  assert.equal((await crmFollowup.PUT(request('PUT',{...edit,status:'sizing'}),context)).status,409);
  assert.equal(requests.at(-1).body.status,'sizing');
  assert.equal((await followup.PUT(request('PUT',{...edit,status:'negotiation',...closing}),context)).status,409);
  assert.equal(requests.at(-1).body.expected_close,'2026-11-20');
  assert.equal('expected' in requests.at(-1).body,false);
  assert.equal((await followup.PUT(request('PUT',{...edit,status:'visit'}),context)).status,409);
  assert.equal('expected_close' in requests.at(-1).body,false,'Existing history UI preserves omitted closing fields');
  assert.equal((await followup.PUT(request('PUT',{...edit,status:'visit',expected_close:'2026-02-30'}),context)).status,400);
  assert.equal((await route.PUT(request('PUT',{...edit,expected:null}))).status,409);
  assert.equal((await route.PUT(request('PUT',{...edit,next_contact:'2026-02-30'}))).status,400);
  assert.equal((await notes.POST(request('POST',{client_id:id,body:' '}))).status,400);
  assert.equal((await notes.GET(new Request(`https://crm.test/api/crm/notes?client_id=${id}&offset=50`))).status,200);
  const task={id,client_id:id,title:'Visita técnica',kind:'visit',due_on:'2026-10-30',priority:'high',details:''};
  const taskEdit={...task,status:'completed',expected:'2026-10-26T12:00:00Z'};
  const profile={client_id:id,source:'website',tags:['Solar'],priority:'normal',expected:'2026-10-26T12:00:00Z'};
  const page=await tasks.GET(new Request(`https://crm.test/api/crm/tasks?client_id=${id}&status=completed&offset=100`));
  assert.equal(page.status,200);assert.match(page.headers.get('cache-control'),/no-store/);assert.equal((await page.json()).total,100);
  assert.equal((await tasks.GET(new Request('https://crm.test/api/crm/tasks?status=bad'))).status,400);
  assert.equal((await tasks.POST(request('POST',task))).status,409,'Duplicate task ID prevents retry duplicates');
  assert.equal((await tasks.PATCH(request('PATCH',taskEdit))).status,409);
  assert.equal((await tasks.POST(request('POST',{...task,due_on:'2026-02-30'}))).status,400);
  assert.equal((await tasks.PATCH(request('PATCH',{...taskEdit,expected:null}))).status,400);
  assert.equal((await contact.PUT(request('PUT',profile))).status,409);
  assert.equal((await contact.PUT(request('PUT',{...profile,expected:null}))).status,409);
  assert.equal((await contact.PUT(request('PUT',{...profile,tags:['x'.repeat(31)]}))).status,400);
  assert.equal((await crmFollowup.PUT(request('PUT',{...edit,status:'visit'}),context)).status,409);
  // Sales users without supervision cannot read or write another owner's CRM.
  globalThis.__crmRoute.foreign=true;
  for(const [handler,method,body] of [[route.PUT,'PUT',edit],[notes.POST,'POST',{client_id:id,body:'note'}],[tasks.POST,'POST',task],[tasks.PATCH,'PATCH',taskEdit],[contact.PUT,'PUT',profile]]){
    const start=requests.length;
    assert.equal((await handler(request(method,body))).status,404);
    assert.ok(requests.slice(start).every(r=>r.method==='GET'||r.url.pathname.endsWith('/rpc/crm_can_view_all')),'Ownership rejection happens before mutation');
  }
  let start=requests.length;
  assert.equal((await notes.GET(new Request(`https://crm.test/api/crm/notes?client_id=${id}`))).status,404);
  assert.ok(!requests.slice(start).some(r=>r.url.pathname.endsWith('/client_notes')),'Foreign notes are never read');
  start=requests.length;
  assert.equal((await crmFollowup.PUT(request('PUT',{...edit,status:'visit'}),context)).status,404);
  assert.ok(requests.slice(start).every(r=>r.method==='GET'||r.url.pathname.endsWith('/rpc/crm_can_view_all')));
  globalThis.__crmRoute.foreign=false;
  globalThis.__crmRoute.supervisor=true;
  const reviews=require('../.sites-runtime/reviews-route-test.cjs');
  const reviewBody={quote:id,project:id,note:' Revisión de prueba '};
  assert.equal((await reviews.GET()).status,200);
  assert.equal((await reviews.PATCH(request('PATCH',reviewBody))).status,200);
  assert.equal((await reviews.PATCH(request('PATCH',{...reviewBody,note:'  '}))).status,400);
  assert.equal((await reviews.PATCH(request('PATCH',{...reviewBody,reviewer_id:userId}))).status,400);
  assert.equal((await reviews.PATCH(request('PATCH',reviewBody,'https://evil.test'))).status,403);
  globalThis.__crmRoute.stale=true;
  assert.equal((await reviews.PATCH(request('PATCH',reviewBody))).status,409);
  delete globalThis.__crmRoute.stale;
  const supervised=await route.GET();assert.equal(supervised.status,200);const admin=await supervised.json();assert.equal(admin.canViewAll,true);assert.equal(admin.canTrashLeads,true);assert.equal(admin.abandoned.length,1);
  globalThis.__crmRoute.role='sales';
  assert.equal(admin.pendingQuotes,1);
  assert.equal((await reviews.GET()).status,403);
  const salesSupervisor=await (await route.GET()).json();assert.equal(salesSupervisor.canViewAll,true);assert.equal(salesSupervisor.canTrashLeads,false,'Supervision does not grant admin deletion');
  delete globalThis.__crmRoute.role;
  assert.equal((await notes.GET(new Request(`https://crm.test/api/crm/notes?client_id=${id}&offset=50`))).status,200);
  assert.equal((await tasks.GET(new Request(`https://crm.test/api/crm/tasks?client_id=${id}&status=completed&offset=100`))).status,200);
  assert.equal((await route.PUT(request('PUT',edit))).status,409);
  assert.equal((await crmFollowup.PUT(request('PUT',{...edit,status:'visit'}),context)).status,409);
  globalThis.__crmRoute.supervisor=false;
  globalThis.__crmRoute.role='admin';
  const limitedAdmin=await (await route.GET()).json();
  assert.equal(limitedAdmin.abandoned.length,1);
  assert.equal(limitedAdmin.abandoned[0].owner_id,userId);
  assert.equal((await reviews.GET()).status,403);
  assert.equal((await reviews.PATCH(request('PATCH',reviewBody))).status,403);
  delete globalThis.__crmRoute.role;
  globalThis.__crmRoute.permissionFailure=true;
  let deniedStart=requests.length;
  assert.equal((await route.GET()).status,503);
  assert.equal(requests.length,deniedStart+1,'Permission failure must not query portfolio');
  globalThis.__crmRoute.permissionFailure=false;
  assert.equal((await assignment.GET()).status,200);
  const transfer={client_id:id,new_owner_id:userId,expected_owner_id:id,expected_updated_at:'2026-10-26T12:00:00Z'};
  assert.equal((await assignment.POST(request('POST',{...transfer,canViewAll:true}))).status,200,'Permission claims supplied by client are stripped');
  for(const [code,status] of [['42501',403],['40001',409],['22023',400]]){
    globalThis.__crmRoute.assignmentError=code;
    assert.equal((await assignment.POST(request('POST',transfer))).status,status);
  }
  delete globalThis.__crmRoute.assignmentError;
  deniedStart=requests.length;
  assert.equal((await assignment.POST(request('POST',{...transfer,new_owner_id:'invalid'}))).status,400);
  assert.equal(requests.length,deniedStart);
  const lead={client:id,expected_owner:userId,expected_updated_at:'2026-10-26T12:00:00Z'};
  const trash=(body=lead)=>route.PATCH(request('PATCH',body));
  const project={client:id,project:id,quote:id,expected_owner:userId,restore_at:null};
  assert.equal((await trash(project)).status,403);
  globalThis.__crmRoute.role='admin';
  assert.equal((await trash({...project,quote:'bad'})).status,400);
  assert.equal((await trash({...project,canViewAll:true})).status,400);
  const {archivedAt}=await (await trash(project)).json();
  assert.equal(archivedAt,'2026-12-19T17:45:00+00:00');
  assert.equal((await (await trash({...project,restore_at:archivedAt})).json()).archivedAt,null);
  globalThis.__crmRoute.stale=true;
  assert.equal((await trash(project)).status,409);
  delete globalThis.__crmRoute.stale;
  delete globalThis.__crmRoute.role;
  assert.equal((await trash()).status,403);
  assert.equal(requests.some(r=>r.url.pathname.endsWith('/rpc/crm_trash_lead')),false);
  globalThis.__crmRoute.role='admin';
  assert.equal((await trash({...lead,canViewAll:true})).status,400);
  assert.equal((await trash()).status,200);
  globalThis.__crmRoute.supervisor=true;
  assert.equal((await trash()).status,200);
  for(const [code,status] of [['40001',409],['55000',409],['42501',403]]){
    globalThis.__crmRoute.trashError=code;
    assert.equal((await trash()).status,status);
  }
  delete globalThis.__crmRoute.trashError;
  delete globalThis.__crmRoute.role;
  globalThis.__crmRoute.supervisor=false;
  const count=requests.length;
  assert.equal((await route.PATCH(request('PATCH',lead,'https://evil.test'))).status,403);
  assert.equal((await assignment.POST(request('POST',transfer,'https://evil.test'))).status,403);
  assert.equal((await route.PUT(request('PUT',edit,'https://evil.test'))).status,403);
  assert.equal((await notes.POST(request('POST',{client_id:id,body:'note'},'https://evil.test'))).status,403);
  assert.equal((await followup.PUT(request('PUT',{...edit,status:'visit'},'https://evil.test'),context)).status,403);
  for(const [handler,method,body] of [[tasks.POST,'POST',task],[tasks.PATCH,'PATCH',taskEdit],[contact.PUT,'PUT',profile]])assert.equal((await handler(request(method,body,'https://evil.test'))).status,403);
  assert.equal((await crmFollowup.PUT(request('PUT',{...edit,status:'visit'},'https://evil.test'),context)).status,403);
  globalThis.__crmRoute.denied=true;
  assert.equal((await trash()).status,401);
  assert.equal((await assignment.GET()).status,401);
  assert.equal((await assignment.POST(request('POST',transfer))).status,401);
  assert.equal((await crmFollowup.PUT(request('PUT',{...edit,status:'visit'}),context)).status,401);
  assert.equal((await route.GET()).status,401);
  assert.equal((await progressive()).status,401,'No partial events before authorization');
  assert.equal((await followup.PUT(request('PUT',{...edit,status:'visit'}),context)).status,401);
  assert.equal((await route.PUT(request('PUT',edit))).status,401);
  assert.equal((await notes.GET(new Request(`https://crm.test/api/crm/notes?client_id=${id}`))).status,401);
  assert.equal((await notes.POST(request('POST',{client_id:id,body:'note'}))).status,401);
  assert.equal((await tasks.GET(new Request('https://crm.test/api/crm/tasks'))).status,401);
  for(const [handler,method,body] of [[tasks.POST,'POST',task],[tasks.PATCH,'PATCH',taskEdit],[contact.PUT,'PUT',profile]])assert.equal((await handler(request(method,body))).status,401);
  assert.equal(requests.length,count,'Rejected requests never reach data storage');
  console.log('CRM API: pagination, private cache, stale writes, validation, origin and session guards passed.');
}finally{delete globalThis.__crmRoute}
