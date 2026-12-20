'use client';
import {useLayoutEffect,useRef,type PointerEvent,type ReactNode} from 'react';
import './slim-scroll.css';

export function SlimScroll({children,label,className,variant,tabIndex=0}:{
 children:ReactNode;label:string;className:string;variant:'help'|'stage'|'navigation'|'inbox';tabIndex?:number
}){
 const viewport=useRef<HTMLDivElement>(null);
 const thumb=useRef<HTMLDivElement>(null);
 const grabOffset=useRef(0);

 useLayoutEffect(()=>{
  const list=viewport.current!,handle=thumb.current!;
  function sync(){
   const limit=list.scrollHeight-list.clientHeight;
   handle.hidden=limit<=0||list.clientHeight===0;
   if(handle.hidden)return;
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
 return <div className="slim-scroll" data-scroll={variant}>
  <div ref={viewport} className={className+" slim-viewport"} role="region" aria-label={label} tabIndex={tabIndex}>
   <div className="slim-items">{children}</div>
  </div>
  <div ref={thumb} className="slim-thumb" aria-hidden="true" hidden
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
