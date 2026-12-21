'use client';

import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {ChevronDown,Maximize2,Minimize2,ArrowLeft,X,Columns3,Inbox,ClipboardCheck,MessagesSquare,CalendarCheck,Truck,ArrowUpRight,CalendarDays,SlidersHorizontal,TrendingUp,Wallet,Trophy,LayoutGrid,List,Plus,RefreshCw,Search,Archive,RotateCcw,Users} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {toast} from 'sonner';
import {crmOwnershipNotice} from '@/lib/crm-ownership';
import {CrmOwnerBadge,CrmOwnershipNotice} from './crm-ownership';
import {QuoteMail,MailTimeline} from './quote-mail';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {withClientActivity,crmStages,closedCrmEntry,contactDue,filterCrmEntries,findCrmTarget,type ArchivedProject,type CrmClient,type CrmTarget,type CrmEntry,type CrmStage,type CrmNote} from '@/lib/crm';
import {CrmTasks} from './crm-tasks';
import {Conversations} from './crm-conversations';
import {CrmDetail,QuickFollow} from './crm-detail';
import {LoadProgress} from './load-progress';
import {portfolioSteps,loadPortfolio,type ProgressUpdate} from '@/lib/crm-load';
import {CrmHelp} from './crm-help';
import {CrmSmartViews} from './crm-smart-views';
import {PendingFollowups} from './crm-pending';
import {groupBySignal,followupGroups,type SignalFilter,crmSorts,matchesSmartView,sortCrmEntries,type SmartView,type CrmSort} from '@/lib/crm-views';
import {contactSources,priorities,type CrmWorkSource} from '@/lib/crm-work';
import {chileDate} from '@/lib/quote-history';
import {money,newQuote,quoteSchema,type SavedQuote,type QuoteInput} from '@/lib/quote';
import type {ClientRecord} from './clients';
import type {ClosingFields} from '@/lib/followup';
import type {CrmTeamMember,CrmAssignment} from '@/lib/crm-assignment';
import {CrmLogistics} from './crm-logistics';
import {DealActions,type CrmPanel,type OpenAction,PipelineLegend,ActivitySignal,DealBoard,DealAge,NextStep,DeleteLeadButton} from './crm-board';
import {clientRef,type PlanInput,type WorkPlan,type SentEmail} from '@/lib/crm-pipeline';
import {QuoteReviews,type ReviewItem} from './crm-quote-reviews';
import {CrmIntake} from './crm-intake';
import {channelOf,fromWebsite,type Intake} from '@/lib/crm-intake';
import './crm.css';
import './crm-sales.css';
import './crm-experience.css';
import './crm-followups.css';

const areaIcons={opportunities:Columns3,intake:Inbox,reviews:ClipboardCheck,conversations:MessagesSquare,tasks:CalendarCheck,contacts:Users,logistics:Truck};

export type CrmSource=CrmWorkSource&{
  archive?:boolean;
  intakeCandidates?:(id:string)=>Promise<{id:string;number:number;owner:string;via:string}[]>;
  resolveIntake?:(item:string,decision:'linked'|'created'|'archived',target:string|null)=>Promise<unknown>;
  reviews?:(signal:AbortSignal,update?:ProgressUpdate)=>Promise<ReviewItem[]>;
  finishReview?:(project:string,quote:string,note:string)=>Promise<Pick<ReviewItem,'decision_note'|'reviewed_at'>>;
  load:(update?:ProgressUpdate,signal?:AbortSignal)=>Promise<{entries:CrmEntry[];trials?:{id:string;folio:string;project:string;mail:CrmEntry['mail']}[];abandoned?:CrmClient[];archivedProjects?:ArchivedProject[];pendingQuotes?:number|null;pendingIntake?:Intake[];canViewAll?:boolean;canTrashLeads?:boolean;currentUserId?:string;plans?:WorkPlan[]}>;
  recordSend:(quoteId:string,sentOn:string,channel:'email'|'whatsapp'|'other')=>Promise<unknown>;
  reply:(clientId:string,email:SentEmail,replyOn:string)=>Promise<unknown>;
  savePlan:(values:PlanInput)=>Promise<unknown>;
  routeTime:(clientId:string,origin:string,destination:string)=>Promise<{minutes:number;km:number}>;
  projectArchive?:(entry:CrmEntry,restoreAt:string|null)=>Promise<{archivedAt:string|null}>;
  move?:(client:CrmEntry['client'],action:'trash'|'restore')=>Promise<unknown>;
  team:(update?:ProgressUpdate)=>Promise<{members:CrmTeamMember[]}>;
  reassign:(values:CrmAssignment)=>Promise<unknown>;
  save:(entry:CrmEntry,stage:CrmStage,date:string|null,closing?:ClosingFields)=>Promise<unknown>;
  create:(details:QuoteInput['customer'])=>Promise<unknown>;
  notes:(clientId:string,offset:number,update?:ProgressUpdate)=>Promise<{notes:CrmNote[];total:number}>;
  addNote:(clientId:string,body:string)=>Promise<{note:CrmNote}>;
  quote:(id:string)=>Promise<SavedQuote>;
};
async function api<T>(url:string,init?:RequestInit,update?:ProgressUpdate):Promise<T>{
  const response=await fetch(url,{...init,cache:'no-store'});
  if(response.ok)update?.(1);
  const body=await response.json() as T&{error?:string};
  if(!response.ok)throw Error(body.error||'No se pudo completar la operación. Inténtalo nuevamente.');
  return body;
}
const json=(method:string,body:unknown)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const source:CrmSource={
  archive:true,
  load:loadPortfolio<Awaited<ReturnType<CrmSource['load']>>>,
  reviews:(signal,update)=>api('/api/crm/quote-reviews',{signal},update),
  finishReview:(project,quote,note)=>api('/api/crm/quote-reviews',json('PATCH',{project,quote,note})),
  intakeCandidates:id=>api('/api/crm/intake?item='+encodeURIComponent(id)),
  resolveIntake:(item,decision,target)=>api('/api/crm/intake',json('POST',{item,decision,target})),
  recordSend:(quoteId,sentOn,channel)=>api('/api/quote-history/'+quoteId,json('PATCH',{action:'send',sentOn,channel})),
  reply:(clientId,email,replyOn)=>api('/api/crm/email-reply',json('PUT',{clientId,quoteId:email.quoteId,sentOn:email.sentOn,recordedAt:email.recordedAt,replyOn})),
  savePlan:values=>api('/api/crm/logistics',json('PUT',values)),
  routeTime:(clientId,origin,destination)=>api('/api/crm/logistics/route-time',json('POST',{clientId,origin,destination})),
  projectArchive:(entry,restoreAt)=>api('/api/crm',json('PATCH',{
    client:entry.client.id,expected_owner:entry.client.owner_id,project:entry.id,quote:entry.quoteId,restore_at:restoreAt,
  })),
  move:(client,action)=>action==='trash'
    ?api('/api/crm',json('PATCH',{client:client.id,expected_owner:client.owner_id,expected_updated_at:client.updated_at}))
    :api('/api/clients',json('PATCH',{id:client.id,action})),
  team:update=>api('/api/crm/assignment',undefined,update),
  reassign:values=>api('/api/crm/assignment',json('POST',values)),
  tasks:(id,status,offset)=>api(`/api/crm/tasks?status=${status}&offset=${offset}${id?'&client_id='+id:''}`),
  createTask:values=>api('/api/crm/tasks',json('POST',values)),
  updateTask:values=>api('/api/crm/tasks',json('PATCH',values)),
  saveContact:values=>api('/api/crm/contact',json('PUT',values)),
  save:(entry,status,next_contact,closing)=>api(entry.kind==='lead'?'/api/crm':`/api/crm/projects/${entry.id}/followup`,json('PUT',{client_id:entry.client.id,status,next_contact,expected:entry.expected,...closing})),
  create:details=>api('/api/clients',json('POST',{details})),
  notes:(id,offset,update)=>api(`/api/crm/notes?client_id=${id}&offset=${offset}`,undefined,update),
  addNote:(client_id,body)=>api('/api/crm/notes',json('POST',{client_id,body})),
  quote:id=>api(`/api/quotes?id=${id}`),
};


export function CrmWorkspace({dataSource=source,onQuote,onPreview,onChange,quoteDisabled=false,visible=true,openRequest,onPanelChange,onReturn}:{onReturn?:()=>void;onPanelChange?:(logistics:boolean)=>void;dataSource?:CrmSource;onQuote?:(client:ClientRecord)=>void;onPreview?:(quote:SavedQuote)=>void;onChange?:()=>void;quoteDisabled?:boolean;visible?:boolean;openRequest?:(CrmTarget&{token:number})|null}){
  const [entries,setEntries]=useState<CrmEntry[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [canViewAll,setCanViewAll]=useState(false),[owner,setOwner]=useState(''),[currentUserId,setCurrentUserId]=useState('');
  const [canTrashLeads,setCanTrashLeads]=useState(false),[deleting,setDeleting]=useState<CrmEntry|null>(null);
  const [trials,setTrials]=useState<NonNullable<Awaited<ReturnType<CrmSource['load']>>['trials']>>([]);
  const [seeTrials,setSeeTrials]=useState(false),[trial,setTrial]=useState<SavedQuote|null>(null);
  const [abandoned,setAbandoned]=useState<CrmClient[]>([]);
  const [archivedProjects,setArchivedProjects]=useState<ArchivedProject[]>([]);
  const [inactive,setInactive]=useState(false);
  const [plans,setPlans]=useState<WorkPlan[]>([]);
  const [pendingIntake,setPendingIntake]=useState<Intake[]>([]);
  const [pendingQuotes,setPendingQuotes]=useState<number|null>(null);
  const sections=[['opportunities','Oportunidades'],['intake','Captación solar'],['reviews','Revisar cotizaciones'],['conversations','Conversaciones'],['tasks','Agenda y tareas'],['contacts','Contactos'],['logistics','Logística CRM']] as const;
  type Area=typeof sections[number][0];
  const [area,setArea]=useState<Area>('opportunities');
  const navigation=sections.filter(([id])=>id!=='reviews'||pendingQuotes!==null);
  function switchArea(id:Area){setInactive(false);if(id==='reviews'&&area!=='reviews')setOwner('');setArea(id);onPanelChange?.(id==='logistics')}
  const [originFilter,setOriginFilter]=useState(''),[priorityFilter,setPriorityFilter]=useState(''),[statusFilter,setStatusFilter]=useState('all');
  const [search,setSearch]=useState(''),[view,setView]=useState<'board'|'list'|'pending'>('board');
  const [contactSearch,setContactSearch]=useState('');
  const [smartView,setSmartView]=useState<SmartView>('all'),[selectedSort,setSelectedSort]=useState<CrmSort|null>(null);
  const defaultSort=view==='board'?'newest':'attention';
  const sort=selectedSort??defaultSort;
  function setSort(next:CrmSort){setSelectedSort(next===defaultSort?null:next)}
  const [signal,setSignal]=useState<SignalFilter>('all');
  const [filtersOpen,setFiltersOpen]=useState(false);
  const [summaryOpen,setSummaryOpen]=useState(false);
  const [compact,setCompact]=useState(false);
  const [kind,setKind]=useState<'all'|'lead'|'project'>('all'),[hideEmpty,setHideEmpty]=useState(false);
  const [closing,setClosing]=useState<{entry:CrmEntry;stage:'accepted'|'rejected'}|null>(null);
  const [selected,setSelected]=useState<CrmEntry|null>(null),[creating,setCreating]=useState(false),[busy,setBusy]=useState(false),[dragId,setDragId]=useState<string|null>(null);
  const [quick,setQuick]=useState<CrmEntry|null>(null);
  const [initialPanel,setInitialPanel]=useState<CrmPanel|'timing'>('overview');
  const openAction:OpenAction=(entry,panel)=>{
    if(panel==='follow'){setQuick(entry);return}
    setInitialPanel(panel);setSelected(entry);
  };
  const searchInput=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    if(!visible)return;
    function shortcut(e:KeyboardEvent){
      if(e.key!=='/'||e.ctrlKey||e.altKey||e.metaKey||e.defaultPrevented||!searchInput.current)return;
      if(document.querySelector('[role="dialog"],[role="menu"]')||(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable]')))return;
      e.preventDefault();searchInput.current.select();
    }
    document.addEventListener('keydown',shortcut);
    return ()=>document.removeEventListener('keydown',shortcut);
  },[visible]);
  const [completed,setCompleted]=useState(0);
  const pendingLoad=useRef<AbortController|null>(null);
  const [showReady,setShowReady]=useState(false);
  const readyTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const load=useCallback(async(afterLoad?:(result:Awaited<ReturnType<CrmSource['load']>>)=>void)=>{
    pendingLoad.current?.abort();
    const controller=new AbortController();
    pendingLoad.current=controller;
    const {signal}=controller;
    clearTimeout(readyTimer.current);setShowReady(false);setCompleted(0);setLoading(true);setError('');
    try{
      const result=await dataSource.load(step=>{if(!signal.aborted)setCompleted(step)},signal);
      if(signal.aborted)return false;
      setTrials(result.trials??[]);setPendingQuotes(result.pendingQuotes??null);setEntries(result.entries);
      setAbandoned(result.abandoned??[]);setArchivedProjects(result.archivedProjects??[]);
      setPendingIntake(result.pendingIntake??[]);setPlans(result.plans??[]);
      setCanViewAll(result.canViewAll===true);setCanTrashLeads(result.canTrashLeads===true);
      setCurrentUserId(result.currentUserId??'');
      afterLoad?.(result);
      setCompleted(portfolioSteps.length-1);setShowReady(true);
      readyTimer.current=setTimeout(()=>setShowReady(false),1100);
      return true;
    }catch(e){if(!signal.aborted)setError((e as Error).message);return false}
    finally{if(!signal.aborted)setLoading(false)}
  },[dataSource]);
  const waitingWeb=pendingIntake.filter(fromWebsite).length;
  const observed=pendingIntake.filter(r=>r.chat_observer_id===currentUserId).length;
  const pendingLabel=observed===pendingIntake.length?observed+' de Daniel':pendingIntake.length+' por revisar';
  useEffect(()=>{
    if(!visible||dataSource!==source||!canTrashLeads||!currentUserId||loading||busy)return;
    const controller=new AbortController();
    let refreshing=false;
    async function sync(){
      if(document.hidden||refreshing)return;
      refreshing=true;
      try{
        const page=await api<{reviewer:string;canViewAll:boolean;pendingQuotes?:number|null;items:Intake[]|null}>('/api/crm/intake',{signal:controller.signal});
        if(controller.signal.aborted||page.reviewer!==currentUserId)return;
        if(page.canViewAll!==canViewAll){setOwner('');await load();return}
        if(page.pendingQuotes!==undefined)setPendingQuotes(page.pendingQuotes);
        if(!page.items){toast.info('Actualiza el CRM para ver la bandeja completa.');return}
        if(page.items.some(r=>r.id.startsWith('SVX-WA-')&&!pendingIntake.some(p=>p.id===r.id)))toast.info('Nuevo WhatsApp en Captación solar.');
        if(page.items.some(r=>fromWebsite(r)&&!pendingIntake.some(p=>p.id===r.id)))toast.info('Nueva solicitud en Captación solar.');
        const ids=new Map(pendingIntake.map(r=>[r.id,r]));
        if(ids.size!==page.items.length||page.items.some(r=>!ids.has(r.id)||ids.get(r.id)?.chat_review_by!==r.chat_review_by||ids.get(r.id)?.chat_observer_id!==r.chat_observer_id))setPendingIntake(page.items);
      }catch{if(!controller.signal.aborted)toast.warning('No se pudo actualizar la bandeja. Volveremos a intentarlo.',{id:'crm-inbox'})}
      finally{refreshing=false}
    }
    const timer=setInterval(sync,60000);
    document.addEventListener('visibilitychange',sync);
    return()=>{clearInterval(timer);controller.abort();document.removeEventListener('visibilitychange',sync)};
  },[visible,dataSource,canTrashLeads,currentUserId,loading,busy,pendingIntake,canViewAll,load]);
  useEffect(()=>{
    if(!seeTrials||trial||!visible||loading||!trials.some(t=>t.mail?.some(m=>!m.decision)))return;
    const update=()=>{if(!document.hidden)void load()};
    const timer=setInterval(update,30000);
    document.addEventListener('visibilitychange',update);
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',update)};
  },[seeTrials,trial,visible,loading,trials,load]);
  const openedRequest=useRef<number|null>(null);
  useEffect(()=>{
    if(!visible)return;
    let active=true;
    queueMicrotask(()=>{
      if(!active)return;
      void load(r=>{
        if(!openRequest||openedRequest.current===openRequest.token)return;
        openedRequest.current=openRequest.token;setInactive(false);
        setSeeTrials(!!r.trials?.some(t=>t.project===openRequest.projectId));
        const target=findCrmTarget(r.entries,openRequest);
        if(openRequest.pending){setSignal('all');setOwner(r.currentUserId??'');setSmartView('attention')}
        setInitialPanel(target?.mail?.some(m=>m.decision&&!m.reviewed_at)?'timing':'overview');setArea(openRequest.area??'opportunities');setSelected(openRequest.area==='tasks'?null:target);
        setNotice(target||openRequest.pending||openRequest.area?'': 'Esta oportunidad no está disponible en tu cartera. Puede estar en Abandonados, marcada como prueba o fuera de tus permisos.');
      });
    });
    return()=>{active=false;pendingLoad.current?.abort();clearTimeout(readyTimer.current)};
  },[load,visible,openRequest]);
  const [today,setToday]=useState(()=>chileDate());
  useEffect(()=>{
    const tick=()=>setToday(chileDate());
    const timer=setInterval(tick,60000);
    document.addEventListener('visibilitychange',tick);
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick)};
  },[]);
  function registerActivity(client_id:string,last_activity_at:string){
    setEntries(rows=>withClientActivity(rows,[{client_id,last_activity_at}]));
  }
  const scope=useMemo(()=>filterCrmEntries(entries,search,canViewAll?owner:'',false,today).filter(e=>(kind==='all'||e.kind===kind)&&(!originFilter||channelOf(e)===originFilter)&&(!priorityFilter||(e.contactProfile?.priority??'normal')===priorityFilter)),[entries,search,canViewAll,owner,today,kind,originFilter,priorityFilter]);
  const baseFiltered=useMemo(()=>scope.filter(e=>statusFilter==='all'||statusFilter==='open'&&!closedCrmEntry(e)||e.stage===statusFilter),[scope,statusFilter]);
  const workSet=useMemo(()=>view==='pending'?baseFiltered.filter(e=>matchesSmartView(e,'attention',today)):baseFiltered,[view,baseFiltered,today]);
  const signalGroups=useMemo(()=>groupBySignal(workSet,today),[workSet,today]);
  const byColor=signalGroups[signal];
  const viewGroups=useMemo(()=>smartView==='all'?signalGroups:groupBySignal(workSet.filter(e=>matchesSmartView(e,smartView,today)),today),[workSet,smartView,today,signalGroups]);
  const filtered=useMemo(()=>sortCrmEntries(viewGroups[signal],sort,today),[viewGroups,signal,sort,today]);
  const groups=useMemo(()=>followupGroups(filtered,today),[filtered,today]);
  const pendingCount=Object.values(groups).reduce((count,rows)=>count+rows.length,0);
  const visibleStages=useMemo(()=>Object.entries(crmStages).filter(([stage])=>
    (!hideEmpty&&statusFilter==='all'&&signal==='all'&&smartView==='all'&&!search.trim())||filtered.some(e=>e.stage===stage)),
    [filtered,hideEmpty,statusFilter,signal,smartView,search]);
  function resetFilters(){setSearch('');setOriginFilter('');setPriorityFilter('');setStatusFilter('all');setKind('all');setSignal('all');setSmartView('all');setHideEmpty(false);setSelectedSort(null)}
  const activeFilters=[
    {name:originFilter&&contactSources[originFilter as keyof typeof contactSources],remove:()=>setOriginFilter('')},
    {name:priorityFilter&&'Prioridad '+priorities[priorityFilter as keyof typeof priorities].toLowerCase(),remove:()=>setPriorityFilter('')},
    {name:statusFilter==='open'?'Abiertas':statusFilter==='accepted'?'Ganadas':statusFilter==='rejected'?'Perdidas':'',remove:()=>setStatusFilter('all')},
    {name:kind==='lead'?'Solo leads':kind==='project'?'Solo proyectos':'',remove:()=>setKind('all')},
    {name:view==='board'&&hideEmpty&&'Etapas con oportunidades',remove:()=>setHideEmpty(false)},
    {name:sort!==defaultSort&&crmSorts[sort],remove:()=>setSelectedSort(null)},
  ].filter(item=>item.name);
  const extraCount=activeFilters.length;
  const hasFilters=!!search||!!extraCount||smartView!=='all'||signal!=='all';
  const contacts=useMemo(()=>[...new Map(filterCrmEntries(entries,contactSearch,canViewAll?owner:'',false).map(e=>[e.client.id,e])).values()],[entries,contactSearch,canViewAll,owner]);
  const projectCounts=useMemo(()=>{
    const counts=new Map<string,number>();
    for(const e of entries)if(e.kind==='project')counts.set(e.client.id,(counts.get(e.client.id)??0)+1);
    return counts;
  },[entries]);
  const clients=[...new Map(entries.filter(e=>!canViewAll||!owner||e.client.owner_id===owner).map(e=>[e.client.id,e.client])).values()];
  const owners=[...new Map([...entries.map(e=>e.client),...archivedProjects.map(e=>e.client),...abandoned].map(c=>[c.owner_id,c.owner?.full_name||'Sin nombre'])).entries()];
  const archived:ArchiveRow[]=[
    ...abandoned.map(client=>({client,date:client.deleted_at??''})),
    ...archivedProjects.map(project=>({client:project.client,project,date:project.archivedAt})),
  ].filter(row=>!canViewAll||!owner||row.client.owner_id===owner);
  const showArchived=area==='opportunities'&&canTrashLeads&&inactive;
  const active=scope.filter(e=>!closedCrmEntry(e)),pending=scope.filter(e=>contactDue(e,today));
  const firstLoad=loading&&!entries.length;
  function showMetric(status:string,metric:SmartView='all'){
    if(view==='pending'&&metric!=='due')setView('board');
    setStatusFilter(status);setSignal('all');setSmartView(metric);
  }
  const requestDelete=canTrashLeads&&dataSource.move?setDeleting:undefined;
  function canTrash(entry:CrmEntry){return !!requestDelete&&(entry.kind==='lead'||!!dataSource.projectArchive)}
  async function restoreLead({client,project}:ArchiveRow){
    if(!canTrashLeads||!dataSource.move||busy)return;
    setBusy(true);
    try{
      if(project){
        if(!dataSource.projectArchive)throw Error('Actualiza el CRM para reactivar este proyecto.');
        await dataSource.projectArchive(project,project.archivedAt);
      }else await dataSource.move(client,'restore');
      await load();onChange?.();
      setNotice((project?.folio??client.details.name)+' volvió a Activos con su etapa e historial.');
      toast.success(project?'Proyecto reactivado.':'Ficha reactivada.',{id:'crm-activity-'+(project?.id??client.id)});
    }catch(e){toast.error((e as Error).message)}finally{setBusy(false)}
  }
  async function trashLead(entry:CrmEntry){
    if(!canTrash(entry)||!dataSource.move)throw Error('No tienes permiso para marcar esta oportunidad como abandonada.');
    const undo:ArchiveRow={client:entry.client,date:''};
    if(entry.kind==='project'){
      const result=await dataSource.projectArchive!(entry,null);
      if(!result.archivedAt)throw Error('Actualiza el CRM para comprobar el estado del proyecto.');
      undo.project={...entry,archivedAt:result.archivedAt};
      undo.date=result.archivedAt;
    }else await dataSource.move(entry.client,'trash');
    setEntries(rows=>rows.filter(row=>row.id!==entry.id));setInitialPanel('overview');setSelected(null);setDeleting(null);
    setNotice((entry.folio??entry.client.details.name)+' pasó a Abandonados. Puedes reactivarlo desde Oportunidades.');
    toast.success(undo.project?'Proyecto marcado como abandonado.':'Ficha marcada como abandonada.',{
      id:'crm-activity-'+entry.id,duration:10000,action:{label:'Deshacer',onClick:()=>void restoreLead(undo)}
    });
    await load();onChange?.();
  }
  async function save(entry:CrmEntry,stage:CrmStage,date:string|null,closing?:ClosingFields){
    await dataSource.save(entry,stage,date,closing);
    const refreshed=await load();onChange?.();
    const ownership=crmOwnershipNotice(entry.client,currentUserId);
    setNotice((refreshed?'Seguimiento guardado en «'+crmStages[stage]+'».':'Seguimiento guardado. Actualiza para ver los datos más recientes.')+(ownership?' '+ownership:''));
    if(ownership)toast.info(ownership);
  }
  async function saveDetail(entry:CrmEntry,stage:CrmStage,date:string|null,fields?:ClosingFields){
    if((stage==='accepted'||stage==='rejected')&&stage!==entry.stage){
      setClosing({entry:{...entry,expectedClose:fields?.expected_close??null,lostReason:fields?.lost_reason??null},stage});
      return;
    }
    await save(entry,stage,date,fields);
  }
  async function drop(stage:CrmStage,transferredId:string){
    const entry=entries.find(e=>e.id===(transferredId||dragId));setDragId(null);
    if(!entry||entry.stage===stage||busy)return;
    if(stage==='accepted'||stage==='rejected'){setClosing({entry,stage});return}
    setBusy(true);setError('');try{await save(entry,stage,entry.nextContact)}catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <section className="crm-workspace crm-sales" data-visible={visible} data-compact={compact&&area==='opportunities'&&!showArchived} aria-label="CRM comercial">
    {trial&&<QuoteMail quote={trial} onClose={()=>setTrial(null)} onSent={()=>void load()} onCrm={()=>setTrial(null)}/>}
    <Dialog open={seeTrials&&!trial} onOpenChange={setSeeTrials}><DialogContent className="max-h-[90dvh] overflow-y-auto">
     <DialogHeader><DialogTitle>Pruebas de correo</DialogTitle><DialogDescription>Estas cotizaciones y sus respuestas se mantienen fuera de la cartera comercial.</DialogDescription></DialogHeader>
     {trials.map(t=><div key={t.id}>
       {t.mail?.length?<MailTimeline entry={t} onReviewed={async()=>{await load()}}/>:
        <div className="flex items-center justify-between gap-2"><strong>{t.folio}</strong>
        <Button variant="outline" onClick={async()=>{try{setTrial(await dataSource.quote(t.id))}catch(e){toast.error((e as Error).message)}}}>Revisar prueba</Button></div>}
     </div>)}
     <Button variant="outline" disabled={loading} onClick={()=>void load()}><RefreshCw size={16}/>Actualizar respuestas</Button>
    </DialogContent></Dialog>
    <div className="crm-command">
     <div className="crm-title"><h1>{area==='logistics'?'Logística CRM':'CRM comercial'}</h1>
     <CrmHelp area={area} sections={navigation} canArchive={canTrashLeads} onNavigate={id=>{setCompact(false);switchArea(id)}}/></div>
     {onReturn&&<button className="crm-return" onClick={onReturn}><ArrowLeft size={15}/><span>Volver al cotizador</span><b>Cotizador</b></button>}
     {canViewAll?<div className="team-select">
      <select aria-label="Responsable" value={owner} onChange={e=>setOwner(e.target.value)}>
       <option value="">Todo el equipo</option>
       {currentUserId&&<option value={currentUserId}>Mis leads</option>}
       {owners.filter(([id])=>id!==currentUserId).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>
      <button aria-pressed={!!currentUserId&&owner===currentUserId} disabled={!currentUserId} onClick={()=>setOwner(owner===currentUserId?'':currentUserId)}>Mis leads</button>
     </div>:<strong>Mi cartera</strong>}
     {area==='opportunities'&&canTrashLeads&&<div className="crm-status-switch" role="group" aria-label="Estado de la cartera">
      <button aria-pressed={!inactive} onClick={()=>{setInactive(false);setNotice('')}}>Activos <span>{entries.filter(e=>!owner||e.client.owner_id===owner).length}</span></button>
      <button aria-pressed={inactive} onClick={()=>{setInactive(true);setNotice('')}}><Archive size={15}/>Abandonados <span>{archived.length}</span></button>
     </div>}
     <div className="crm-actions">
      {area==='opportunities'&&!showArchived&&<button className="crm-compact" type="button" aria-label="Vista compacta" aria-pressed={compact} title={compact?'Mostrar resumen y navegación':'Vista compacta'} onClick={()=>setCompact(v=>!v)}>
       {compact?<Minimize2 size={16}/>:<Maximize2 size={16}/>}{compact?'Expandir':'Compactar'}
      </button>}
      {trials.length>0&&<Button variant="outline" onClick={()=>setSeeTrials(true)}>Pruebas</Button>}
      <Button variant="outline" title="Actualizar" disabled={loading||busy} aria-label="Actualizar CRM" onClick={()=>void load()}><RefreshCw className={loading?"svx-spin":undefined} size={16}/></Button><Button className="crm-create" onClick={()=>setCreating(true)}><Plus size={17}/>Nuevo lead</Button></div>
    </div>
    <div className="mobile-areas">
      <select aria-label="Sección del CRM" value={area} onChange={event=>switchArea(event.target.value as Area)}>
        {navigation.map(([id,label])=><option key={id} value={id}>{label}{id==='reviews'?' ('+pendingQuotes+')':''}{id==='contacts'?' ('+clients.length+')':''}</option>)}
      </select>
      {pendingIntake.length>0&&area!=='intake'&&<button onClick={()=>switchArea('intake')}>{pendingLabel}</button>}
    </div>
    <nav className="crm-area-nav" aria-label="Secciones del CRM">{navigation.map(([id,label])=>{const Icon=areaIcons[id];return <button key={id} aria-current={area===id?'page':undefined} onClick={()=>switchArea(id)}><Icon size={16}/>{label}{id==='reviews'&&<span data-review-count>{pendingQuotes}</span>}{id==='intake'&&pendingIntake.length>0&&<span>{pendingLabel}</span>}{id==='contacts'&&<span>{clients.length}</span>}</button>})}</nav>
    {waitingWeb>0&&area!=='intake'&&<button className="web-inbox-alert" onClick={()=>switchArea('intake')}><strong>{waitingWeb===1?'1 solicitud web pendiente':waitingWeb+' solicitudes web pendientes'}</strong><span>Revisar y asignar <ArrowUpRight size={16}/></span></button>}
    {error&&<div className="crm-feedback crm-error" role="alert">{error}<Button variant="outline" disabled={loading} onClick={()=>void load()}>Actualizar</Button></div>}
    {notice&&<p className="crm-feedback" role="status">{notice}<button type="button" aria-label="Cerrar aviso" onClick={()=>setNotice('')}><X size={16}/></button></p>}
    {loading&&(!firstLoad||area!=='opportunities'||showArchived)&&<LoadProgress compact label={portfolioSteps[completed]} done={completed} total={portfolioSteps.length-1}/>}
    {showReady&&!loading&&<div className="crm-load-done" role="status"><LoadProgress compact label={portfolioSteps[completed]} done={completed} total={portfolioSteps.length-1}/></div>}
    {showArchived?<AbandonedClients rows={archived} busy={loading||busy} onRestore={restoreLead}/>:area==='reviews'?pendingQuotes===null?<p className="crm-feedback">La bandeja no está disponible.</p>:<QuoteReviews key={currentUserId} entries={entries} count={pendingQuotes} owner={owner} source={dataSource} onOpen={setSelected} onPreview={onPreview} refresh={()=>load()}/>:area==='conversations'?<Conversations key={currentUserId} entries={entries.filter(e=>!owner||e.client.owner_id===owner)} archive={!!dataSource.archive} onOpen={setSelected}/>:area==='intake'?<CrmIntake key={currentUserId} reviewer={currentUserId} entries={entries.filter(e=>!owner||e.client.owner_id===owner)} pending={pendingIntake} source={dataSource} onOpen={setSelected} refresh={()=>load()} allClients={entries.map(e=>e.client)}/>:area==='logistics'?<CrmLogistics entries={entries.filter(e=>!owner||e.client.owner_id===owner)} plans={plans} source={dataSource} onSaved={()=>load()}/>:area==='tasks'?<CrmTasks onActivity={registerActivity} source={dataSource} clients={clients} currentUserId={currentUserId} scopeOwnerId={canViewAll?owner:currentUserId}/>:area==='contacts'?<div className="crm-contacts"><div className="crm-controls"><label className="crm-search"><Search size={18}/><input aria-label="Buscar contactos del CRM" type="search" placeholder="Nombre, teléfono, correo o comuna…" value={contactSearch} onChange={e=>setContactSearch(e.target.value)}/></label></div><div className="crm-table-wrap"><table className="crm-table"><thead><tr><th>Contacto</th><th>Responsable</th><th>Correo y teléfono</th><th>Origen</th><th>Etiquetas</th><th>Proyectos</th></tr></thead><tbody>{contacts.map(entry=><tr key={entry.client.id}><td><button onClick={()=>setSelected(entry)}>{entry.client.details.name}<ArrowUpRight size={15}/></button><small>{clientRef(entry.client.crm_number)} · {entry.client.details.commune||'Comuna pendiente'}</small>{entry.kind==='lead'&&<DeleteLeadButton entry={entry} onDelete={requestDelete} busy={busy}/>}</td><td><CrmOwnerBadge client={entry.client}/></td><td>{entry.client.details.email||'Sin correo'}<small>{entry.client.details.phone||'Sin teléfono'}</small></td><td>{contactSources[channelOf(entry)]}</td><td>{entry.contactProfile?.tags.join(', ')||'Sin etiquetas'}</td><td>{projectCounts.get(entry.client.id)??0}</td></tr>)}</tbody></table></div>{!contacts.length&&<p className="crm-empty">{loading?'Cargando contactos…':clients.length?'No hay contactos que coincidan con la búsqueda.':'Crea tu primer lead para comenzar la cartera.'}</p>}</div>:<>
    <button className="summary-toggle" aria-expanded={summaryOpen} aria-controls="portfolio-totals" onClick={()=>setSummaryOpen(open=>!open)}>
     <TrendingUp size={16}/>Resumen <span>{active.length} abiertas · {pending.length} para hoy o vencidas</span><ChevronDown size={16}/>
    </button>
    <div id="portfolio-totals" data-open={summaryOpen} className="deal-summary" aria-label="Indicadores de cartera por responsable, búsqueda, tipo, origen y prioridad">
     <button title="Ver oportunidades abiertas" aria-pressed={statusFilter==='open'} onClick={()=>showMetric(statusFilter==='open'?'all':'open')}><TrendingUp/><span>Abiertas</span><strong>{firstLoad?'—':active.length}</strong></button>
     <button title="Ordenar por mayor monto en cada etapa o en la lista" aria-pressed={sort==='value'} onClick={()=>setSort(sort==='value'?defaultSort:'value')}><Wallet/><span>Valor en gestión</span><strong>{firstLoad?'—':money(active.reduce((sum,e)=>sum+(e.amount??0),0))}</strong></button>
     <button title="Ver oportunidades ganadas" aria-pressed={statusFilter==='accepted'} onClick={()=>showMetric(statusFilter==='accepted'?'all':'accepted')}><Trophy/><span>Ganadas</span><strong>{firstLoad?'—':scope.filter(e=>e.stage==='accepted').length}</strong></button>
     <button title="Ver contactos pendientes hasta hoy" aria-pressed={smartView==='due'} onClick={()=>showMetric('all',smartView==='due'?'all':'due')}><CalendarDays/><span>Hoy y vencidos</span><strong>{firstLoad?'—':pending.length}</strong></button>
    </div>
    <div className="deal-tools">
     <label className="crm-search"><Search size={17}/><input ref={searchInput} aria-keyshortcuts="/" type="search" aria-label="Buscar oportunidades" placeholder="Buscar cliente, comuna, teléfono o folio" value={search} onChange={e=>setSearch(e.target.value)}/>{!search&&<kbd aria-hidden="true">/</kbd>}</label>
     <button className="deal-filter" aria-label="Filtros" aria-expanded={filtersOpen} aria-controls="crm-opportunity-filters" onClick={()=>setFiltersOpen(v=>!v)}><SlidersHorizontal size={16}/>Filtros{extraCount>0&&' ('+extraCount+')'}</button>
     <div className="crm-view" role="group" aria-label="Vista del CRM">
      <button aria-label="Tablero" aria-pressed={view==='board'} onClick={()=>setView('board')}><LayoutGrid size={16}/><span>Tablero</span></button>
      <button aria-label="Lista" aria-pressed={view==='list'} onClick={()=>setView('list')}><List size={17}/><span>Lista</span></button>
      <button aria-label="Pendientes" aria-pressed={view==='pending'} onClick={()=>setView('pending')}><CalendarCheck size={17}/><span>Pendientes</span><b>{firstLoad?'—':pendingCount}</b></button>
     </div>
    </div>
    <div id="crm-opportunity-filters" className="crm-extra-filters" data-open={filtersOpen}><label>Cartera<select value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option value="all">Leads y proyectos</option><option value="lead">Solo leads</option><option value="project">Solo proyectos</option></select></label><label>Ordenar<select value={sort} onChange={e=>setSort(e.target.value as CrmSort)}>{Object.entries(crmSorts).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><label>Estado<select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="all">Todas las oportunidades</option><option value="open">Abiertas</option><option value="accepted">Ganadas</option><option value="rejected">Perdidas</option></select></label><label>Origen<select value={originFilter} onChange={e=>setOriginFilter(e.target.value)}><option value="">Todos los orígenes</option>{Object.entries(contactSources).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><label>Prioridad<select value={priorityFilter} onChange={e=>setPriorityFilter(e.target.value)}><option value="">Todas las prioridades</option>{Object.entries(priorities).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
     {view==='board'&&<label><input type="checkbox" checked={hideEmpty} onChange={e=>setHideEmpty(e.target.checked)}/>Ocultar etapas vacías</label>}
    </div>
    {!filtersOpen&&extraCount>0&&<div className="applied-filters" role="group" aria-label="Filtros aplicados">
      {activeFilters.map(({name,remove})=><button key={String(name)} onClick={remove} aria-label={'Quitar filtro '+name}>{name}<X size={14}/></button>)}
    </div>}
    <div className="pipeline-shortcuts"><div className="deal-views">
      <CrmSmartViews entries={byColor} value={smartView} today={today} onChange={setSmartView} pending={view==='pending'}/>
      {hasFilters&&<button className="deal-clear" onClick={resetFilters}>Limpiar filtros</button>}
    </div>
    <PipelineLegend groups={viewGroups} signal={signal} onSignal={setSignal} loading={firstLoad}/></div>
    {smartView==='attention'&&view!=='pending'&&<p className="deal-explain">Incluye seguimientos para hoy o vencidos, correos sin respuesta y cotizaciones sin envío desde hace 3 días, y casos sin gestión ni próxima fecha en 7 días.</p>}
    {firstLoad?<div className="crm-empty" role="status"><LoadProgress label={portfolioSteps[completed]} done={completed} total={portfolioSteps.length-1}/></div>
     :view==='pending'&&!error?<PendingFollowups groups={groups} today={today} openAction={openAction} busy={busy} onDelete={requestDelete} onReturn={()=>setView('board')}/>
     :!filtered.length||view==='pending'?null:view==='board'?
      <DealBoard openAction={openAction} entries={filtered} today={today} stages={visibleStages} busy={busy} select={setSelected} drop={drop} disabled={quoteDisabled}
        onDelete={requestDelete}
        quote={onQuote?entry=>onQuote(entry.client):undefined}
        start={entry=>{setDragId(entry?.id??null);if(entry){const message=crmOwnershipNotice(entry.client,currentUserId);if(message)toast.info(message)}}}/>
      :<div className="crm-table-wrap"><table className="crm-table"><thead><tr><th>Cliente / proyecto</th><th>Etapa</th><th>Valor</th><th>Responsable</th><th>Seguimiento</th></tr></thead><tbody>{filtered.map(entry=><tr key={entry.id}><td><button onClick={()=>setSelected(entry)}>{entry.client.details.name}<ArrowUpRight size={15}/></button><DealAge entry={entry} today={today}/><small>{entry.folio||'Sin cotización'}{entry.revisions>1?` · ${entry.revisions} revisiones`:''}</small><DealActions entry={entry} openAction={openAction} onDelete={canTrash(entry)?requestDelete:undefined} busy={busy}/></td><td><span className="crm-stage-badge" data-stage={entry.stage}>{crmStages[entry.stage]}</span></td><td>{entry.amount===null?'Por cotizar':money(entry.amount)}</td><td><CrmOwnerBadge client={entry.client}/></td><td data-due={contactDue(entry,today)}><ActivitySignal entry={entry} today={today}/><NextStep entry={entry} today={today}/></td></tr>)}</tbody></table></div>}
    {!loading&&!error&&!filtered.length&&view!=='pending'&&<div className="crm-empty">
      <Users size={30}/><h3>{hasFilters?'No hay coincidencias':owner?'Esta cartera no tiene oportunidades activas':'Tu próxima oportunidad empieza aquí'}</h3>
      {hasFilters?<><p>Cambia la búsqueda o los filtros para ver más oportunidades.</p><Button variant="outline" onClick={resetFilters}>Limpiar filtros</Button></>
       :owner&&canViewAll?<Button variant="outline" onClick={()=>setOwner('')}>Ver todo el equipo</Button>
       :<><p>Los clientes y las cotizaciones guardadas aparecerán aquí.</p><Button onClick={()=>setCreating(true)}>Crear primer lead</Button></>}
    </div>}
    </>}
    <p className="crm-footnote">Las etapas registran el avance comercial. Un cambio de etapa no envía mensajes ni confirma pagos. Solo se consideran fichas activas y cotizaciones reales.</p>
    {quick&&<QuickFollow entry={quick} currentUserId={currentUserId} onClose={()=>setQuick(null)} onSave={saveDetail}/>}
    {selected&&<CrmDetail initialPanel={initialPanel} onActivity={registerActivity} onProgress={async()=>{setInitialPanel('overview');setSelected(null);await load();onChange?.();setNotice('Seguimiento actualizado.')}} onLogistics={()=>{setInitialPanel('overview');setSelected(null);setArea('logistics');onPanelChange?.(true)}} onDelete={canTrash(selected)?()=>setDeleting(selected):undefined} currentUserId={currentUserId} key={selected.id} entry={selected} related={entries.filter(e=>e.client.id===selected.client.id)} source={dataSource} onAssigned={async()=>{setEntries(rows=>rows.filter(e=>e.client.id!==selected.client.id));setInitialPanel('overview');setSelected(null);await load();onChange?.();setNotice('Responsable actualizado. El cliente conserva sus proyectos, notas y tareas.')}} onProfile={profile=>{setEntries(rows=>rows.map(e=>e.client.id===profile.client_id?{...e,contactProfile:profile}:e));setSelected(e=>e?{...e,contactProfile:profile}:e)}} onClose={()=>{setInitialPanel('overview');setSelected(null)}} onSave={saveDetail} onQuote={onQuote} onPreview={onPreview} quoteDisabled={quoteDisabled}/>}
    {deleting&&<DeleteLead entry={deleting} currentUserId={currentUserId} onClose={()=>setDeleting(null)} onConfirm={trashLead}/>}
    {closing&&<CloseOpportunity currentUserId={currentUserId} entry={closing.entry} stage={closing.stage} onClose={()=>setClosing(null)} onSave={save}/>}
    {creating&&<NewLead source={dataSource} onClose={()=>setCreating(false)} onCreated={async()=>{setCreating(false);await load();onChange?.();setNotice('Lead creado. Ya puedes registrar su seguimiento o preparar una cotización.')}}/>}
  </section>;
}

type ArchiveRow={client:CrmClient;date:string;project?:ArchivedProject};
function AbandonedClients({rows,busy,onRestore}:{rows:ArchiveRow[];busy:boolean;onRestore:(row:ArchiveRow)=>Promise<void>}){
 const [term,setTerm]=useState('');
 const clean=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s/g,'');
 const matches=rows.filter(({client:c,project})=>clean([project?.folio,c.details.name,c.details.phone,c.details.email,clientRef(c.crm_number),c.owner?.full_name].join(' ')).includes(clean(term)))
  .sort((a,b)=>b.date.localeCompare(a.date));
 return <section className="crm-abandoned" aria-label="Fichas abandonadas">
  <header><div><h3>Abandonados</h3><p>Reactiva una ficha o un proyecto para devolverlo a su etapa anterior.</p></div>
   <label className="crm-search"><Search size={17}/><input type="search" aria-label="Buscar en abandonados" placeholder="Nombre, teléfono o folio" value={term} onChange={e=>setTerm(e.target.value)}/></label>
  </header>
  {!matches.length&&<p className="crm-empty">{busy?'Actualizando…':term?'No hay coincidencias.':'No hay fichas abandonadas en esta cartera.'}</p>}
  {matches.map(({client:c,project,date})=><article key={project?.id??c.id}>
   <div><strong>{c.details.name}</strong>
    <small>{project?project.folio+' · '+crmStages[project.stage]+' · '+(project.revisions===1?'1 versión':project.revisions+' versiones'):'Ficha completa'}</small>
    <small>{[clientRef(c.crm_number),c.details.commune,c.details.phone].filter(Boolean).join(' · ')}</small></div>
   <CrmOwnerBadge client={c}/>
   <span>{date&&'Desde el '+new Date(date).toLocaleDateString('es-CL',{timeZone:'America/Santiago'})}</span>
   <Button variant="outline" disabled={busy} aria-label={project?'Reactivar proyecto '+project.folio:'Reactivar a '+c.details.name} onClick={()=>void onRestore({client:c,project,date})}><RotateCcw size={15}/>Reactivar</Button>
  </article>)}
 </section>;
}

function DeleteLead({entry,currentUserId,onClose,onConfirm}:{entry:CrmEntry;currentUserId:string;onClose:()=>void;onConfirm:(entry:CrmEntry)=>Promise<void>}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(){setBusy(true);setError('');try{await onConfirm(entry)}catch(e){setError((e as Error).message);setBusy(false)}}
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose()}}><DialogContent className="crm-dialog" onOpenAutoFocus={event=>{event.preventDefault();const cancel=document.getElementById('crm-delete-cancel');cancel?.focus()}}><DialogHeader><DialogTitle>{entry.kind==='project'?'¿Abandonar este proyecto?':'¿Marcar como abandonado?'}</DialogTitle><DialogDescription>{entry.kind==='project'?<>
   <strong>{entry.folio} · {entry.client.details.name}</strong> saldrá del pipeline junto con {entry.revisions===1?'su cotización':'sus '+entry.revisions+' versiones'}. Se pausarán sus recordatorios. El cliente y sus otros proyectos seguirán disponibles. Si lo reactivas, volverá a «{crmStages[entry.stage]}».
  </>:<><strong>{entry.client.details.name}</strong> ({clientRef(entry.client.crm_number)}) saldrá de la cartera activa y dejará de generar recordatorios. Se conservarán su etapa, notas, conversaciones y documentos. Puedes reactivar la ficha desde Abandonados.</>}</DialogDescription></DialogHeader><CrmOwnershipNotice client={entry.client} currentUserId={currentUserId}/>{error&&<p role="alert" className="crm-error">{error}</p>}<div className="crm-actions"><Button id="crm-delete-cancel" variant="outline" disabled={busy} onClick={onClose}>Cancelar</Button><Button variant="destructive" className="crm-confirm-delete" disabled={busy} onClick={()=>void submit()}><Archive size={16}/>{busy?'Guardando…':'Marcar como abandonado'}</Button></div></DialogContent></Dialog>;
}

function CloseOpportunity({entry,stage,onClose,onSave,currentUserId}:{currentUserId:string;entry:CrmEntry;stage:'accepted'|'rejected';onClose:()=>void;onSave:(entry:CrmEntry,stage:CrmStage,date:string|null,closing?:ClosingFields)=>Promise<void>}){
 const [reason,setReason]=useState(entry.lostReason??''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(){setBusy(true);setError('');try{await onSave(entry,stage,null,{expected_close:entry.expectedClose??null,lost_reason:stage==='rejected'?reason.trim()||null:entry.lostReason??null});onClose()}catch(e){setError((e as Error).message);setBusy(false)}}
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose()}}><DialogContent className="crm-dialog"><DialogHeader><DialogTitle>{stage==='accepted'?'Marcar oportunidad como ganada':'Cerrar oportunidad como perdida'}</DialogTitle><DialogDescription>{entry.client.details.name} · {entry.folio??'Lead sin cotización'}. Se cerrará el seguimiento pendiente de esta oportunidad. Sus tareas se mantienen en la agenda para revisarlas.</DialogDescription></DialogHeader><CrmOwnershipNotice client={entry.client} currentUserId={currentUserId}/><form className="crm-form" onSubmit={e=>{e.preventDefault();void submit()}}>{stage==='rejected'&&<label>Motivo de pérdida<textarea value={reason} onChange={e=>setReason(e.target.value)} maxLength={500} disabled={busy} rows={3} placeholder="Presupuesto, factibilidad, proyecto postergado…"/></label>}<p className="crm-field-help">Esta acción registra el resultado comercial; no confirma pagos ni envía mensajes.</p>{error&&<p role="alert" className="crm-error">{error}</p>}<div className="crm-actions"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancelar</Button><Button type="submit" disabled={busy}>{busy?'Guardando…':'Confirmar cierre'}</Button></div></form></DialogContent></Dialog>;
}

function NewLead({source,onClose,onCreated}:{source:CrmSource;onClose:()=>void;onCreated:()=>Promise<void>}){
  const [details,setDetails]=useState(newQuote().customer),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(){
    const parsed=quoteSchema.shape.customer.safeParse(details);
    if(!parsed.success||!details.name.trim()){setError('Completa el nombre y revisa el correo electrónico.');return}
    setBusy(true);setError('');try{await source.create(parsed.data);await onCreated()}catch(e){setError((e as Error).message);setBusy(false)}
  }
  return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose()}}><DialogContent className="crm-dialog"><DialogHeader><DialogTitle>Nuevo lead</DialogTitle><DialogDescription>Registra el contacto ahora y completa el proyecto cuando esté listo para cotizar.</DialogDescription></DialogHeader><form onSubmit={e=>{e.preventDefault();void submit()}}><fieldset disabled={busy} className="crm-form">{(['name','email','phone','commune'] as const).map(field=><label key={field}>{({name:'Nombre del contacto',email:'Correo electrónico',phone:'Teléfono',commune:'Comuna'})[field]}<input autoFocus={field==='name'} required={field==='name'} type={field==='email'?'email':field==='phone'?'tel':'text'} maxLength={field==='name'?150:field==='email'?254:field==='phone'?40:100} value={details[field]} onChange={e=>setDetails({...details,[field]:e.target.value})}/></label>)}{error&&<p role="alert" className="crm-error">{error}</p>}<div className="crm-actions"><Button variant="outline" type="button" onClick={onClose}>Cancelar</Button><Button type="submit">{busy?'Guardando…':'Crear lead'}</Button></div></fieldset></form></DialogContent></Dialog>;
}
