-- The general admin role governs workspace settings, not visibility of other portfolios.
do $$ begin
 if (select count(*) from private.crm_supervisors)<>1 or not exists(
   select from private.crm_supervisors s join public.profiles p on p.id=s.user_id
   where lower(p.email)='cibaceta@solvexsolar.cl' and p.role in ('admin','sales')
 ) then raise exception 'Check the single commercial supervisor'; end if;
end $$;
create or replace function private.crm_can_view_all() returns boolean
language sql stable security definer set search_path='' as $$
 select exists (select 1 from private.crm_supervisors s join public.profiles p on p.id=s.user_id
   where s.user_id=(select auth.uid()) and p.role in ('admin','sales'));
$$;
-- Restrictive policies also scope access from the customer directory, history,
-- file storage, notes, tasks and follow-ups through the existing policy joins.
create policy clients_portfolio_guard on public.clients as restrictive for all to authenticated
 using ((select private.crm_can_view_all()) or owner_id=(select auth.uid()))
 with check ((select private.crm_can_view_all()) or owner_id=(select auth.uid()));
create policy quotes_portfolio_guard on public.quotes as restrictive for all to authenticated
 using (exists(select from public.clients c where c.id=quotes.client_id))
 with check (exists(select from public.clients c where c.id=quotes.client_id));
create policy activity_portfolio_guard on public.activity_log as restrictive for select to authenticated
 using ((select private.crm_can_view_all()) or case entity_type
   when 'client' then exists(select from public.clients c where c.id::text=activity_log.entity_id)
   when 'quote' then exists(select from public.quotes q where q.id::text=activity_log.entity_id)
   else true end);

-- Security definer workflows must enforce the same owner check as RLS.
CREATE OR REPLACE FUNCTION private.issue_quote(quote_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare q public.quotes; caller uuid:=auth.uid(); member_role text;
 issue_time timestamptz:=now(); issue_year integer; number bigint; new_folio text;
begin
 member_role:=private.current_role();
 if caller is null or coalesce(member_role,'') not in ('admin','sales') then
  raise exception 'NOT_AUTHORIZED' using errcode='42501';
 end if;
 select * into q from public.quotes where id=quote_id for update;
 if q.id is null or q.deleted_at is not null or (not private.crm_can_view_all() and not exists(select 1 from public.clients c where c.id=q.client_id and c.owner_id=caller and c.deleted_at is null)) then
  raise exception 'NOT_AUTHORIZED' using errcode='42501';
 end if;
 -- Concurrent clicks/retries return the same issued document and number.
 if q.issued_at is not null then return q.payload;end if;
 if coalesce(length(trim(q.payload#>>'{input,customer,name}')),0)=0
  or coalesce((q.payload#>>'{calculation,total}')::numeric,0)<=0
  or q.payload#>>'{calculation,total}' in ('NaN','Infinity','-Infinity') then
  raise exception 'QUOTE_NOT_READY' using errcode='22023';
 end if;
 if exists(select 1 from jsonb_array_elements(q.payload#>'{calculation,lines}') line where coalesce((line->>'qty')::numeric,0)>0 and concat(line->>'category',' ',line->>'name') ~* '\mTE?\s*-?\s*1\M')
 and exists(select 1 from jsonb_array_elements(q.payload#>'{calculation,lines}') line where coalesce((line->>'qty')::numeric,0)>0 and concat(line->>'category',' ',line->>'name') ~* '\mTE\s*-?\s*4\M') then
  raise exception 'INCOMPATIBLE_CERTIFICATIONS' using errcode='22023';
 end if;
 new_folio:=coalesce(q.reserved_folio,private.next_quote_folio(issue_time));
 update public.quotes set folio=new_folio,issued_at=issue_time,issued_by=caller,
  payload=q.payload||jsonb_build_object('folio',new_folio,'issuedAt',issue_time,'issuedBy',caller,'previousFolio',q.folio,'issuanceWarnings',private.quote_issuance_warnings(q.payload))
  where id=q.id returning payload into q.payload;
 return q.payload;
end $function$;
CREATE OR REPLACE FUNCTION private.trash_claim_quote(quote_id uuid, confirm_folio text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare q public.quotes; automated boolean:=coalesce(auth.jwt()->>'role','')='service_role';
begin
 if not automated and (auth.uid() is null or coalesce(private.current_role(),'')<>'admin') then
  raise exception 'ADMIN_REQUIRED' using errcode='42501';
 end if;
 select * into q from public.quotes where id=quote_id for update;
 if not automated and not private.crm_can_view_all() and not exists(
    select 1 from public.clients c where c.id=q.client_id and c.owner_id=auth.uid()
 ) then return null; end if;
 if q.id is null or q.deleted_at is null or q.folio is distinct from confirm_folio then return null;end if;
 if automated and q.purge_started_at is null and q.deleted_at>now()-interval '30 days' then return null;end if;
 update public.quotes set purge_started_at=coalesce(purge_started_at,now()) where id=q.id;
 return q.owner_id::text||'/'||q.id::text;
end $function$;
CREATE OR REPLACE FUNCTION private.trash_finish_quote(quote_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare q public.quotes;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' and (auth.uid() is null or coalesce(private.current_role(),'')<>'admin') then
  raise exception 'ADMIN_REQUIRED' using errcode='42501';
 end if;
 select * into q from public.quotes where id=quote_id for update;
 if coalesce(auth.jwt()->>'role','')<>'service_role' and not private.crm_can_view_all() and not exists(
    select 1 from public.clients c where c.id=q.client_id and c.owner_id=auth.uid()
 ) then return false; end if;
 if q.id is null then return true;end if;
 if q.deleted_at is null or q.purge_started_at is null then return false;end if;
 if exists(select 1 from storage.objects where bucket_id='boletas' and name like q.owner_id::text||'/'||q.id::text||'/%') then return false;end if;
 delete from public.quotes where id=q.id;
 if not exists(select 1 from public.quotes where project_id=q.project_id) then
  delete from public.quote_followups where project_id=q.project_id;
 end if;
 return true;
end $function$;

-- A reviewer can link an exact contact match owned by another user without
-- receiving that client's details, notes, quotes or history.
create function private.intake_contact_match(a jsonb,b jsonb) returns text
language sql immutable security invoker set search_path='' as $$
 with numbers as (select right(regexp_replace(a->>'phone','[^0-9]','','g'),9) x,
                         right(regexp_replace(b->>'phone','[^0-9]','','g'),9) y)
 select nullif(concat_ws(' y ',
  case when length(x)>=8 and x=y then 'teléfono' end,
  case when lower(trim(a->>'email'))=nullif(lower(trim(b->>'email')),'') then 'correo' end),'') from numbers
$$;
revoke all on function private.intake_contact_match(jsonb,jsonb) from public,anon,authenticated;
create function private.crm_intake_candidates(item text) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'number',c.crm_number,'owner',p.full_name,
  'via',private.intake_contact_match(c.details,r.customer)) order by c.crm_number),'[]'::jsonb)
 from public.crm_intake r join public.clients c on private.intake_contact_match(c.details,r.customer) is not null
 join public.profiles p on p.id=c.owner_id
 where r.id=item and r.reviewer_id=auth.uid() and r.resolution is null and private.current_role()='admin'
   and c.deleted_at is null and c.owner_id<>auth.uid() and not private.crm_can_view_all()
$$;
revoke all on function private.crm_intake_candidates(text) from public,anon;
grant execute on function private.crm_intake_candidates(text) to authenticated;
create function public.crm_intake_candidates(item text) returns jsonb
language sql stable security invoker set search_path='' as $$ select private.crm_intake_candidates(item) $$;
revoke all on function public.crm_intake_candidates(text) from public,anon;
grant execute on function public.crm_intake_candidates(text) to authenticated;

CREATE OR REPLACE FUNCTION private.resolve_crm_intake(item text, decision text, target uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.crm_intake; destination uuid; caller uuid:=auth.uid();
begin
 if caller is null or private.current_role() is distinct from 'admin' then raise insufficient_privilege; end if;
 select * into r from public.crm_intake where id=item and resolution is null and reviewer_id=caller for update;
 if not found then raise exception 'Unavailable' using errcode='40001'; end if;
 if decision='linked' then
  select id into destination from public.clients where id=target and deleted_at is null
   and (owner_id=caller or private.crm_can_view_all() or private.intake_contact_match(details,r.customer) is not null)
   for update;
  if not found then raise exception 'Client unavailable' using errcode='22023'; end if;
 elsif decision='created' then
  if not exists(select 1 from public.profiles where id=target and role in ('admin','sales')) then
   raise exception 'Owner unavailable' using errcode='22023';
  end if;
  lock table public.clients in share row exclusive mode;
  if exists(select 1 from public.clients c where
    right(regexp_replace(c.details->>'phone','[^0-9]','','g'),9)=right(regexp_replace(r.customer->>'phone','[^0-9]','','g'),9)
    or lower(trim(c.details->>'email'))=nullif(lower(trim(r.customer->>'email')),'')) then
   raise exception 'Possible duplicate' using errcode='23505';
  end if;
  insert into public.clients(owner_id,details,created_at) values(target,r.customer,r.received_at) returning id into destination;
 elsif decision is distinct from 'archived' then
  raise exception 'Invalid decision' using errcode='22023';
 end if;
 update public.crm_intake set resolution=decision,resolved_at=clock_timestamp(),client_id=destination where id=item;
end $function$;
