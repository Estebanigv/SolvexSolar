import assert from 'node:assert/strict';
import {calculate,newQuote,initialProducts,initialSettings,type SavedQuote} from '../lib/quote';
import {quoteMessage,recipient,responseInput} from '../lib/quote-mail';
import {montageSchema} from '../lib/mail-montage';
import {buildCrmEntries,type CrmClient} from '../lib/crm';
import {pendingFollowup} from '../lib/crm-pipeline';
const input=newQuote();
input.customer.name='Ana <img src=x> & Juan';
input.customer.email='cliente@example.cl';
const date='2026-12-20T14:00:00Z',folio='SVX-2026-000162';
const q:SavedQuote={id:'1',date,folio,issuedAt:date,input,settings:initialSettings,calculation:calculate(input,initialProducts,initialSettings)};
assert.equal(recipient(q),'cliente@example.cl');
assert.equal(recipient({...q,isTest:true}),null);
const trial={...q,isTest:true,input:{...q.input,isTest:true}};
assert.equal(recipient(trial),null);
assert.equal(recipient({...q,isTest:true},true),null);
assert.equal(recipient(trial,true),'cliente@example.cl');
assert(quoteMessage(trial,'2026-12-30').subject.startsWith('[PRUEBA]'));
assert.equal(recipient({...q,issuedAt:undefined}),null);
const token='1'.repeat(64);
const preview=quoteMessage(q,'2026-12-30',undefined,new Date(date));
const live=quoteMessage(q,'2026-12-30',token,new Date(date));
assert.match(live.html,/Buenos días, Ana &lt;img src=x&gt; &amp; Juan/);
assert(!preview.html.includes('/responder'));
const publicQuote={...q,input:{...q.input,payment:'Transferencia bancaria',documentPaymentSchedule:[{label:'Anticipo',percent:40},{label:'Entrega',percent:60}],
 hiddenLineIds:[q.calculation.lines[1].id]},calculation:{...q.calculation,lines:q.calculation.lines.map((l,i)=>({...l,name:i===1?'Oculto en PDF':l.name,source:'INTERNO'}))}};
for(const photo of [true,false]){
 const msg=quoteMessage(publicQuote,'2026-12-30',token,new Date(date),photo);
 assert.equal(msg.html.includes('cid:montaje@solvexsolar.cl'),photo);
 assert.equal(msg.html.includes('<img '),photo);
 for(const part of [msg.text,msg.html]){
  assert(!part.includes('Oculto en PDF')&&!part.includes('INTERNO'));
  assert(part.includes('Servicio de instalación')&&part.includes('40 % · Anticipo'));
  assert(part.indexOf('Transferencia bancaria')>part.indexOf('Servicio de instalación'));
  assert(part.indexOf("$")>part.indexOf('60 % · Entrega'));
  assert(part.indexOf("$")<part.indexOf('Aceptar propuesta'));
 }
}
assert(!montageSchema.safeParse({reviewed:false,image:'data:image/png;base64,AAAA'}).success);
assert(!montageSchema.safeParse({reviewed:true,image:'https://example.org/x.jpg'}).success);
assert(!quoteMessage({...q,input:{...q.input,showItemDetails:false}},'2026-12-30').html.includes('Servicio de instalación'));
assert.equal(live.html.replaceAll('https://cotizador.solvexsolar.cl/responder#'+token+'.aceptar','#').replaceAll('https://cotizador.solvexsolar.cl/responder#'+token+'.rechazar','#'),preview.html);
assert(live.text.includes(token+'.aceptar')&&live.text.includes(token+'.rechazar'));
input.customer.email+='\r\nbcc:other@example.cl';
assert.equal(recipient(q),null);
for(const action of ['lookup','accepted','declined'])assert(responseInput.safeParse({token,action}).success);
for(const body of [{token,action:'sent'},{token:'1',action:'accepted'},{token,action:'accepted',comment:'x'.repeat(501)},{token,action:'lookup',id:'1'}])assert(!responseInput.safeParse(body).success);
const row={id:'1',project_id:'p',client_id:'c',created_at:date,owner_id:'o',sent_on:'2026-12-20',payload:q,
 mail:[{id:'m',sent_at:date,recipient:'a@example.cl',decision:'declined' as const,responded_at:date,reviewed_at:null,comment:'Dudas'}]};
const entries=buildCrmEntries([{id:'c'} as CrmClient],[row,{...row,id:'2',project_id:'another',mail:[]}],[]);
const first=entries.find(e=>e.id==='p')!;
assert.equal(first.stage,'sent');
assert.equal(pendingFollowup(first,'2026-12-20')?.kind,'response');
assert.equal(pendingFollowup(entries.find(e=>e.id==='another')!,'2026-12-20'),null);
first.mail![0].reviewed_at=date;
assert.equal(pendingFollowup(first,'2026-12-20'),null);
console.log('Correo, respuestas y separación por proyecto OK');
