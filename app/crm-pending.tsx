'use client';

import {CalendarClock,CalendarDays,CalendarPlus,ChevronDown,FileText,Mail,CheckCircle2} from 'lucide-react';
import {crmStages,type CrmEntry} from '@/lib/crm';
import {clientRef} from '@/lib/crm-pipeline';
import {followupLabels,type FollowupKind,type followupGroups} from '@/lib/crm-views';
import {ActivitySignal,ClientAvatar,ContactLinks,DealActions,NextStep,type OpenAction} from './crm-board';
import {CrmOwnerBadge} from './crm-ownership';

const actions={
 response:{icon:Mail,label:'Revisar respuesta',panel:'timing'},
 overdue:{icon:CalendarClock,label:'Reprogramar',panel:'follow'},
 today:{icon:CalendarDays,label:'Seguimiento',panel:'follow'},
 email:{icon:Mail,label:'Revisar correo',panel:'timing'},
 quote:{icon:FileText,label:'Revisar envío',panel:'timing'},
 unplanned:{icon:CalendarPlus,label:'Agendar',panel:'follow'},
} as const;

export function PendingFollowups({groups,today,openAction,busy,onDelete,onReturn}:{
 groups:ReturnType<typeof followupGroups>;today:string;openAction:OpenAction;busy:boolean;
 onDelete?:(entry:CrmEntry)=>void;onReturn:()=>void;
}){
 const kinds=(Object.keys(groups) as FollowupKind[]).filter(k=>groups[k].length);
 if(!kinds.length)return <div className="crm-empty">
  <CheckCircle2 size={30}/><h3>Sin seguimientos pendientes en esta selección</h3>
  <p>Las tareas agendadas se revisan en «Agenda y tareas».</p>
  <button className="pending-action" onClick={onReturn}>Volver al tablero</button>
 </div>;
 return <section className="pending-work" aria-label="Seguimientos pendientes">
  <header><h2>Seguimientos pendientes</h2><p>Cada oportunidad aparece una vez. Primero verás los contactos vencidos y los de hoy.</p></header>
  {kinds.map(kind=>{
   const {icon:Icon,label,panel}=actions[kind];
   return <details key={kind} open data-kind={kind}>
    <summary><Icon size={19}/>{followupLabels[kind]} <strong>{groups[kind].length}</strong><ChevronDown size={17}/></summary>
    {groups[kind].map(entry=>{
     const {client,folio,stage}=entry;
     const name=client.details.name;
     return <article key={entry.id} className="pending-row">
      <button className="pending-person" onClick={()=>openAction(entry,'overview')} disabled={busy}>
       <ClientAvatar name={name}/><span><strong>{name}</strong>
        <small>{[folio||clientRef(client.crm_number),client.details.commune].filter(Boolean).join(' · ')}</small>
       </span>
      </button>
      <div className="pending-stage"><span>{crmStages[stage]}</span><CrmOwnerBadge client={client}/></div>
      <div className="pending-why"><NextStep today={today} entry={entry}/><ActivitySignal entry={entry} today={today}/></div>
      <div className="pending-tools">
       <ContactLinks entry={entry} compact/>
       <button className="pending-action" disabled={busy} onClick={()=>openAction(entry,panel)} aria-label={label+' · '+name}>{label}</button>
       <DealActions entry={entry} openAction={openAction} busy={busy} onDelete={onDelete}/>
      </div>
     </article>
    })}
   </details>
  })}
 </section>
}
