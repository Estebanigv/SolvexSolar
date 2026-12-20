import {z} from 'zod';
import {assignedAdviser,customerDocumentSettings,paymentBreakdown} from './commercial';
import {proposalLines} from './proposal-document';
import {isIssued} from './quote-issuance';
import {money,systemNames,type SavedQuote} from './quote';

export const sender='contacto@solvexsolar.cl';
export const responseInput=z.object({
 token:z.string().regex(/^[a-f0-9]{64}$/),
 action:z.enum(['lookup','accepted','declined']),
 comment:z.string().trim().max(500).optional()
}).strict();
export type MailInfo={folio:string;expires:string;total:number;partial:boolean;decision:'accepted'|'declined'|null;previous?:string|null;sentAt?:string|null};
export type MailPreview={html:string;montageRevision?:string|null;montageAvailable?:boolean;subject:string;recipient:string;previous:string|null;sentAt:string|null};
export function recipient(q:SavedQuote,trial=false){
 if(!isIssued(q)||((q.isTest||q.input.isTest)&&!(trial&&q.isTest&&q.input.isTest)))return null;
 const parsed=z.string().email().max(254).safeParse(q.input.customer.email?.trim());
 return parsed.success?parsed.data:null;
}
const escapeHtml=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
export const montageCid='montaje@solvexsolar.cl';
export function quoteMessage(q:SavedQuote,expires:string,token?:string,now=new Date(),withMontage=false){
 const url='https://cotizador.solvexsolar.cl/responder#';
 const accept=token?url+token+'.aceptar':'#',decline=token?url+token+'.rechazar':'#';
 const subject=(q.isTest?'[PRUEBA] ':'')+'Cotización solar '+q.folio+' · Solvex Solar';
 const hour=Number(new Intl.DateTimeFormat('es-CL',{hour:'2-digit',hourCycle:'h23',timeZone:'America/Santiago'}).format(now));
 const greeting=(hour<12?'Buenos días':'Buenas tardes')+', '+q.input.customer.name.trim()+'.';
 const adviser=assignedAdviser(q.input,q.settings)?.name;
 const sign=adviser?adviser+' · Solvex Solar':'Equipo Solvex Solar';
 const settings=customerDocumentSettings(q.input,q.settings);
 const system=systemNames[q.input.system]||q.input.system;
 const {panels,kwp,complete,tax,total}=q.calculation;
 const metrics=[panels>0?panels+(panels===1?' panel solar':' paneles solares'):'',kwp>0?kwp.toLocaleString('es-CL',{maximumFractionDigits:3})+' kWp':'',system].filter(Boolean);
 const items=proposalLines(q).filter(l=>l.qty>0).map(l=>{
  const qty=l.qty.toLocaleString('es-CL',{maximumFractionDigits:3});
  return {qty:l.unit==='metro'?qty+' m':qty,name:l.name};
 });
 const payment=q.input.payment?.trim();
 const stages=paymentBreakdown(total,settings).map(p=>p.percent+' % · '+p.label);
 const price=money(total);
 const label=!complete?'Monto parcial':tax===null||settings.taxMode==='pending'?'Monto con IVA por confirmar':'Total de la propuesta';
 const validity='Vigente hasta el '+expires.split('-').reverse().join('/');
 const intro='Preparamos esta propuesta para tu instalación solar. En el PDF adjunto encontrarás el detalle técnico y las condiciones del proyecto.';
 const check=q.input.proposalType==='preliminary'?'La visita técnica permitirá confirmar los equipos y su instalación.':'';
 const caption='Distribución referencial de los paneles. La ubicación definitiva se confirma en terreno.';
 const note=q.isTest?'Simulación sin valor comercial. Confirma tu elección para probar el registro en el CRM.':'Confirma tu elección en Solvex. Tu ejecutivo revisará la respuesta y se pondrá en contacto contigo.';
 const text=[subject,greeting,intro,metrics.join(' · '),withMontage?caption:'',
  items.length?'Qué incluye tu proyecto\n'+items.map(l=>l.qty+' × '+l.name).join('\n'):'',check,
  payment||stages.length?['Forma de pago',payment,...stages].filter(Boolean).join('\n'):'',
  label+' '+price+' · '+validity,'Aceptar propuesta '+accept,'Rechazar propuesta '+decline,note,'Saludos cordiales,',sign,sender].filter(Boolean).join('\n\n');
 const heading=(title:string)=>`<h2 style="font-size:19px;line-height:1.3;color:#093643;margin:24px 0 10px">${title}</h2>`;
 const html=`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
 <body style="margin:0;background:#edf3f4;color:#183f48;font:16px/1.5 Arial,sans-serif">
 <div style="display:none;max-height:0;overflow:hidden">Conoce los equipos, la instalación y las condiciones de tu propuesta solar. El PDF va adjunto.</div>
 <table role="presentation" width="100%" cellspacing="0" cellpadding="0" align="center" style="max-width:620px;margin:auto;background:white">
 <tr><td style="background:#083440;padding:20px 6%;color:white;border-bottom:4px solid #bfdf63">
 <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
 <td style="letter-spacing:2px;font-size:18px;color:#fff;font-weight:700">SOLVEX <span style="color:#c5e574">SOLAR</span></td>
 <td align="right" style="font-size:13px;color:#cfe5e6">${escapeHtml(q.folio)}</td></tr></table>
 </td></tr>
 <tr><td style="padding:24px 6% 28px;overflow-wrap:anywhere">
 <h1 style="font-size:26px;line-height:1.2;margin:0 0 16px;color:#083440">Tu proyecto solar</h1>
 ${escapeHtml(greeting)}<p style="margin:6px 0 18px">${intro}</p>
 <div style="background:#edf6f2;color:#07584b;font-size:16px;font-weight:bold;padding:14px 16px;border-radius:9px">${metrics.map(escapeHtml).join(' &nbsp;·&nbsp; ')}</div>
 ${withMontage?`<div style="margin-top:16px"><img src="cid:${montageCid}" alt="Vista referencial de los paneles sobre el techo" width="544" style="display:block;width:100%;height:auto;max-width:544px;border-radius:10px"><p style="margin:7px 0;color:#48646c;font-size:14px">${caption}</p></div>`:''}
 ${items.length?heading('Qué incluye tu proyecto')+`<table role="presentation" width="100%" cellspacing="0" cellpadding="0">
 ${items.map(l=>`<tr><td valign="top" style="padding:7px 0;color:#0a695a;width:56px;font-weight:bold;border-bottom:1px solid #dfebea;font-size:15px">${escapeHtml(l.qty)}</td><td style="padding:7px 0;border-bottom:1px solid #dfebea;font-size:15px">${escapeHtml(l.name)}</td></tr>`).join('')}</table>`:''}
 ${check?`<p style="margin:12px 0 0;color:#48646c;font-size:14px">${check}</p>`:''}
 ${payment||stages.length?heading('Forma de pago')+(payment?escapeHtml(payment):'')+stages.map(s=>`<div style="margin-top:5px;color:#176456">${escapeHtml(s)}</div>`).join(''):''}
 <div style="padding:16px 0;margin:20px 0 16px;border-top:1px solid #ccdddf;border-bottom:1px solid #ccdddf">
 <span style="font-size:16px">${label}</span> &nbsp; <b style="font-size:18px;color:#123e47">${escapeHtml(price)}</b>
 <div style="font-size:14px;color:#48646c;margin-top:4px">${validity}</div></div>
 <p style="margin:16px 0 12px"><b>¿Qué te parece la propuesta?</b></p>
 <a href="${accept}" style="display:inline-block;background:#086553;color:white;border:1px solid #086553;padding:12px 16px;text-decoration:none;font-weight:bold;border-radius:8px;margin:0 8px 8px 0">Aceptar propuesta</a>
 <a href="${decline}" style="display:inline-block;color:#174354;background:white;border:1px solid #9cb3b9;padding:12px 16px;text-decoration:none;font-weight:bold;border-radius:8px;margin-bottom:8px">Rechazar propuesta</a>
 <div style="color:#48646c;font-size:14px">${note} Este enlace es personal.</div>
 <p style="margin:24px 0 0">Saludos cordiales,<br><b>${escapeHtml(sign)}</b><br><a style="color:#086553" href="mailto:${sender}">${sender}</a></p>
 </td></tr></table></body></html>`;
 return {subject,text,html};
}
