begin;
do $$ begin if current_database()<>'solvex_crm_test' then raise exception 'Local test database required';end if;end $$;
insert into public.crm_intake(id,reviewer_id,reason,received_at,customer,solar,initial_stage)
 values('sample','00000000-0000-4000-8000-000000000004','unassigned',now(),'{"name":"Example","phone":"+56912345678"}','{}','bill');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$ begin
 if exists(select from public.crm_intake) then raise exception 'Review queue exposed'; end if;
 begin
  perform public.resolve_crm_intake('sample','archived',null);
  raise exception 'Other admin resolved the case';
 exception when serialization_failure then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
select public.resolve_crm_intake('sample','created','00000000-0000-4000-8000-000000000002');
do $$ begin
 begin
  perform public.resolve_crm_intake('sample','created','00000000-0000-4000-8000-000000000002');
  raise exception 'Replay created a duplicate';
 exception when serialization_failure then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
insert into public.crm_leads(client_id,status) select client_id,'sizing' from public.crm_intake where id='sample';
do $$ begin if not exists(select from public.crm_intake where id='sample' and resolution='created') then raise exception 'Owner cannot see import';end if;end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $$ begin if exists(select from public.crm_intake) then raise exception 'Other seller can see import'; end if;end $$;
rollback;
