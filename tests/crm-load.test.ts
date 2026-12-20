import assert from 'node:assert/strict';
import {loadPortfolio,portfolioStream,progressType} from '../lib/crm-load';

async function verify(){
 const original=globalThis.fetch;
 const entries=[{name:'María José'}];
 const options={headers:{'content-type':progressType}};
 try{
  const steps:number[]=[];
  let release!:()=>void;
  const wait=new Promise<void>(resolve=>{release=resolve});
  globalThis.fetch=async()=>portfolioStream(async update=>{
   update(1);await wait;update(2);update(3);update(4);
   return Response.json({entries});
  },{});
  const result=await loadPortfolio(step=>{steps.push(step);if(step===1)release()});
  assert.deepEqual(steps,[1,2,3,4]);
  assert.deepEqual(result,{entries});

  const bytes=new TextEncoder().encode(JSON.stringify({result:{entries}})+'\n');
  globalThis.fetch=async()=>new Response(new ReadableStream({
   start(controller){
    for(const byte of bytes)controller.enqueue(Uint8Array.of(byte));
    controller.close();
   }
  }),options);
  assert.deepEqual(await loadPortfolio(),{entries});
  globalThis.fetch=async()=>new Response('{"step":1}\n',options);
  await assert.rejects(loadPortfolio(),/interrumpió/);
  globalThis.fetch=async()=>portfolioStream(async()=>Response.json({error:'Error de carga'},{status:503}),{});
  await assert.rejects(loadPortfolio(),/Error de carga/);
  globalThis.fetch=async()=>Response.json({entries});
  assert.deepEqual(await loadPortfolio(),{entries});
  console.log('CRM progress: intermediate events, split UTF-8, interruption, errors and JSON fallback passed.');
 }finally{globalThis.fetch=original}
}
const timer=setTimeout(()=>{throw Error('Timed out waiting for the first CRM progress event')},5000);
void verify().finally(()=>clearTimeout(timer));
