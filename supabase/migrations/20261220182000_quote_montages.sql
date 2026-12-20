-- Only the normalized, approved JPEG is retained. Originals never enter storage.
create table private.quote_montages(
 quote_id uuid primary key references public.quotes(id) on delete cascade,
 revision uuid not null default gen_random_uuid(),
 panels int not null check(panels>0),
 image bytea not null check(octet_length(image) between 1 and 1500000),
 method text not null check(method in ('manual','upload','agent')),
 reviewed_by uuid not null, reviewed_at timestamptz not null default now()
);
create table private.montage_usage(
 actor uuid not null, day date not null, calls int not null, primary key(actor,day)
);
alter table private.quote_montages enable row level security;
alter table private.montage_usage enable row level security;
revoke all on private.quote_montages,private.montage_usage from public,anon,authenticated;

create function private.quote_montage(p_secret text,p_quote uuid,p_action text,p_version uuid,p_image text,p_method text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 q public.quotes; customer_owner uuid; m private.quote_montages;
 n int; locked boolean; today date:=(now() at time zone 'America/Santiago')::date;
begin
 if auth.uid() is null or coalesce(private.current_role()::text,'') not in ('admin','sales')
   or not exists(select from private.delivery_config where verifier=encode(sha256(convert_to(p_secret,'UTF8')),'hex'))
 then raise insufficient_privilege; end if;
 select * into q from public.quotes where id=p_quote and deleted_at is null and issued_at is not null for update;
 select owner_id into customer_owner from public.clients where id=q.client_id and deleted_at is null;
 if customer_owner is null or (customer_owner<>auth.uid() and not private.crm_can_view_all())
    or (q.is_test and (q.owner_id<>auth.uid() or private.current_role()::text<>'admin')) then raise insufficient_privilege; end if;
 n:=coalesce((q.payload#>>'{calculation,panels}')::int,0);
 select * into m from private.quote_montages where quote_id=q.id;
 locked:=q.sent_on is not null or exists(select from public.quote_mail_events e where e.quote_id=q.id
    and e.failed_at is null and (e.sent_at is not null or e.created_at>now()-interval '2 minutes'))
    or exists(select from public.crm_project_archives where project_id=q.project_id)
    or exists(select from public.quotes v where v.project_id=q.project_id and v.deleted_at is null
      and v.issued_at is not null and not v.is_test and (v.created_at,v.id)>(q.created_at,q.id));
 if p_action='read' then
  if m.panels<>n then return '{"error":"changed"}'; end if;
  return jsonb_build_object('revision',m.revision,'locked',locked,'panels',n,'method',m.method,
    'image',replace(encode(m.image,'base64'),chr(10),''));
 end if;
 if locked then return '{"error":"locked"}'; end if;
 if n<=0 or p_version is distinct from m.revision then return '{"error":"changed"}'; end if;
 if p_action='attempt' then
  insert into private.montage_usage(actor,day,calls) values(auth.uid(),today,1)
   on conflict(actor,day) do update set calls=montage_usage.calls+1 where montage_usage.calls<5;
  if not found then return '{"error":"quota"}';end if;
  return '{"ok":true}';
 elsif p_action='remove' then
  delete from private.quote_montages where quote_id=q.id;
  return '{"revision":null}';
 elsif p_action='approve' then
  insert into private.quote_montages(quote_id,panels,image,method,reviewed_by)
  values(q.id,n,decode(p_image,'base64'),p_method,auth.uid())
  on conflict(quote_id) do update set image=excluded.image,method=excluded.method,panels=n,
   revision=excluded.revision,reviewed_at=now(),reviewed_by=auth.uid() returning * into m;
  return jsonb_build_object('revision',m.revision);
 end if;
 raise insufficient_privilege;
end $$;
create function public.quote_montage(p_secret text,p_quote uuid,p_action text,p_version uuid,p_image text,p_method text)
returns jsonb language sql security invoker set search_path=''
begin atomic
 select private.quote_montage(p_secret,p_quote,p_action,p_version,p_image,p_method);
end;
revoke all on function private.quote_montage(text,uuid,text,uuid,text,text),public.quote_montage(text,uuid,text,uuid,text,text) from public,anon,authenticated;
grant execute on function private.quote_montage(text,uuid,text,uuid,text,text),public.quote_montage(text,uuid,text,uuid,text,text) to authenticated;
notify pgrst,'reload schema';
