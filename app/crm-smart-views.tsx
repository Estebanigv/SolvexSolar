'use client';
import type {CrmEntry} from '@/lib/crm';
import {matchesSmartView,smartViews,type SmartView} from '@/lib/crm-views';

export function CrmSmartViews({entries,value,today,onChange,pending}:{entries:CrmEntry[];value:SmartView;today:string;onChange:(view:SmartView)=>void;pending:boolean}){
 const main:SmartView[]=pending?['all','due','overdue']:['all','attention','overdue'];
 const more=(Object.keys(smartViews) as SmartView[]).filter(id=>!main.includes(id)&&!(pending&&id==='attention'));
 const labels=pending?{...smartViews,all:'Todos los pendientes'}:smartViews;
 const current=pending&&value==='attention'?'all':value;
 const count=(id:SmartView)=>entries.filter(e=>matchesSmartView(e,id,today)).length;
 return <>
 <span className="crm-view-label">Vista</span>
 <select className="mobile-smart" aria-label="Vista de seguimiento" value={current} onChange={event=>onChange(event.target.value as SmartView)}>
  {[...main,...more].map(id=><option key={id} value={id}>{labels[id]} ({count(id)})</option>)}
 </select>
 <div className="deal-segments" role="group" aria-label="Vistas de seguimiento">
  {main.map(id=><button key={id} type="button" aria-pressed={current===id} onClick={()=>onChange(current===id?'all':id)}>{labels[id]} <strong>{count(id)}</strong></button>)}
  <select aria-label="Más vistas de seguimiento" data-active={more.includes(value)} value={more.includes(value)?value:''} onChange={e=>onChange((e.target.value||'all') as SmartView)}>
   <option value="">{more.includes(value)?labels.all:'Más vistas'}</option>
   {more.map(id=><option key={id} value={id}>{smartViews[id]} ({count(id)})</option>)}
  </select>
 </div></>;
}
