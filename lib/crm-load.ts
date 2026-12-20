export const progressType='application/x-ndjson';
export const portfolioSteps=['Verificando acceso','Cargando clientes y cotizaciones','Reuniendo datos comerciales','Consultando seguimientos','Preparando la cartera','Cartera lista'];
export type ProgressUpdate=(done:number)=>void;

// The JSON endpoint remains available to older clients. Only step numbers
// travel ahead of the final, permission-filtered result.
export function portfolioStream(run:(update:ProgressUpdate)=>Promise<Response>,headers:HeadersInit){
 const encoder=new TextEncoder();
 let cancelled=false;
 const stream=new ReadableStream<Uint8Array>({
  async start(controller){
   function write(data:unknown){
    if(!cancelled)controller.enqueue(encoder.encode(JSON.stringify(data)+'\n'));
   }
   try{
    const response=await run(step=>write({step}));
    if(cancelled)return;
    const value=await response.json() as {error?:string};
    if(response.ok)write({result:value});
    else write({error:value.error||'No se pudo cargar la cartera.'});
   }catch{
    write({error:'No se pudo completar la carga. Inténtalo nuevamente.'});
   }finally{
    if(!cancelled){cancelled=true;controller.close()}
   }
  },
  cancel(){cancelled=true}
 });
 const responseHeaders=new Headers(headers);
 responseHeaders.set('Content-Type',progressType+'; charset=utf-8');
 responseHeaders.set('Vary','Accept');
 return new Response(stream,{headers:responseHeaders});
}

export async function loadPortfolio<T>(update?:ProgressUpdate,signal?:AbortSignal):Promise<T>{
 const response=await fetch('/api/crm',{cache:'no-store',headers:{Accept:progressType},signal});
 if(!response.ok||!response.body||!response.headers.get('content-type')?.includes(progressType)){
  const value=await response.json() as T&{error?:string};
  if(!response.ok)throw Error(value.error||'No se pudo cargar la cartera.');
  return value;
 }
 const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
 let pending='';
 try{
  for(;;){
   const chunk=await reader.read();
   if(chunk.done)throw Error('La carga se interrumpió. Actualiza la cartera.');
   pending+=chunk.value;
   let end:number;
   while((end=pending.indexOf('\n'))!==-1){
    const event=JSON.parse(pending.slice(0,end));
    pending=pending.slice(end+1);
    if(event.error)throw Error(event.error);
    if(event.result)return event.result;
    if(Number.isInteger(event.step)&&event.step>0&&event.step<portfolioSteps.length-1)update?.(event.step);
   }
  }
 }finally{void reader.cancel().catch(()=>{})}
}
