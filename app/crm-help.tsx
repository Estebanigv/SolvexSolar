'use client';

import {useLayoutEffect,useRef,useState,type PointerEvent,type ReactNode} from 'react';
import {CircleHelp,ChevronDown,Search,ArrowRight} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {WAIT_DAYS,STALE_DAYS} from '@/lib/crm-pipeline';

type Topic={question:string;steps:string[];admin?:boolean};
const guide:Record<string,Topic[]>={
 opportunities:[
  {question:'¿Cómo empiezo a trabajar con un cliente?',steps:[
   'Busca su nombre o teléfono para ver si ya tiene una ficha.',
   'Si es nuevo, pulsa «Nuevo lead». Un lead es una persona interesada en una propuesta solar.',
   'Abre la tarjeta del cliente para revisar sus datos, cotizar o registrar el próximo contacto.'
  ]},
  {question:'¿Cómo cambio la etapa o agendo una llamada?',steps:[
   'En la tarjeta, pulsa «Acciones» y elige «Etapa y próximo contacto».',
   'Selecciona la etapa que corresponda. Para agendar, elige una fecha o pulsa «Mañana».',
   'Pulsa «Guardar cambios». Si la oportunidad está ganada o perdida, revisa el cierre antes de confirmar. Cambiar la etapa no envía mensajes.'
  ]},
  {question:'¿Qué significan los colores y las alertas?',steps:[
   'La línea de cada columna identifica la etapa de venta. En «Leyenda de colores» puedes verlas todas.',
   'El punto de cada tarjeta indica los días sin gestión. Verde va de 0 a '+(WAIT_DAYS-1)+' días, amarillo de '+WAIT_DAYS+' a '+(STALE_DAYS-1)+' y rojo desde '+STALE_DAYS+'. El gris indica que se cerró la oportunidad.',
   'Pulsa «Rojo» para ver esos casos o «Hoy y vencidos» para ver los contactos que ya debes hacer.'
  ]},
  {question:'¿Cómo combino la vista de cartera y el semáforo?',steps:[
   'En «Vista» elige qué oportunidades quieres revisar, por ejemplo «Requiere atención».',
   'En «Semáforo» pulsa «Rojo» para ver solo las oportunidades de esa vista que llevan más tiempo sin gestión. La marca indica el color elegido.',
   'Pulsa «Todos los colores» para quitar solo el filtro de color. Para volver a la vista inicial, pulsa «Limpiar filtros».'
  ]},
  {question:'¿Cómo veo las demás etapas o recupero una tarjeta que no encuentro?',steps:[
   'Usa «Ir a etapa» o las flechas para recorrer las columnas. En el celular, toca el nombre de la etapa entre las flechas.',
   'Pulsa «Limpiar filtros» si aparece. Revisa también el responsable seleccionado, si tienes acceso a varias carteras.',
   'Cambia a «Lista» para ver juntas las oportunidades que coinciden con tu búsqueda.'
  ]},
  {question:'¿Cómo preparo otra cotización para el mismo cliente?',steps:[
   'Abre su ficha y usa el botón para cotizar. Si tienes un borrador en curso, vuelve al cotizador y guárdalo primero.',
   'Prepara y guarda la propuesta. En «Seguimiento» puedes consultar los proyectos del cliente.',
   'Si envías la propuesta por otro medio, registra el envío en la ficha para que el equipo pueda darle seguimiento.'
  ]},
  {question:'¿Cómo dejo una nota o reviso WhatsApp?',steps:[
   'En «Acciones» elige «Agregar nota» para anotar acuerdos. Guarda la nota para que el equipo pueda leerla.',
   'Selecciona «Ver conversación» para consultar los mensajes y archivos disponibles. El ícono de WhatsApp abre la aplicación para escribir al cliente.'
  ]},
  {question:'¿Para qué sirve la vista compacta?',steps:[
   'Oculta el resumen y la navegación para dejar más espacio a las tarjetas.',
   'Vuelve a pulsar el botón de las flechas diagonales para recuperar los accesos.'
  ]},
  {admin:true,question:'¿Cómo retiro o recupero una oportunidad abandonada?',steps:[
   'En «Acciones» elige «Marcar como abandonado» y revisa qué ficha o proyecto vas a retirar antes de confirmar.',
   'Para recuperarlo, abre «Abandonados» y reactívalo. Si estás en vista compacta, expándela primero.'
  ]}
 ],
 intake:[{question:'¿Cómo reviso una solicitud nueva de la web?',steps:[
  'Abre la solicitud y compara los datos de contacto con las fichas existentes.',
  'Si puedes resolverla y el cliente ya existe, elige «Vincular con cliente actual». Si es nuevo, usa «Crear lead y asignar».',
  'Si el teléfono o los documentos no coinciden, deja el caso pendiente hasta confirmar la identidad.'
 ]}],
 reviews:[{question:'¿Qué reviso antes de confirmar una cotización?',steps:[
  'Busca al cliente y abre la cotización pendiente. Lee el motivo de la revisión.',
  'Compara el folio y la fecha con los mensajes y documentos disponibles.',
  'Registra la conclusión solo cuando tengas evidencia suficiente. Si quedan dudas, deja la revisión pendiente.'
 ]}],
 conversations:[{question:'¿Dónde encuentro mensajes, audios, fotos y documentos?',steps:[
  'Busca al cliente y abre su conversación para consultar el historial disponible.',
  'Pulsa el audio para reproducirlo o abre el archivo adjunto. Si la vista previa falla, prueba a descargarlo.',
  'El historial es de consulta. Usa «Abrir WhatsApp» cuando esté disponible para responder desde WhatsApp.'
 ]}],
 tasks:[{question:'¿Cómo creo y completo una tarea?',steps:[
  'Pulsa «Nueva tarea» y selecciona el cliente.',
  'Escribe qué debes hacer, define la fecha de vencimiento y guarda la tarea.',
  'Busca las tareas pendientes por fecha. Al terminar, pulsa «Completar». Si te equivocaste, puedes usar «Reabrir».'
 ]}],
 contacts:[{question:'¿Cómo busco una ficha o cambio el responsable?',steps:[
  'Busca por nombre, correo o comuna y pulsa el nombre para abrir la ficha.',
  'Despliega «Responsable y ficha comercial». Si tienes permiso de reasignación, elige al integrante del equipo y revisa el cambio antes de confirmarlo.'
 ]}],
 logistics:[{question:'¿Cómo planifico una visita o instalación?',steps:[
  'Busca una oportunidad en visita técnica o ganada y abre su planificación.',
  'Registra la fecha de aprobación y la instalación prevista para ver el plazo.',
  'Indica las direcciones de salida y llegada, calcula el viaje y guarda la planificación.'
 ]}]
};

function HelpTopics({children}:{children:ReactNode}){
 const viewport=useRef<HTMLDivElement>(null);
 const thumb=useRef<HTMLDivElement>(null);
 const grabOffset=useRef(0);

 useLayoutEffect(()=>{
  const list=viewport.current!,handle=thumb.current!;
  function sync(){
   const limit=list.scrollHeight-list.clientHeight;
   handle.hidden=limit<=0;
   if(limit<=0)return;
   const progress=Math.min(1,Math.max(0,list.scrollTop/limit));
   handle.style.transform='translateY('+progress*(list.clientHeight-handle.offsetHeight)+'px)';
  }
  const observer=new ResizeObserver(sync);
  observer.observe(list);
  observer.observe(list.firstElementChild!);
  list.addEventListener('scroll',sync);
  sync();
  return ()=>{observer.disconnect();list.removeEventListener('scroll',sync)};
 },[]);

 function drag(event:PointerEvent<HTMLDivElement>){
  const handle=event.currentTarget,list=viewport.current!;
  if(!handle.hasPointerCapture(event.pointerId))return;
  const travel=list.clientHeight-handle.offsetHeight;
  if(travel<=0)return;
  const top=event.clientY-list.getBoundingClientRect().top-grabOffset.current;
  list.scrollTop=top/travel*(list.scrollHeight-list.clientHeight);
 }
 return <div className="help-scroll">
  <div ref={viewport} className="help-topics" role="region" aria-label="Preguntas de ayuda" tabIndex={0}>
   <div>{children}</div>
  </div>
  <div ref={thumb} className="help-thumb" aria-hidden="true" hidden
   onPointerDown={event=>{
    if(event.button!==0||!event.isPrimary)return;
    grabOffset.current=event.clientY-event.currentTarget.getBoundingClientRect().top;
    event.currentTarget.setPointerCapture(event.pointerId);
   }}
   onPointerMove={drag}
   onWheel={event=>{viewport.current!.scrollTop+=event.deltaY}}
  />
 </div>
}

function normalize(text:string){
 return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
}

export function CrmHelp<T extends string>({area,sections,canArchive,onNavigate}:{
 area:T;sections:ReadonlyArray<readonly [T,string]>;canArchive:boolean;onNavigate:(id:T)=>void
}){
 const [open,setOpen]=useState(false);
 const [search,setSearch]=useState('');
 const terms=normalize(search).split(/\s+/).filter(Boolean);
 const topics=sections.flatMap(([id,label])=>(guide[id]??[])
  .filter(topic=>!topic.admin||canArchive)
  .map(topic=>({...topic,id,label})))
  .sort((a,b)=>Number(b.id===area)-Number(a.id===area))
  .filter(topic=>terms.every(term=>normalize([topic.label,topic.question,...topic.steps].join(' ')).includes(term)));
 return <>
  <button className="crm-help-button" type="button" onClick={()=>{setSearch('');setOpen(true)}}><CircleHelp size={18}/>Ayuda</button>
  <Dialog open={open} onOpenChange={setOpen}>
   <DialogContent className="crm-help-dialog">
    <DialogHeader>
     <DialogTitle>¿Qué quieres hacer?</DialogTitle>
     <DialogDescription>Estás en {sections.find(([id])=>id===area)?.[1]}. Elige una pregunta para ver los pasos.</DialogDescription>
    </DialogHeader>
    <label><Search size={19}/><input type="search" aria-label="Buscar en la ayuda" placeholder="Buscar en la ayuda" value={search} onChange={event=>setSearch(event.target.value)}/></label>
    <HelpTopics key={search}>
     {topics.map(({id,label,question,steps})=><details key={question}>
      <summary><span><small>{label}</small>{question}</span><ChevronDown size={18}/></summary>
      <ol>{steps.map(step=><li key={step}>{step}</li>)}</ol>
      {id!==area&&<button onClick={()=>{setOpen(false);onNavigate(id)}}>Ir a {label}<ArrowRight size={16}/></button>}
     </details>)}
     {!topics.length&&<p role="status">No encontramos ese tema. Prueba con «etapa», «tarea» o «contacto».</p>}
    </HelpTopics>
   </DialogContent>
  </Dialog>
 </>
}
