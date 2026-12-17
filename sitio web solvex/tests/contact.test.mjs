import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import {readdirSync,utimesSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {mkdtempSync,writeFileSync,mkdirSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const runtime=mkdtempSync(join(root,'..','tmp','solvex-form-test-'));
const messages=[],sockets=new Set();let rejectDelivery=false;
const requests=[];
let online=false;
const crm=http.createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;
  const {submission}=JSON.parse(raw);
  assert.equal(req.headers['x-solvex-form'],'a'.repeat(64));
  requests.push(submission);
  res.writeHead(online?200:503);res.end(JSON.stringify(submission.reference));
});
await new Promise(resolve=>crm.listen(0,'127.0.0.1',resolve));
const smtp=net.createServer(socket=>{
  sockets.add(socket);socket.on('close',()=>sockets.delete(socket));
  socket.write('220 local SMTP test\r\n');let input='',auth=0,data=false,content='';
  socket.on('data',chunk=>{
    input+=chunk;let end;
    while((end=input.indexOf('\r\n'))>=0){
      const line=input.slice(0,end);input=input.slice(end+2);
      if(data){if(line==='.') {data=false;if(rejectDelivery)socket.write('451 Test delivery failure\r\n');else{messages.push(content);socket.write('250 Accepted locally\r\n');}content='';}else content+=line+'\r\n';continue;}
      if(auth===1){auth=2;socket.write('334 UGFzc3dvcmQ6\r\n');continue;}
      if(auth===2){auth=0;socket.write('235 Authentication accepted\r\n');continue;}
      if(line.startsWith('EHLO'))socket.write('250-localhost\r\n250 AUTH LOGIN\r\n');
      else if(line.startsWith('AUTH LOGIN')){auth=1;socket.write('334 VXNlcm5hbWU6\r\n');}
      else if(line==='DATA'){data=true;socket.write('354 End with dot\r\n');}
      else if(line==='QUIT'){socket.end('221 Bye\r\n');}
      else socket.write('250 OK\r\n');
    }
  });
});
await new Promise(resolve=>smtp.listen(0,'127.0.0.1',resolve));
const probe=net.createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));
const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
const origin=`http://127.0.0.1:${port}`;
const phpString=value=>"'"+value.replaceAll('\\','/').replaceAll("'","\\'")+"'";
const config=join(runtime,'config.php'),state=join(runtime,'state');mkdirSync(state);
writeFileSync(config,`<?php return ['recipient'=>'contacto@solvexsolar.cl','smtp_host'=>'127.0.0.1','smtp_port'=>${smtp.address().port},'smtp_security'=>'','smtp_user'=>'contacto@solvexsolar.cl','smtp_password'=>'local-test-only','state_dir'=>${phpString(state)},'test_crm'=>['key'=>str_repeat('a',64),'queue'=>${phpString(join(state,'queue'))},'test_url'=>'http://127.0.0.1:${crm.address().port}/test'],'allowed_origins'=>[${phpString(origin)}]];`);
const php=spawn(process.env.PHP_BINARY||'C:/xampp/php/php.exe',['-d','session.save_path='+JSON.stringify(runtime.replaceAll('\\','/')),'-d','upload_tmp_dir='+JSON.stringify(runtime.replaceAll('\\','/')),'-d','display_errors=Off','-d','upload_max_filesize=5M','-d','post_max_size=12M','-S',`127.0.0.1:${port}`,'-t',join(root,'public_html')],{env:{...process.env,SOLVEX_CONFIG_PATH:config},stdio:['ignore','pipe','pipe'],windowsHide:true});
let phpOutput='';php.stderr.on('data',c=>phpOutput+=c);php.stdout.on('data',c=>phpOutput+=c);
const resetLimit=()=>writeFileSync(join(state,'limits.json'),'{}');
let cookie='',token='';
async function prepare(){const response=await fetch(origin+'/contacto.php',{headers:cookie?{Cookie:cookie}:{}});assert.equal(response.status,200,await response.clone().text()+phpOutput);const setCookie=response.headers.get('set-cookie');if(setCookie){assert.match(setCookie,/HttpOnly/i);assert.match(setCookie,/SameSite=Lax/i);cookie=setCookie.split(';')[0];}const result=await response.json();assert.equal(result.ready,true);token=result.token;return result;}
function body(extra={}){const f=new FormData();for(const [key,value] of Object.entries({token,name:'Cliente Prueba',email:'cliente@example.test',phone:'+56 9 1234 5678',region:'Metropolitana de Santiago',commune:'Lo Barnechea',property:'Casa',connection:'Sí',bill:'80000',message:'Quiero evaluar mi consumo.',consent:'1',website:'',...extra}))f.set(key,value);return f;}
async function post(form,expected,source=origin){const response=await fetch(origin+'/contacto.php',{method:'POST',headers:{Cookie:cookie,Origin:source},body:form});const data=await response.json();assert.equal(response.status,expected,JSON.stringify(data)+phpOutput.slice(-3500));return data;}
try{
  let started=false;for(let i=0;i<80;i++){try{await fetch(origin+'/index.html');started=true;break;}catch{await new Promise(r=>setTimeout(r,50));}}
  assert.ok(started,'PHP test server must start');
  await prepare();
  await post(body(),403,'https://unrelated.example');
  await post(body({token:'0'.repeat(48)}),403);
  await post(body({email:'bad-address'}),422);
  await post(body({consent:'0'}),422);
  await post(body({website:'spam.example'}),422);
  assert.equal(messages.length,0);
  const sent=await post(body({utm_source:'google',utm_campaign:'solar_hogar',landing_page:'cotizar-solar-hogar.html',service_interest:'hogar',utm_content:'<script>bad</script>'}),200);assert.equal(sent.ok,true);assert.match(sent.reference,/^SVX-WEB-\d{8}-[A-F0-9]{6}$/);
  assert.match(messages[0],/solar_hogar/);assert.match(messages[0],/cotizar-solar-hogar\.html/);assert.ok(!messages[0].includes('<script>bad</script>'),'Untrusted attribution must not appear in the email');
  assert.equal(messages.length,1);assert.match(messages[0],/To: contacto@solvexsolar.cl/);assert.match(messages[0],/Reply-To: Cliente Prueba <cliente@example.test>/);assert.match(messages[0],/80000|80\.000/);
  const again=await post(body(),200);assert.equal(again.reference,sent.reference);assert.equal(messages.length,1,'Retry must not duplicate email');
  assert.equal(requests.length,1);
  assert.equal(requests[0].reference,sent.reference);assert.equal(requests[0].solar.campaign,'solar_hogar');
  assert.equal(requests[0].solar.content,'');assert.equal(requests[0].customer.bill,80000);
  assert.equal(requests[0].consent,true);assert.equal(requests[0].solar.service,'hogar');
  const queue=join(state,'queue'),pendingFile=join(queue,sent.reference+'.json');
  assert.ok(existsSync(pendingFile));online=true;utimesSync(pendingFile,new Date(0),new Date(0));
  resetLimit();await prepare();assert.deepEqual(requests[1],requests[0]);assert.ok(!existsSync(pendingFile));
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS9sAAAAASUVORK5CYII=','base64');
  const pdf=Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF');
  const withBills=body();withBills.append('bills[]',new Blob([png],{type:'image/png'}),'boleta.png');withBills.append('bills[]',new Blob([pdf],{type:'application/pdf'}),'cuenta.pdf');
  await post(withBills,200);
  assert.equal(requests[2].solar.attachments,2);assert.ok(!JSON.stringify(requests[2]).includes('PDF-1.4'));assert.equal(messages.length,2);assert.match(messages[1],/filename=boleta-1.png/);assert.match(messages[1],/filename=boleta-2.pdf/);
  await prepare();
  const invalid=body();invalid.append('bills[]',new Blob(['<?php echo 1;?>'],{type:'application/pdf'}),'boleta.pdf');await post(invalid,422);
  const excess=body();for(let i=0;i<4;i++)excess.append('bills[]',new Blob([png],{type:'image/png'}),`boleta${i}.png`);await post(excess,422);
  const big=body();big.append('bills[]',new Blob([Buffer.alloc(5*1024*1024+1)],{type:'image/png'}),'grande.png');await post(big,422);
  assert.equal(messages.length,2);
  resetLimit();await prepare();rejectDelivery=true;
  await post(body(),503);assert.equal(messages.length,2,'SMTP failure must not show success');
  assert.equal(requests.length,3);assert.deepEqual(readdirSync(queue),['.lock']);
  rejectDelivery=false;await post(body(),200);assert.equal(messages.length,3);
  resetLimit();await prepare();for(let i=0;i<5;i++)await post(body({email:'bad'}),422);await post(body(),429);
  const blocked=await fetch(origin+'/contacto.php',{method:'PUT'});assert.equal(blocked.status,405);
  assert.ok(!phpOutput.includes('PHP Fatal error'));
  const stored=readFileSync(join(state,'limits.json'),'utf8');assert.ok(!stored.includes('127.0.0.1'));assert.ok(!stored.includes('Cliente'));
  const nativeConfig={recipient:'contacto@solvexsolar.cl',sender_email:'contacto@solvexsolar.cl',transport:'mail',form_secret:'local-only-test-secret-with-at-least-32-characters'};
  const saveConfig=value=>writeFileSync(config,'<?php return ['+Object.entries(value).map(([k,v])=>phpString(k)+'=>'+phpString(v)).join(',')+'];');
  saveConfig(nativeConfig);await prepare();
  saveConfig({...nativeConfig,form_secret:''});assert.equal((await fetch(origin+'/contacto.php')).status,503,'Native transport requires private form secret');
  saveConfig({...nativeConfig,transport:'unknown'});assert.equal((await fetch(origin+'/contacto.php')).status,503,'Unknown transport must not be enabled');
  writeFileSync(config,'<?php return [];');const unconfigured=await fetch(origin+'/contacto.php');assert.equal(unconfigured.status,503);assert.equal((await unconfigured.json()).ready,false);
  const html=readFileSync(join(root,'public_html/index.html'),'utf8');for(const match of html.matchAll(/(?:src|href)="([^"#]+)"/g)){const path=match[1].split("?")[0];if(/^(?:https?:|mailto:|\.\/)/.test(path))continue;assert.ok(existsSync(join(root,'public_html',path)),`Asset missing: ${path}`);}
  console.log('OK: HTTP + SMTP local; origen, sesión, validación, consentimiento, envío, respuesta al cliente, PDF/PNG, MIME inválido, tamaño, cantidad, duplicados, error SMTP, rate limit y configuración ausente. No se enviaron correos reales.');
}finally{crm.close();php.kill();for(const socket of sockets)socket.destroy();await new Promise(resolve=>smtp.close(resolve));}
