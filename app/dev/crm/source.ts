import type {Intake} from '@/lib/crm-intake';
import type {CrmSource} from '../../crm';
import type {WorkPlan} from '@/lib/crm-pipeline';
import {newQuote} from '@/lib/quote';
import {splitProjectArchives,type CrmEntry,type CrmNote} from '@/lib/crm';
import type {CrmTask,ContactProfile} from '@/lib/crm-work';
import {chileDate} from '@/lib/quote-history';

export function createPreviewSource():CrmSource{
    const day=(offset:number)=>{const date=new Date(chileDate()+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+offset);return date.toISOString().slice(0,10)};
    const names=['Ana Torres','Daniel Pérez','María Soto','Felipe Rojas','Paula Silva','Diego Muñoz','Camila Vera','Tomás Reyes'];
    let rows:CrmEntry[]=(['new','no_answer','qualified','draft','sent','visit','negotiation','accepted','rejected'] as const).map((stage,i)=>({id:`example-${i}`,kind:i<3?'lead':'project',stage:stage as CrmEntry['stage'],
      client:{id:`00000000-0000-4000-8000-${String(i+1).padStart(12,"0")}`,details:{...newQuote().customer,name:names[i%names.length],email:`ejemplo${i}@example.com`,commune:['Colina','Santiago','La Reina','Peñalolén'][i%4]},owner_id:i%2?'sales-b':'sales-a',owner:{full_name:i%2?'Asesora de ejemplo':'Ejecutivo de ejemplo'},updated_at:new Date().toISOString()},
      nextContact:i===1?day(-2):i===3?day(0):i===5?day(2):null,expectedClose:i===6?day(0):null,expected:null,amount:i<3?null:2400000+i*430000,quoteId:i<3?null:`quote-${i}`,folio:i<3?null:`SVX-DEMO-00${i}`,revisions:i===4?2:1,updatedAt:i===1?day(-4)+'T12:00:00Z':i===2?day(-9)+'T12:00:00Z':new Date().toISOString()}));
    rows=rows.map((row,i)=>({...row,contactProfile:{client_id:row.client.id,source:i%2?'referral':'website',priority:i===2?'high':'normal',tags:i<3?['Residencial']:['On Grid'],updated_at:new Date().toISOString()}}));
    rows=rows.map((r,i)=>({...r,client:{...r.client,crm_number:i+1,created_at:day(-10)+'T12:00:00Z'},firstQuotedAt:r.kind==='project'?day(-6)+'T15:30:00Z':undefined,lastSentOn:r.stage==='sent'?day(-4):null,lastEmail:r.stage==='sent'?{quoteId:r.quoteId!,folio:r.folio!,sentOn:day(-4),recordedAt:day(-4)+'T15:00:00Z',replyOn:null}:null}));
    const demo=(row:CrmEntry,i:number):Intake=>({
      id:'demo-'+i,client_id:row.client.id,opportunity_id:'demo-opp-'+i,reason:null,resolution:'linked',received_at:row.client.created_at!,
      initial_stage:'bill',customer:row.client.details,
      solar:{owner:'Ejemplo',source:'Publicidad',form:'Formulario residencial',stage:i%2?'Lead en Curso':'Se solicita Boleta Luz',state:'open',channel:i%2?'instagram':'facebook',
        value:i*1500000,spend:'Entre $120.000 y $180.000 al mes',site:'En mi casa',intent:i%2?'Estoy listo para invertir':'Quiero alternativas de pago',
        note:'Solicita evaluación de su consumo.',loss:'',campaign:'Residencial',ad:'',content:'',tags:['Residencial'],invalidWhatsapp:false}
    });
    rows=rows.map((r,i)=>i<5?{...r,intake:[demo(r,i)]}:r);
    let pendingIntake:Intake[]=[{...demo(rows[0],8),chat_review_by:'sales-a',customer:{...rows[0].client.details,name:'Prospecto de ejemplo',email:'demo@example.com',phone:'+56900000000'},client_id:null,resolution:null,reason:'unassigned'}];
    const won=rows.find(r=>r.stage==='accepted')!;
    let plans:WorkPlan[]=[{opportunity_id:won.id,client_id:won.client.id,kind:'project',approval:'quote',approved_on:day(-2),origin:'Santiago Centro',destination:'Peñalolén',drive_minutes:45,planned_on:day(3),installed_on:null,updated_at:new Date().toISOString()}];
    let nextNumber=rows.length+1;
    pendingIntake.push({...pendingIntake[0],chat_review_by:null,id:'SVX-WEB-20261217-000001',received_at:new Date().toISOString(),initial_stage:'new',opportunity_id:null,
      customer:{...pendingIntake[0].customer,name:'Solicitud web de ejemplo',email:'web@example.test',phone:'56912340000',bill:85000},
      solar:{...pendingIntake[0].solar,owner:'',source:'solvexsolar.cl',channel:'website',form:'Solicitud web',stage:'Solicitud web',intent:'',value:0,service:'Hogar',spend:'$85.000 CLP',connection:'Sí',attachments:1,note:'Quiero evaluar paneles en mi casa.'}});
    const notes=new Map<string,CrmNote[]>([[rows[0].client.id,[{id:'demo-note-1',body:'Contacto de ejemplo: solicita evaluar paneles para su vivienda. Pedir la última cuenta de luz antes de preparar la propuesta.',created_at:day(-1)+'T15:00:00Z',author_id:'demo',author:{full_name:'Equipo de ejemplo'}}]]]);
    let tasks:CrmTask[]=rows.slice(0,4).map((row,i)=>({id:`10000000-0000-4000-8000-${String(i+1).padStart(12,"0")}`,client_id:row.client.id,title:['Llamar para conocer el consumo','Coordinar visita técnica','Preparar propuesta con batería','Revisar condiciones de instalación'][i],kind:i===1?'visit':i===2?'proposal':'call',due_on:i===0?day(-1):day(0),priority:i===0?'high':'normal',details:'Tarea de ejemplo para revisar la agenda.',status:'pending',created_at:new Date().toISOString(),updated_at:new Date().toISOString(),updated_by:'demo',completed_at:null,client:row.client}));
    const trashed=new Map<string,string>();
    const archived=new Map<string,string>();
    const available=(row:{client_id:string;project_id:string})=>!trashed.has(row.client_id)&&!archived.has(row.project_id);
    const reviews:import('../../crm-quote-reviews').ReviewItem[]=rows.slice(3,5).map((entry,i)=>({
      project_id:entry.id,quote_id:entry.quoteId!,client_id:entry.client.id,can_review:true,
      reason:i?'Confirmar el destinatario de esta propuesta.':'El historial no acredita el envío de esta versión.',
      decision_note:null,reviewed_at:null,versions:[{id:entry.quoteId!,folio:entry.folio!,created_at:entry.updatedAt,issued_at:null}],
      chats:i?[]:[{id:entry.client.id,name:entry.client.details.name,linked:true,verified:true,folio:null}]
    }));
    return {
      recordSend:async(quoteId,sentOn,channel)=>{rows=rows.map(r=>r.quoteId===quoteId?{...r,lastSentOn:sentOn,stage:r.stage==='draft'?'sent':r.stage,lastEmail:channel==='email'?{quoteId,folio:r.folio!,sentOn,recordedAt:new Date().toISOString(),replyOn:null}:r.lastEmail}:r)},
      reply:async(clientId,email,replyOn)=>{rows=rows.map(r=>r.client.id===clientId&&r.lastEmail?.quoteId===email.quoteId?{...r,lastEmail:{...email,replyOn}}:r)},
      routeTime:async()=>{throw Error('En la demostración puedes abrir la ruta en Maps e ingresar sus minutos.')},
      savePlan:async input=>{const item={...input,updated_at:new Date().toISOString()};plans=[...plans.filter(p=>p.opportunity_id!==input.opportunity_id),item]},
      projectArchive:async(entry,restoreAt)=>{
        if((archived.get(entry.id)??null)!==restoreAt)throw Error('El proyecto cambió.');
        const archivedAt=restoreAt?null:new Date().toISOString();
        if(archivedAt)archived.set(entry.id,archivedAt);else archived.delete(entry.id);
        return {archivedAt};
      },
      move:async({id},action)=>{if(action==='trash')trashed.set(id,new Date().toISOString());else trashed.delete(id);return {id}},
      team:async()=>({members:[{id:'sales-a',full_name:'Ejecutivo de ejemplo'},{id:'sales-b',full_name:'Asesora de ejemplo'}]}),
      reassign:async values=>{const owner={full_name:values.new_owner_id==='sales-a'?'Ejecutivo de ejemplo':'Asesora de ejemplo'};rows=rows.map(r=>r.client.id===values.client_id?{...r,client:{...r.client,owner_id:values.new_owner_id,owner}}:r);tasks=tasks.map(t=>t.client_id===values.client_id&&t.client?{...t,client:{...t.client,owner_id:values.new_owner_id,owner}}:t);return {client_id:values.client_id,owner_id:values.new_owner_id}},
      tasks:async(clientId,status,offset)=>{const filtered=tasks.filter(t=>!trashed.has(t.client_id)&&(!clientId||t.client_id===clientId)&&(status==='all'||t.status===status));return {tasks:filtered.slice(offset,offset+100),total:filtered.length}},
      createTask:async values=>{if(tasks.some(t=>t.id===values.id))throw Error('Esta tarea ya existe.');const task:CrmTask={...values,status:'pending',created_at:new Date().toISOString(),updated_at:new Date().toISOString(),updated_by:'demo',completed_at:null,client:rows.find(r=>r.client.id===values.client_id)?.client};tasks=[task,...tasks];return {task}},
      updateTask:async values=>{const old=tasks.find(t=>t.id===values.id);if(!old||old.updated_at!==values.expected)throw Error('La tarea cambió. Actualiza la agenda.');const task:CrmTask={...old,...values,updated_at:new Date().toISOString(),completed_at:values.status==='completed'?new Date().toISOString():null};if(task.completed_at)rows=rows.map(r=>r.client.id===task.client_id?{...r,updatedAt:task.updated_at}:r);tasks=tasks.map(t=>t.id===task.id?task:t);return {task}},
      saveContact:async values=>{const profile:ContactProfile={...values,updated_at:new Date().toISOString()};rows=rows.map(r=>r.client.id===values.client_id?{...r,contactProfile:profile}:r);return {profile}},
      resolveIntake:async(id,decision,target)=>{
       const item=pendingIntake.find(r=>r.id===id);
       if(!item)throw Error('Caso ya resuelto');
       if(decision==='created'&&target){
        const key=crypto.randomUUID();
        rows=[{...rows[0],id:key,stage:item.initial_stage,client:{...rows[0].client,id:key,details:item.customer,owner_id:target,owner:{full_name:target==='sales-a'?'Ejecutivo de ejemplo':'Asesora de ejemplo'},crm_number:nextNumber++},contactProfile:null,intake:[{...item,client_id:key,resolution:decision}]},...rows];
       }else if(decision==='linked')rows=rows.map(r=>r.client.id===target?{...r,intake:[...r.intake??[],{...item,client_id:target,resolution:decision}]}:r);
       pendingIntake=pendingIntake.filter(r=>r.id!==id);
      },
      reviews:async()=>reviews.filter(available),
      finishReview:async(project,quote,note)=>{
        const item=reviews.find(r=>r.project_id===project&&r.quote_id===quote&&!r.reviewed_at);
        if(!item)throw Error('Revisión no disponible.');
        return Object.assign(item,{decision_note:note,reviewed_at:new Date().toISOString()});
      },
      load:async()=>({abandoned:rows.filter(r=>trashed.has(r.client.id)).map(r=>({...r.client,deleted_at:trashed.get(r.client.id)})),pendingQuotes:reviews.filter(r=>available(r)&&!r.reviewed_at).length,pendingIntake,plans:plans.filter(p=>!archived.has(p.opportunity_id)),
        ...splitProjectArchives(rows.filter(r=>!trashed.has(r.client.id)),rows.filter(r=>archived.has(r.id)).map(r=>({
          project_id:r.id,client_id:r.client.id,archived_at:archived.get(r.id)!
        }))),canViewAll:true,canTrashLeads:true,currentUserId:'sales-a'}),save:async(entry,stage,date,closing)=>{rows=rows.map(r=>r.id===entry.id?{...r,stage,nextContact:date,...(closing?{expectedClose:closing.expected_close,lostReason:closing.lost_reason}:{}),expected:new Date().toISOString(),updatedAt:new Date().toISOString()}:r)},
      create:async details=>{const id=crypto.randomUUID();rows=[{id,kind:'lead',stage:'new',client:{id,details,crm_number:nextNumber++,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),owner_id:'sales-a',owner:{full_name:'Ejecutivo de ejemplo'}},nextContact:null,expected:null,amount:null,quoteId:null,folio:null,revisions:0,updatedAt:new Date().toISOString()},...rows]},
      notes:async(id,offset)=>({notes:(notes.get(id)??[]).slice(offset,offset+50),total:(notes.get(id)??[]).length}),
      addNote:async(id,body)=>{const note:CrmNote={id:crypto.randomUUID(),body,created_at:new Date().toISOString(),author_id:'demo',author:{full_name:'Equipo de ejemplo'}};rows=rows.map(r=>r.client.id===id?{...r,updatedAt:note.created_at}:r);notes.set(id,[note,...notes.get(id)??[]]);return {note}},
      quote:async()=>{throw Error('Esta demostración no contiene documentos reales.')},
    };
}
