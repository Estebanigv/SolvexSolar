-- Serialize against quotation creation (guard_quote_active_client takes FOR SHARE).
create function public.crm_trash_lead(client uuid, expected_owner uuid, expected_updated_at timestamptz)
returns timestamptz language plpgsql security invoker set search_path='' as $$
declare
  archived_at timestamptz;
begin
  if (select private.current_role()) is distinct from 'admin' then
    raise exception 'ADMIN_REQUIRED' using errcode='42501';
  end if;
  perform 1 from public.clients c where c.id=client and c.deleted_at is null
    and c.owner_id=expected_owner and c.updated_at=expected_updated_at
    and (c.owner_id=auth.uid() or private.crm_can_view_all()) for update;
  if not found then
    raise exception 'CRM_LEAD_CHANGED' using errcode='40001';
  end if;
  if exists (select 1 from public.quotes q where q.client_id=client and q.deleted_at is null and not q.is_test) then
    raise exception 'CRM_LEAD_QUOTED' using errcode='55000';
  end if;
  update public.clients set deleted_at=now(),updated_at=now() where id=client
    returning deleted_at into strict archived_at;
  return archived_at;
end $$;
revoke all on function public.crm_trash_lead(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.crm_trash_lead(uuid,uuid,timestamptz) to authenticated;
