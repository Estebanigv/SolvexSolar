import {z} from 'zod';
import {dateSchema,type HistoryQuote} from './quote-history';
export const crmStages = {
  new: 'Nuevo lead', no_answer: 'No contesta', retry:'Segundo intento', contacted: 'En curso', bill:'Boleta solicitada', sizing:'Dimensionamiento', qualified: 'Calificado',
  prequote:'Precotización enviada', visit: 'Agenda visita técnica', credit:'Crédito verde', sent: 'Propuesta enviada', followup: 'En seguimiento', negotiation: 'Negociación',
  deferred:'Postergado', accepted: 'Cliente Ganado', rejected: 'Cliente Perdido',
} as const;
export type CrmStage = keyof typeof crmStages;
export const stageKeys = Object.keys(crmStages) as [CrmStage,...CrmStage[]];
export const commercialStates=crmStages;
export function projectStage(status:CrmStage|'draft'|undefined, sent:boolean, previous?:CrmStage):CrmStage{
  // A restored record or an older client may still carry the retired stage.
  if(status==='draft')return 'prequote';
  if(status)return status;
  if(sent)return 'sent';
  return previous && previous!=='accepted' && previous!=='rejected' ? previous : 'sizing';
}
export const closingFields={expected_close:dateSchema.nullable().optional(),lost_reason:z.string().trim().max(500).nullable().optional()};
export type ClosingFields={expected_close?:string|null;lost_reason?:string|null};
export const followupSchema=z.object({status:z.enum(stageKeys),next_contact:dateSchema.nullable(),expected:z.string().datetime({offset:true}).nullable(),...closingFields});
export type Followup=ClosingFields&{status:keyof typeof commercialStates;next_contact:string|null;updated_at:string};
export function projectKey(q:HistoryQuote){return q.projectId||q.id}
export function quoteGroups(quotes:HistoryQuote[]){const groups=new Map<string,HistoryQuote[]>();for(const q of quotes){const key=projectKey(q);groups.set(key,[...(groups.get(key)??[]),q])}return [...groups.values()].map(rows=>rows.sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id)))}
export function commercialState(q:HistoryQuote){return projectStage(q.followup?.status,!!q.sentOn,q.initialCrmStage)}
