-- Source snapshots are immutable to the app. Only resolved records join the live portfolio.
alter table public.crm_leads drop constraint crm_leads_status_check,
 add constraint crm_leads_status_check check(status in
 ('new','no_answer','retry','contacted','bill','sizing','qualified','prequote','sent','visit','credit','negotiation','deferred','rejected'));
alter table public.quote_followups drop constraint quote_followups_status_check,
 add constraint quote_followups_status_check check(status in
 ('draft','prequote','sent','visit','credit','followup','negotiation','deferred','accepted','rejected'));
alter table public.crm_contact_profiles drop constraint crm_contact_profiles_source_check,
 add constraint crm_contact_profiles_source_check check(source in
 ('unknown','website','whatsapp','referral','phone','event','other','advertising','instagram','facebook','form'));

create table public.crm_intake (
 id text primary key,
 opportunity_id text unique,
 client_id uuid references public.clients(id),
 reviewer_id uuid references public.profiles(id),
 reason text check(reason in ('unassigned','match')),
 resolution text check(resolution in ('linked','created','archived')),
 resolved_at timestamptz,
 imported_at timestamptz not null default now(),
 received_at timestamptz not null,
 customer jsonb not null check(jsonb_typeof(customer)='object'),
 solar jsonb not null check(jsonb_typeof(solar)='object'),
 initial_stage text not null check(initial_stage in
 ('new','no_answer','retry','contacted','bill','sizing','qualified','prequote','sent','visit','credit','negotiation','deferred','rejected')),
 check ((resolution is null and client_id is null and reviewer_id is not null and reason is not null and resolved_at is null)
     or (resolution is not null and resolved_at is not null and ((resolution='archived')=(client_id is null))))
);
create index crm_intake_client on public.crm_intake(client_id);
create index crm_intake_reviewer on public.crm_intake(reviewer_id);
alter table public.crm_intake enable row level security;
revoke all on public.crm_intake from public,anon,authenticated;
grant select on public.crm_intake to authenticated;
create policy intake_portfolio on public.crm_intake for select to authenticated using (
 (resolution is null and reviewer_id=(select auth.uid()) and (select private.current_role())='admin')
 or exists (select 1 from public.clients c where c.id=client_id and c.deleted_at is null
  and (c.owner_id=(select auth.uid()) or (select private.crm_can_view_all())))
);

-- Assigning to another owner and consuming a pending import must be one transaction.
create function private.resolve_crm_intake(item text,decision text,target uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.crm_intake; destination uuid; caller uuid:=auth.uid();
begin
 if caller is null or private.current_role() is distinct from 'admin' then raise insufficient_privilege; end if;
 select * into r from public.crm_intake where id=item and resolution is null and reviewer_id=caller for update;
 if not found then raise exception 'Unavailable' using errcode='40001'; end if;
 if decision='linked' then
  select id into destination from public.clients where id=target and deleted_at is null for update;
  if not found then raise exception 'Client unavailable' using errcode='22023'; end if;
 elsif decision='created' then
  if not exists(select 1 from public.profiles where id=target and role in ('admin','sales')) then
   raise exception 'Owner unavailable' using errcode='22023';
  end if;
  lock table public.clients in share row exclusive mode;
  if exists(select 1 from public.clients c where
    right(regexp_replace(c.details->>'phone','[^0-9]','','g'),9)=right(r.customer->>'phone',9)
    or lower(trim(c.details->>'email'))=nullif(lower(trim(r.customer->>'email')),'')) then
   raise exception 'Possible duplicate' using errcode='23505';
  end if;
  insert into public.clients(owner_id,details,created_at) values(target,r.customer,r.received_at) returning id into destination;
 elsif decision is distinct from 'archived' then
  raise exception 'Invalid decision' using errcode='22023';
 end if;
 update public.crm_intake set resolution=decision,resolved_at=clock_timestamp(),client_id=destination where id=item;
end $$;
revoke all on function private.resolve_crm_intake(text,text,uuid) from public,anon;
grant execute on function private.resolve_crm_intake(text,text,uuid) to authenticated;
create function public.resolve_crm_intake(item text,decision text,target uuid) returns void
language sql security invoker set search_path='' as $$ select private.resolve_crm_intake(item,decision,target) $$;
revoke all on function public.resolve_crm_intake(text,text,uuid) from public,anon;
grant execute on function public.resolve_crm_intake(text,text,uuid) to authenticated;
