import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {PDFDocument} from 'pdf-lib';
import assert from 'node:assert/strict';
const out='.sites-runtime/montage-test.cjs';
await build({stdin:{contents:`
 export * as api from './app/api/quotes/[id]/montage/route';
 export * as mail from './app/api/quotes/[id]/mail/route';
 export * from './lib/quote';
 export * from './lib/roof-layout';
 export * from './lib/pdf';
`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',external:['sharp'],outfile:out,plugins:[{name:'montage-mocks',setup(b){
 b.onResolve({filter:/^(server-only|nodemailer|.*crm-access)$/},args=>({path:args.path,namespace:'stub'}));
 b.onLoad({filter:/.*/,namespace:'stub'},args=>({contents:args.path==='nodemailer'?'export default {createTransport:()=>({sendMail:async mail=>globalThis.__roof.sent=mail})}':args.path==='server-only'?'':`
  export async function requireCrmClient(){}
  export async function requireCrmMember(){return {db:globalThis.__roof.db,user:{id:'rep'},profile:{role:'sales'}}}
 `}));
}}]});
const {api,mail,newQuote,initialProducts,initialSettings,calculate,panelRects,fitLayout,initialLayout,quotePdf}=createRequire(import.meta.url)('../'+out);
const input=newQuote();input.customer.name='Demo';input.customer.email='test@example.cl';
const date='2026-12-20T14:00:00Z',folio='SVX-2026-000163';
const q={id:'5296a72b-d6b1-4548-9d85-4028b1427572',date,folio,issuedAt:date,input,settings:initialSettings,calculation:calculate(input,initialProducts,initialSettings)};
const ctx={params:Promise.resolve({id:q.id})};
const jpeg=readFileSync('public/proposal/solar-roof.jpg');
const remote=globalThis.fetch,oldEnv=process.env;
process.env={...oldEnv,SOLVEX_SMTP_PASSWORD:'mock',SOLVEX_DELIVERY_SECRET:'mock',SOLVEX_ROOF_ENABLED:'false'};
const revision='b81dc4cb-55f2-41b0-a08b-43c681da0553';
const state={revision:null,image:null,panels:q.calculation.panels,locked:false};
let generations=0;
const t=globalThis.__roof={db:{
 from(){return this},select(){return this},eq(){return this},is(){return this},maybeSingle(){return {data:{payload:q,client_id:'c'}}},
 rpc(name,p){
  if(name==='quote_mail_command')return {data:{folio,total:q.calculation.total,expires:'2027-01-04',previous:null}};
  assert.equal(name,'quote_montage');
  if(p.p_action==='approve')Object.assign(state,{image:p.p_image,revision});
  if(p.p_action==='attempt')generations++;
  if(p.p_action==='remove')Object.assign(state,{image:null,revision:null});
  return {data:state};
 }
}};
const req=(obj,method='POST',path='')=>new Request('https://test.invalid/montage'+path,{method,headers:{host:'test.invalid',origin:'https://test.invalid'},body:obj instanceof FormData?obj:JSON.stringify(obj)});
try{
 for(const count of [1,5,8,11,28]){
  const rects=panelRects(count,initialLayout(count),1200,800);
  assert.equal(rects.length,count);
  assert(panelRects(count,fitLayout(count,1920,270),1920,270).every(r=>r.inside));
  assert.equal(new Set(rects.map(r=>r.cx+'-'+r.cy)).size,count);
  assert(!panelRects(count,{...initialLayout(count),x:0},1200,800).every(r=>r.inside));
 }
 const form=new FormData();
 form.set('photo',new Blob([jpeg],{type:'image/jpeg'}),'roof.jpg');form.set('provider','Mock');
 assert.equal((await api.POST(req(form),ctx)).status,503);
 Object.assign(process.env,{SOLVEX_ROOF_ENABLED:'true',SOLVEX_ROOF_KEY:'mock',SOLVEX_ROOF_PROVIDER:'Mock',SOLVEX_ROOF_URL:'https://mock.invalid/render'});
 assert.equal((await api.POST(req(form),ctx)).status,400);
 form.set('consent','true');form.set('panels','99');
 assert.equal((await api.POST(req(form),ctx)).status,400);
 assert.equal(generations,0);form.delete('panels');
 globalThis.fetch=async(url,options)=>{
  assert.equal(url,'https://mock.invalid/render');
  const payload=JSON.parse(options.body);
  assert.equal(payload.panels,q.calculation.panels);
  assert(!options.body.includes('test@example.cl'));
  assert.equal(payload.store,false);
  return Response.json({image:jpeg.toString('base64'),mime:'image/jpeg',panels:payload.panels});
 };
 const generated=await api.POST(req(form),ctx);
 assert.equal(generated.status,200);assert.equal(generations,1);assert.equal(state.image,null);
 const data=await generated.json();
 const body={revision:null,method:'agent',panels:state.panels,montage:{reviewed:false,image:'data:image/jpeg;base64,'+data.image}};
 assert.equal((await api.PUT(req(body,'PUT'),ctx)).status,400);
 body.montage.reviewed=true;
 assert.equal((await api.PUT(req({...body,panels:99},'PUT'),ctx)).status,409);
 assert.equal((await api.PUT(req(body,'PUT'),ctx)).status,200);
 assert.equal((await (await api.GET(req(),ctx)).json()).revision,revision);
 const preview=await (await mail.GET(req(),ctx)).json();
 assert(preview.html.includes('data:image/jpeg;base64,'));
 const args={recipient:q.input.customer.email,previous:null,folio};
 assert.equal((await mail.POST(req(args),ctx)).status,409);
 assert.equal(t.sent,undefined);
 const pdf=await mail.GET(req(undefined,'GET','?pdf=1&revision='+revision),ctx);
 assert.equal(pdf.status,200);
 const pages=async b=>(await PDFDocument.load(b)).getPageCount();
 const count=await pages(await pdf.arrayBuffer());
 assert.equal(count,(await pages(await quotePdf(q)))+1);
 assert.equal((await mail.POST(req({...args,montageRevision:revision}),ctx)).status,200);
 assert.equal(await pages(t.sent.attachments[0].content),count);
 assert.equal(t.sent.attachments[1].content.toString('base64'),state.image);
 assert(t.sent.html.includes('cid:'+t.sent.attachments[1].cid));
 const old={...q,input:{...q.input,proposalContent:undefined}};
 assert.equal(await pages(await quotePdf(old,undefined,{montage:jpeg})),await pages(await quotePdf(old))+1);
 await api.DELETE(req({revision},'DELETE'),ctx);
 assert.equal(state.image,null);
 console.log('Fotomontaje: consentimiento, agente simulado, conteo, revisión, correo y ambos PDF OK');
}finally{globalThis.fetch=remote;process.env=oldEnv;delete globalThis.__roof}
