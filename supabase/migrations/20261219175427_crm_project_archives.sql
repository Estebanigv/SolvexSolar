-- Archive the opportunity, not a revision or the entire client. No row means active.
create table private.crm_project_archives(
  project_id uuid primary key,
  client_id uuid not null references public.clients(id) on delete cascade,
  archived_at timestamptz not null default clock_timestamp(),
  archived_by uuid not null default auth.uid() references public.profiles(id)
);
create index crm_project_archives_client on private.crm_project_archives(client_id);
create index crm_project_archives_author on private.crm_project_archives(archived_by);
alter table private.crm_project_archives enable row level security;
revoke all on private.crm_project_archives from public,anon,authenticated;
grant select,insert(project_id,client_id),delete on private.crm_project_archives to authenticated;
create policy project_archive_read on private.crm_project_archives for select to authenticated
 using (exists(select from public.clients c where c.id=client_id and c.deleted_at is null
    and (c.owner_id=(select auth.uid()) or (select private.crm_can_view_all()))));
create policy project_archive_add on private.crm_project_archives for insert to authenticated
 with check ((select private.current_role())='admin' and archived_by=(select auth.uid())
   and exists(select from public.quotes q join public.clients c on c.id=q.client_id
    where q.project_id=crm_project_archives.project_id and q.client_id=crm_project_archives.client_id
    and not q.is_test and q.deleted_at is null and c.deleted_at is null
    and (c.owner_id=(select auth.uid()) or (select private.crm_can_view_all()))));
create policy project_archive_restore on private.crm_project_archives for delete to authenticated
 using ((select private.current_role())='admin' and exists(select from public.clients c
    where c.id=client_id and c.deleted_at is null
    and (c.owner_id=(select auth.uid()) or (select private.crm_can_view_all()))));

create view public.crm_project_archives with (security_invoker=true) as
 select project_id,client_id,archived_at from private.crm_project_archives;
revoke all on public.crm_project_archives from public,anon,authenticated;
grant select on public.crm_project_archives to authenticated;

create function public.crm_set_project_archive(
  p_client uuid,p_project uuid,p_quote uuid,p_owner uuid,p_restore_at timestamptz
) returns timestamptz language plpgsql security invoker set search_path='' as $$
declare
  latest uuid;
  changed timestamptz;
begin
  if (select private.current_role()) is distinct from 'admin' then
    raise exception 'ADMIN_REQUIRED' using errcode='42501';
  end if;
  perform 1 from public.clients c where c.id=p_client and c.owner_id=p_owner and c.deleted_at is null
    and (c.owner_id=auth.uid() or private.crm_can_view_all()) for update;
  if not found then raise exception 'CRM_PROJECT_CHANGED' using errcode='40001'; end if;
  select q.id into latest from public.quotes q
    where q.project_id=p_project and q.client_id=p_client and not q.is_test and q.deleted_at is null
    order by q.created_at desc,q.id desc limit 1 for share;
  if latest is null or latest is distinct from p_quote then
    raise exception 'CRM_PROJECT_CHANGED' using errcode='40001';
  end if;
  if p_restore_at is null then
    insert into private.crm_project_archives(project_id,client_id) values(p_project,p_client)
      on conflict do nothing returning archived_at into changed;
  else
    delete from private.crm_project_archives where project_id=p_project and client_id=p_client
      and archived_at=p_restore_at returning archived_at into changed;
  end if;
  if changed is null then raise exception 'CRM_PROJECT_CHANGED' using errcode='40001'; end if;
  return changed;
end $$;
revoke all on function public.crm_set_project_archive(uuid,uuid,uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.crm_set_project_archive(uuid,uuid,uuid,uuid,timestamptz) to authenticated;

-- Existing review records remain intact and become visible again on reactivation.
create policy active_review_project on public.crm_quote_reviews as restrictive for select to authenticated
 using (not exists(select from private.crm_project_archives a where a.project_id=crm_quote_reviews.project_id));

-- Keep client-level tasks, but ignore archived project emails and follow-ups.
CREATE OR REPLACE FUNCTION private.crm_generate_reminders(p_now timestamp with time zone DEFAULT now())
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare local_now timestamp := p_now at time zone 'America/Santiago';
begin
 if local_now::time < time '09:00' or local_now::time >= time '19:00' then return; end if;
 with active_clients as (
 select c.id,c.owner_id from public.clients c join public.profiles p on p.id=c.owner_id where c.deleted_at is null and p.role in ('admin','sales')
 ), latest_emails as (
 select distinct on(q.project_id) q.project_id,q.client_id,q.sent_on,q.email_reply_on
 from public.quotes q where q.deleted_at is null and not q.is_test and q.sent_channel='email' and q.sent_on is not null
 order by q.project_id,q.sent_on desc,q.sent_recorded_at desc nulls last,q.created_at desc,q.id desc
 ), waiting as (
 select c.owner_id,count(*) emails,max(local_now::date-e.sent_on) since from latest_emails e join active_clients c on c.id=e.client_id
 left join public.quote_followups f on f.project_id=e.project_id
 where not exists(select from private.crm_project_archives a where a.project_id=e.project_id)
 and e.email_reply_on is null and local_now::date-e.sent_on>=3 and coalesce(f.status,'sent') not in ('accepted','rejected') group by c.owner_id
 ), work as (
 select c.owner_id,count(*) tasks,0::bigint contacts from public.crm_tasks t join active_clients c on c.id=t.client_id where t.status='pending' and t.due_on<=local_now::date group by c.owner_id
 union all
 select c.owner_id,0,count(*) from public.crm_leads l join active_clients c on c.id=l.client_id where l.status not in ('accepted','rejected') and l.next_contact<=local_now::date
 and not exists(select 1 from public.quotes q where q.client_id=c.id and q.deleted_at is null and not q.is_test) group by c.owner_id
 union all
 select c.owner_id,0,count(*) from public.quote_followups f join (
 select distinct on(project_id) project_id,client_id from public.quotes where deleted_at is null and not is_test order by project_id,created_at desc,id
 ) q on q.project_id=f.project_id join active_clients c on c.id=q.client_id
 where not exists(select from private.crm_project_archives a where a.project_id=f.project_id)
 and f.status not in ('accepted','rejected') and f.next_contact<=local_now::date group by c.owner_id
 union all select owner_id,0,0 from waiting
 )
 insert into public.crm_notifications(user_id,kind,title,body,event_key)
 select w.owner_id,'reminder','Tu agenda comercial',sum(tasks)||' tareas y '||sum(contacts)||' contactos para hoy o vencidos.'||
 case when max(v.emails)>0 then ' '||max(v.emails)||' correos sin respuesta registrada (hasta '||max(v.since)||' días).' else '' end,
 'reminder:'||w.owner_id||':'||local_now::date from work w left join waiting v using(owner_id) group by w.owner_id
 on conflict(event_key) do nothing;
end $function$
;
