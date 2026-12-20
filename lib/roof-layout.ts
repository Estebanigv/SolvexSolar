export type Layout={x:number;y:number;width:number;columns:number;angle:number;tilt:number};
export const initialLayout=(count:number):Layout=>({x:50,y:45,width:44,columns:Math.ceil(Math.sqrt(count*2)),angle:0,tilt:55});

export function fitLayout(count:number,w:number,h:number){
 const layout=initialLayout(count);
 const rows=Math.ceil(count/layout.columns);
 const available=80*h*layout.columns/(rows*w*1.9*layout.tilt/100);
 return {...layout,width:Math.max(1,Math.min(layout.width,Math.floor(available)))};
}

export function panelRects(count:number,layout:Layout,w:number,h:number){
 const {columns,width,x,y,angle,tilt}=layout;
 const rows=Math.ceil(count/columns);
 const pitch=w*width/100/columns,depth=pitch*1.9*tilt/100;
 const rad=angle*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
 return Array.from({length:count},(_,index)=>{
  const row=Math.floor(index/columns),col=index%columns;
  const dx=(col-(Math.min(columns,count-row*columns)-1)/2)*pitch,dy=(row-(rows-1)/2)*depth;
  const cx=w*x/100+dx*cos-dy*sin,cy=h*y/100+dx*sin+dy*cos;
  const halfX=(Math.abs(pitch*cos)+Math.abs(depth*sin))/2,halfY=(Math.abs(pitch*sin)+Math.abs(depth*cos))/2;
  return {cx,cy,rad,width:pitch*.97,height:depth*.97,inside:cx>=halfX&&cy>=halfY&&cx<=w-halfX&&cy<=h-halfY};
 });
}
