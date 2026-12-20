"use client";
import {useEffect} from 'react';
import Image from 'next/image';
import {FileText,Package,History,Settings,ClipboardList,ChevronRight,X,Users,ChartNoAxesCombined,BookOpen,Kanban,Truck} from 'lucide-react';
import {TabsList,TabsTrigger} from '@/components/ui/tabs';
import {Sidebar,SidebarHeader,SidebarContent,SidebarTrigger,SidebarMenu,SidebarMenuItem,SidebarMenuButton,useSidebar} from '@/components/ui/sidebar';
import {SlimScroll} from './slim-scroll';
import './navigation.css';

export function AppNavigation({tab,isAdmin=true,usesSupabase=false,preview=false}:{tab:string;isAdmin?:boolean;usesSupabase?:boolean;preview?:boolean}){
 const {setOpenMobile,isMobile}=useSidebar();
 useEffect(()=>setOpenMobile(false),[tab,setOpenMobile]);
 const groups=[
  {id:'commercial',name:'Cotizador',description:'Proyectos y clientes',items:[
   {id:'quote',name:'Cotizador',icon:FileText},
   {id:'history',name:'Cotizaciones',icon:History},
   ...(usesSupabase?[{id:'crm',name:'CRM comercial',icon:Kanban},{id:'logistics',name:'Logística CRM',icon:Truck},{id:'clients',name:'Clientes',icon:Users}]:[]),
  ]},
  {id:'company',name:'Empresa',description:'Gestión interna',items:[
   ...(usesSupabase&&isAdmin?[{id:'dashboard',name:'Resumen de gestión',icon:ChartNoAxesCombined}]:[]),
   ...(isAdmin?[{id:'catalog',name:'Equipos y precios',icon:Package},{id:'settings',name:'Datos de empresa',icon:Settings}]:[]),
   ...(usesSupabase&&isAdmin?[{id:'members',name:'Usuarios',icon:Users},{id:'activity',name:'Actividad',icon:ClipboardList}]:[]),
   {id:'pending',name:'Documentación',icon:ClipboardList},
  ]},
  {id:'help',name:'Ayuda',description:'Aprende a usar la plataforma',items:[{id:'guide',name:'Manual de uso',icon:BookOpen}]},
 ];
 return <Sidebar className="app-sidebar grouped-navigation screen-only" collapsible="offcanvas">
  <SidebarHeader className="nav-brand">
   {!isMobile&&<SidebarTrigger className="nav-collapse" onClick={()=>requestAnimationFrame(()=>document.getElementById("workspace-menu-toggle")?.focus())}/> }
   {isMobile&&<button type="button" className="nav-close" aria-label="Cerrar navegación" onClick={()=>setOpenMobile(false)}><X size={20}/></button>}
   <Image src="/proposal/logo-transparent-v2.png" alt="Solvex Solar" width={140} height={90} unoptimized/>
   <span>Plataforma comercial</span>
  </SidebarHeader>
  <SidebarContent className="nav-shell">
   <SlimScroll className="nav-content" variant="navigation" label="Menú lateral">
   <TabsList className="side-tabs grouped-tabs" aria-label="Navegación principal">
    {groups.map(group=>({...group,items:group.items.filter(item=>!preview||['quote','crm','logistics','guide'].includes(item.id))})).filter(group=>group.items.length>0).map(group=><div className="nav-section" key={group.id} role="group" aria-labelledby={`nav-${group.id}`}>
     <div className="nav-section-heading"><h2 id={`nav-${group.id}`}>{group.name}</h2><p>{group.description}</p></div>
     <SidebarMenu>{group.items.map(({id,name,icon:Icon})=><SidebarMenuItem key={id}>
      <SidebarMenuButton asChild isActive={tab===id}><TabsTrigger value={id} onClick={()=>{if(tab===id)setOpenMobile(false)}}><Icon/><span>{name}</span>{tab===id&&<ChevronRight className="nav-arrow"/>}</TabsTrigger></SidebarMenuButton>
     </SidebarMenuItem>)}</SidebarMenu>
    </div>)}
   </TabsList>
   </SlimScroll>
  </SidebarContent>
 </Sidebar>
}

