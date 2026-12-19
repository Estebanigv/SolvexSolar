begin;
do $$ begin if current_database()<>'solvex_crm_test' then raise exception 'Local test database required';end if;end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
insert into public.clients(id,details) values('10000000-0000-4000-8000-000000000011','{"name":"Directo"}');
insert into public.quotes(id,client_id,folio,created_at,payload)
 select ('20000000-0000-4000-8000-0000000000'||i)::uuid,'10000000-0000-4000-8000-000000000011','placeholder',
 now()-interval '9 days','{"input":{"customer":{"name":"Directo"},"proposalType":"preliminary"},"calculation":{"total":100,"lines":[]}}'
 from generate_series(11,14) as i;
insert into public.quote_followups(project_id,status,next_contact)
 values('20000000-0000-4000-8000-000000000012','draft',current_date+2),
 ('20000000-0000-4000-8000-000000000013','negotiation',null);
reset role;
select set_config('request.jwt.claim.sub','',true);
insert into private.crm_project_archives(project_id,client_id,archived_by)
 values('20000000-0000-4000-8000-000000000014','10000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000002');
create temporary table original as select * from public.quote_followups;

-- APPLY MIGRATION

do $$ begin
 if (select count(*) from public.quote_followups where status='prequote')<>2 then raise exception 'Unexpected migration count';end if;
 if not exists(select from public.quote_followups f join public.quotes q on q.project_id=f.project_id
   where q.id='20000000-0000-4000-8000-000000000011' and q.sent_on is null and f.updated_at=q.created_at and f.status='prequote') then raise exception 'Lost actual activity';end if;
 if not exists(select from public.quote_followups f join original o using(project_id)
   where o.status='draft' and f.updated_at=o.updated_at and f.next_contact=o.next_contact and f.updated_by=o.updated_by and f.status='prequote') then raise exception 'Changed tracking';end if;
 if not exists(select from public.quote_followups where status='negotiation') or exists(select from public.quote_followups where project_id='20000000-0000-4000-8000-000000000014') then raise exception 'Scope error';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
insert into public.clients(id,details) values('10000000-0000-4000-8000-000000000012','{"name":"Nuevo"}');
insert into public.crm_leads(client_id,status) values('10000000-0000-4000-8000-000000000012','visit');
insert into public.quotes(id,client_id,folio,created_at,payload)
 select ('20000000-0000-4000-8000-0000000000'||i)::uuid,'10000000-0000-4000-8000-000000000012','placeholder',
 now(),'{"input":{"customer":{"name":"Nuevo"},"proposalType":"preliminary"},"calculation":{"total":100,"lines":[]}}'
 from generate_series(15,16) as i;
do $$ begin
 if (select count(*) from public.crm_initial_stages where initial_stage='visit')<>1 then raise exception 'Expected only first project to inherit lead';end if;
 begin
  update public.quote_followups set status='draft' where status='negotiation';
  raise exception 'Draft still allowed';
 exception when check_violation then null;end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $$ begin if exists(select from public.crm_initial_stages) then raise exception 'Foreign portfolio';end if;end $$;
rollback;
