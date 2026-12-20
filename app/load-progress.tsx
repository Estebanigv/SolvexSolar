import './load-progress.css';

export function LoadProgress({label,done,total,compact=false}:{
 label:string;done:number;total:number;compact?:boolean
}){
 const value=Math.min(total,Math.max(0,done));
 const percent=Math.round(value/total*100);
 return <div className="load-progress" data-compact={compact}>
  <div className="load-progress-info">
   <span>{label}</span>
   <span className="load-progress-count"><b>{percent} %</b> · {value} de {total} pasos</span>
  </div>
  <div className="load-progress-track" role="progressbar" aria-label={label} aria-valuemin={0}
   aria-valuenow={value} aria-valuemax={total} aria-valuetext={percent+' % · '+value+' de '+total+' pasos'}>
   <div style={{width:percent+'%'}}/>
  </div>
 </div>
}
