// From repository root: npm install --prefix work/site --ignore-scripts --no-save @electric-sql/pglite
// node supabase/tests/website-inbox.mjs
import {createRequire} from 'node:module';
const {PGlite}=createRequire(new URL('../../work/site/verify.cjs',import.meta.url))('@electric-sql/pglite');
import fs from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const admin='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002';
const key='a'.repeat(64);
try {
await db.exec(`create role anon;create role authenticated;create schema private;create schema auth;
create function auth.uid() returns uuid language sql as $$ select current_setting('uid.test',true)::uuid $$;
create function private.current_role() returns text language sql as $$select 'admin'::text$$;
create function private.crm_can_view_all() returns boolean language sql as $$select false$$;
grant usage on schema auth,private to authenticated;
create table public.profiles(id uuid primary key,role text);
insert into profiles values ('${admin}','admin'),('${other}','sales');
create table clients(id uuid primary key default gen_random_uuid(), owner_id uuid,details jsonb,created_at timestamptz,deleted_at timestamptz);
grant select on public.clients to authenticated;`);
const prior=fs.readFileSync('supabase/migrations/20261217220102_crm_solar_intake.sql','utf8');
await db.exec(prior.slice(prior.indexOf('create table public.crm_intake')));
await db.exec(fs.readFileSync('supabase/migrations/20261217225515_crm_website_inbox.sql','utf8'));
await db.exec(`insert into private.website_inbox(reviewer_id,digest) values('${admin}',sha256(convert_to('${key}','UTF8')));set role anon;`);
const data={reference:'SVX-WEB-20261217-123456',received:new Date().toISOString(),consent:true,customer:{phone:'+56 9 5555 0000',name:'Ejemplo Uno',email:'example@example.test',region:'Maule',commune:'Talca',bill:60000},solar:{attachments:1,site:'Casa',note:'Consulta de ejemplo'}};
const accept=async(d)=> (await db.query('select public.receive_solvex_website($1::jsonb) as ref',[JSON.stringify(d)])).rows[0].ref;
await assert.rejects(accept(data));await assert.rejects(db.query('select * from crm_intake'));
await db.exec(`set request.headers='{"x-solvex-form":"${key}"}'`);
assert.equal(await accept({probe:true}),'ready');
await assert.rejects(accept({...data,consent:false}));
assert.equal(await accept(data),data.reference);assert.equal(await accept(data),data.reference);
await assert.rejects(accept({...data,solar:{attachments:2}}));
const count=async()=>Number((await db.query('select count(*) n from crm_intake')).rows[0].n);
await db.exec(`reset role;set role authenticated;set uid.test='${other}'`);assert.equal(await count(),0);
await assert.rejects(db.exec(`select public.resolve_crm_intake('${data.reference}','created','${other}')`));
await db.exec(`set uid.test='${admin}'`);assert.equal(await count(),1);
await db.exec(`select public.resolve_crm_intake('${data.reference}','created','${other}')`);
await db.exec(`set uid.test='${other}'`);assert.equal(await count(),1);
assert.equal((await db.query('select details from clients')).rows[0].details.bill,60000);
await db.exec(`reset role;set role anon`);await accept({...data,reference:data.reference+'AC'});
await db.exec(`reset role;set role authenticated;set uid.test='${admin}'`);
assert.equal((await db.query('select reason from crm_intake where resolution is null')).rows[0].reason,'match');
await assert.rejects(db.exec(`select public.resolve_crm_intake('${data.reference}AC','created','${other}')`));
console.log('OK PostgreSQL: auth, consent, retry, collision, RLS, review, assignment, fields and duplicate protection');
} catch (e){console.error(e.message,e.detail,e.where);process.exitCode=1}finally{await db.close()}
