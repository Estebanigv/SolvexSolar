import assert from 'node:assert/strict';
import {followupGroups,groupBySignal,activitySignal,contactIndicator,daysWithoutChanges,matchesSmartView,sortCrmEntries} from '../lib/crm-views';
import {newQuote} from '../lib/quote';
import type {CrmEntry} from '../lib/crm';
const today='2026-10-26';
const base:CrmEntry={id:'a',kind:'lead',stage:'new',client:{id:'a',details:newQuote().customer,owner_id:'sales',updated_at:'2026-10-26T12:00:00Z'},nextContact:null,expected:null,amount:null,quoteId:null,folio:null,revisions:0,updatedAt:'2026-10-26T12:00:00Z'};
const overdue={...base,id:'overdue',nextContact:'2026-10-25'};
const due={...base,id:'today',nextContact:today};
const future={...base,id:'future',nextContact:'2026-10-27'};
for(const view of ['due','overdue','unplanned','closing','stale'] as const){
 assert.equal(matchesSmartView({...overdue,stage:'accepted',expectedClose:today,updatedAt:'2020-01-01T12:00:00Z'},view,today),false,'Closed opportunities must never become pending work');
}
assert.equal(matchesSmartView(overdue,'overdue',today),true);
assert.equal(matchesSmartView(due,'overdue',today),false);
assert.equal(matchesSmartView(due,'due',today),true);
assert.equal(matchesSmartView(future,'due',today),false);
assert.equal(matchesSmartView(base,'unplanned',today),true);
assert.equal(matchesSmartView({...base,expectedClose:'2026-11-01'},'closing',today),false);
assert.equal(matchesSmartView({...base,expectedClose:'2026-10-01'},'closing',today),true);
assert.equal(matchesSmartView({...base,expectedClose:null},'closing',today),false);
// 02:00 UTC belongs to the previous calendar day in Santiago.
assert.equal(daysWithoutChanges({...base,updatedAt:'2026-10-20T02:00:00Z'},today),7);
assert.equal(matchesSmartView({...base,updatedAt:'2026-10-20T02:00:00Z'},'stale',today),true);
assert.equal(matchesSmartView({...base,updatedAt:'2026-10-20T12:00:00Z'},'stale',today),false);
assert.equal(daysWithoutChanges({...base,updatedAt:'2026-10-27T12:00:00Z'},today),0);
assert.deepEqual(contactIndicator(overdue,today),{tone:'overdue',label:'Vencido hace 1 día'});
assert.equal(contactIndicator({...base,nextContact:'2026-10-24'},today).label,'Vencido hace 2 días');
assert.equal(contactIndicator(due,today).tone,'today');
assert.equal(contactIndicator({...overdue,stage:'rejected'},today).tone,'closed');
for(const [day,tone] of [['26','green'],['24','green'],['23','yellow'],['20','yellow'],['19','red']]){
 const row={...future,updatedAt:'2026-10-'+day+'T12:00:00Z'};
 assert.equal(activitySignal(row,today).tone,tone);
}
assert.equal(activitySignal({...base,updatedAt:'2026-10-20T02:00:00Z'},today).tone,'red');
for(const stage of ['accepted','rejected'] as const)assert.equal(activitySignal({...base,stage},today).tone,'closed');
const red={...future,updatedAt:'2026-10-19T12:00:00Z'};
const yellow={...due,updatedAt:'2026-10-23T12:00:00Z'};
const closed={...red,stage:'rejected' as const};
const portfolio=[red,yellow,closed,overdue];
const signals=groupBySignal(portfolio,today);
assert.deepEqual(signals,{all:portfolio,green:[overdue],yellow:[yellow],red:[red],closed:[closed]});
assert.deepEqual(signals.red,portfolio.filter(e=>matchesSmartView(e,'stale',today)));
assert.deepEqual(groupBySignal(portfolio.filter(e=>matchesSmartView(e,'due',today)),today).red,[]);
assert.deepEqual(groupBySignal([{...red,updatedAt:base.updatedAt}],today).red,[]);
assert.deepEqual(groupBySignal([yellow],'2026-10-30').red,[yellow]);
const input=[future,base,due,overdue,{...overdue,id:'closed',stage:'accepted' as const}];
assert.deepEqual(sortCrmEntries(input,'attention',today).map(e=>e.id),['overdue','today','a','future','closed']);
assert.equal(input[0],future,'Sorting must not mutate the shared source');
assert.deepEqual(sortCrmEntries([base,{...base,id:'zero',amount:0},{...base,id:'priced',amount:10}],'value',today).map(e=>e.id),['priced','zero','a']);
assert.deepEqual(sortCrmEntries([base,{...base,id:'later',expectedClose:'2026-11-01'},{...base,id:'sooner',expectedClose:today}],'closing',today).map(e=>e.id),['sooner','later','a']);
console.log('CRM views: work queues, closed exclusions, Santiago date boundaries and stable non-mutating sort passed.');

const email={quoteId:'old-version',folio:'SVX-2026-000002',sentOn:'2026-10-23',recordedAt:'2026-10-23T12:00:00Z',replyOn:null};
const waiting={...base,kind:'project' as const,stage:'sent' as const,lastEmail:email,lastSentOn:email.sentOn};
assert.equal(matchesSmartView(waiting,'attention','2026-10-25'),false);
assert.equal(matchesSmartView(waiting,'attention',today),true);
assert.equal(matchesSmartView({...waiting,lastEmail:{...email,replyOn:today}},'attention',today),false);
assert.equal(matchesSmartView({...waiting,stage:'accepted'},'attention',today),false);
assert.equal(matchesSmartView({...base,kind:'project',firstQuotedAt:'2026-10-24T02:00:00Z'},'attention',today),true);
const unsent={...base,id:'unsent',kind:'project' as const,firstQuotedAt:'2026-10-24T02:00:00Z'};
const oldLead={...red,id:'missing',nextContact:null};
const multiple={...waiting,id:'both',nextContact:today};
const queue=followupGroups([unsent,due,overdue,waiting,oldLead,future,closed,multiple],today);
assert.deepEqual(queue,{response:[],overdue:[overdue],today:[due,multiple],email:[waiting],quote:[unsent],unplanned:[oldLead]});
assert.deepEqual(Object.values(followupGroups([future,closed,base],today)).flat(),[]);
assert.equal(followupGroups([{...multiple,nextContact:future.nextContact}],today).email.length,1);
