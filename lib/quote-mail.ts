import {z} from 'zod';
import {assignedAdviser} from './commercial';
import {isIssued} from './quote-issuance';
import {money,systemNames,type SavedQuote} from './quote';

export const sender='contacto@solvexsolar.cl';
export const responseInput=z.object({
 token:z.string().regex(/^[a-f0-9]{64}$/),
 action:z.enum(['lookup','accepted','declined']),
 comment:z.string().trim().max(500).optional()
}).strict();
export type MailInfo={folio:string;expires:string;total:number;partial:boolean;decision:'accepted'|'declined'|null;previous?:string|null;sentAt?:string|null};
export type MailPreview={html:string;subject:string;recipient:string;previous:string|null;sentAt:string|null};
export function recipient(q:SavedQuote,trial=false){
 if(!isIssued(q)||((q.isTest||q.input.isTest)&&!(trial&&q.isTest&&q.input.isTest)))return null;
 const parsed=z.string().email().max(254).safeParse(q.input.customer.email?.trim());
 return parsed.success?parsed.data:null;
}
const escapeHtml=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
export function quoteMessage(q:SavedQuote,expires:string,token?:string,now=new Date()){
 const url='https://cotizador.solvexsolar.cl/responder#';
 const accept=token?url+token+'.aceptar':'#',decline=token?url+token+'.rechazar':'#';
 const subject=(q.isTest?'[PRUEBA] ':'')+'Cotización solar '+q.folio+' · Solvex Solar';
 const hour=Number(new Intl.DateTimeFormat('es-CL',{hour:'2-digit',hourCycle:'h23',timeZone:'America/Santiago'}).format(now));
 const greeting=(hour<12?'Buenos días':'Buenas tardes')+', '+q.input.customer.name.trim()+'.';
 const adviser=assignedAdviser(q.input,q.settings)?.name;
 const sign=adviser?adviser+' · Solvex Solar':'Equipo Solvex Solar';
 const system=[systemNames[q.input.system],q.calculation.kwp>0?q.calculation.kwp.toLocaleString('es-CL',{maximumFractionDigits:3})+' kWp':''].filter(Boolean).join(' · ');
 const price=money(q.calculation.total);
 const label=!q.calculation.complete?'Monto parcial':q.calculation.tax===null||q.settings.taxMode==='pending'?'Monto con IVA por confirmar':'Total de la propuesta';
 const validity='Vigente hasta el '+expires.split('-').reverse().join('/');
 const intro='Adjuntamos la cotización en PDF con el detalle de tu instalación solar.';
 const note=q.isTest?'Simulación sin valor comercial. Confirma tu elección para probar el registro en el CRM.':'Confirma tu elección en Solvex. Tu ejecutivo revisará la respuesta y se pondrá en contacto contigo.';
 const text=[subject,greeting,intro,system,label+' '+price,validity,'Aceptar propuesta '+accept,'Rechazar propuesta '+decline,note,'Saludos cordiales,',sign,sender].join('\n\n');
 const html=`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
 <body style="margin:0;background:#eef4f4;color:#103b47;font:16px/1.55 Arial,sans-serif">
 <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:auto;background:white">
 <tr><td style="background:#083440;padding:21px 6%;color:white;border-bottom:4px solid #bfdf63"><b style="letter-spacing:3px;font-size:20px">SOLVEX <span style="color:#c5e574">SOLAR</span></b></td></tr>
 <tr><td style="padding:24px 6%;overflow-wrap:anywhere">
 <div style="color:#146957;font-size:14px;font-weight:bold">${escapeHtml(q.folio)}</div>
 <h1 style="font-size:26px;line-height:1.2;margin:6px 0 22px">Tu propuesta solar</h1>
 ${escapeHtml(greeting)}<p style="margin:6px 0 20px">${intro}</p>
 <div style="padding:18px;background:#edf6f2;border-radius:12px">
 <b>${escapeHtml(system)}</b><div style="font-size:14px;margin-top:12px">${label}</div>
 <strong style="font-size:27px">${escapeHtml(price)}</strong><div style="font-size:14px">${validity}</div></div>
 <p style="margin:20px 0 12px"><b>¿Qué te parece la propuesta?</b></p>
 <a href="${accept}" style="display:inline-block;background:#086553;color:white;border:1px solid #086553;padding:12px 16px;text-decoration:none;font-weight:bold;border-radius:8px;margin:0 8px 8px 0">Aceptar propuesta</a>
 <a href="${decline}" style="display:inline-block;color:#174354;background:white;border:1px solid #9cb3b9;padding:12px 16px;text-decoration:none;font-weight:bold;border-radius:8px;margin-bottom:8px">Rechazar propuesta</a>
 <div style="color:#48646c;font-size:14px">${note} Este enlace es personal.</div>
 <p style="margin:24px 0 0">Saludos cordiales,<br><b>${escapeHtml(sign)}</b><br><a style="color:#086553" href="mailto:${sender}">${sender}</a></p>
 </td></tr></table></body></html>`;
 return {subject,text,html};
}
