import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import type {SavedQuote} from './quote';

export async function appendMontage(pdf:PDFDocument,q:SavedQuote,bytes:Uint8Array){
 const photo=await pdf.embedJpg(bytes);
 const font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const page=pdf.addPage([842,595]);
 const navy=rgb(.03,.2,.25),teal=rgb(.02,.4,.33),muted=rgb(.27,.4,.45);
 page.drawRectangle({x:0,y:522,width:842,height:73,color:navy});
 page.drawRectangle({x:0,y:519,width:842,height:3,color:rgb(.74,.87,.36)});
 page.drawText('SOLVEX  SOLAR',{x:38,y:550,font:bold,size:17,color:rgb(1,1,1)});
 page.drawText(q.folio,{x:804-bold.widthOfTextAtSize(q.folio,13),y:551,font:bold,size:13,color:rgb(.83,.93,.86)});
 page.drawText('Distribución propuesta de los paneles',{x:38,y:474,font:bold,size:23,color:navy});
 const n=q.calculation.panels;
 const meta=n+(n===1?' panel':' paneles')+'  /  '+q.calculation.kwp.toLocaleString('es-CL',{maximumFractionDigits:3})+' kWp';
 page.drawText(meta,{x:804-bold.widthOfTextAtSize(meta,15),y:477,font:bold,size:15,color:teal});
 page.drawRectangle({x:38,y:86,width:766,height:365,color:rgb(.94,.96,.96)});
 const {width,height}=photo.scaleToFit(766,365);
 page.drawImage(photo,{x:(842-width)/2,y:86+(365-height)/2,width,height});
 page.drawText('Anexo · '+pdf.getPageCount(),{x:740,y:56,font,size:10,color:muted});
 page.drawText('Fotomontaje referencial',{x:38,y:56,font:bold,size:13,color:teal});
 page.drawText('La ubicación y las condiciones de instalación se confirman en terreno. Esta imagen no sustituye el plano técnico.',{x:38,y:35,font,size:11,color:muted});
}
