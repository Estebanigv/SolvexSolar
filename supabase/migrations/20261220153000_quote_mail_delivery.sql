-- Only server endpoints know the delivery credential. The mailbox password stays in Vercel.
create table private.delivery_config (
 singleton boolean primary key default true check(singleton), verifier text not null
);
revoke all on private.delivery_config from public,anon,authenticated;
insert into private.delivery_config(verifier) values('033327c56d815124148aa5b77d4c79d9c132f8b91944e51bd05ce3c8c28ac472');

create table public.quote_mail_events (
 id uuid primary key default gen_random_uuid(),quote_id uuid not null references public.quotes on delete cascade,
 actor uuid not null,recipient text not null,token_hash text unique not null,
 created_at timestamptz not null default now(),sent_at timestamptz,failed_at timestamptz,
 decision text check(decision in ('accepted','declined')),comment text,responded_at timestamptz,
 reviewed_by uuid,reviewed_at timestamptz
);
create index quote_mail_by_quote on public.quote_mail_events(quote_id,created_at desc);
alter table public.quote_mail_events enable row level security;
revoke all on public.quote_mail_events from public,anon,authenticated;
grant select(id,quote_id,sent_at,recipient,decision,comment,responded_at,reviewed_at) on public.quote_mail_events to authenticated;
create policy portfolio_mail on public.quote_mail_events for select to authenticated using (
 sent_at is not null and exists(
  select 1 from public.quotes q join public.clients c on c.id=q.client_id
  where q.id=quote_id and q.deleted_at is null and c.deleted_at is null
    and (c.owner_id=(select auth.uid()) or (select public.crm_can_view_all()))
 )
);

alter table public.crm_notifications add column project_id uuid,
 drop constraint crm_notifications_kind_check,
 add constraint crm_notifications_kind_check check(kind in ('assignment','reminder','quote_reply'));

create function private.quote_mail_command(p_secret text,p_action text,p_quote uuid,p_hash text,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 q public.quotes; m public.quote_mail_events; prev public.quote_mail_events;
 owner_user uuid; today date:=(now() at time zone 'America/Santiago')::date;
 expires date; info jsonb; customer boolean:=p_action in ('lookup','accepted','declined');
begin
 if not exists(select from private.delivery_config where verifier=encode(sha256(convert_to(p_secret,'UTF8')),'hex'))
   or p_action is null then raise insufficient_privilege; end if;
 if customer then
  select quote_id into p_quote from public.quote_mail_events where token_hash=p_hash and sent_at is not null;
 elsif auth.uid() is null or coalesce(private.current_role()::text,'') not in ('sales','admin') then
  raise insufficient_privilege;
 end if;

 select * into q from public.quotes where id=p_quote for update;
 select owner_id into owner_user from public.clients where id=q.client_id and deleted_at is null;
 if owner_user is null or q.deleted_at is not null or q.is_test or q.issued_at is null
   or (not customer and owner_user<>auth.uid() and not private.crm_can_view_all()) then
  return '{"error":"unavailable"}';
 end if;

 if p_action='review' then
  update public.quote_mail_events set reviewed_at=now(),reviewed_by=auth.uid()
    where quote_id=q.id and id=p_note::uuid and responded_at is not null and reviewed_at is null;
  if not found then return '{"error":"changed"}'; end if;
  return '{"ok":true}';
 end if;

 if p_action in ('sent','failed') then
  select * into m from public.quote_mail_events where quote_id=q.id and token_hash=p_hash and actor=auth.uid();
  if not found or m.failed_at is not null then return '{"error":"changed"}'; end if;
  if m.sent_at is not null then return '{"ok":true}'; end if;
  if p_action='failed' then
   update public.quote_mail_events set failed_at=now() where id=m.id;
  else
   update public.quote_mail_events set sent_at=now() where id=m.id;
   update public.quotes set sent_on=today,sent_channel='email',sent_by=auth.uid(),
    sent_recorded_at=now(),email_reply_on=null where id=q.id;
   insert into public.quote_followups(project_id,status,next_contact) values(q.project_id,'sent',today+3)
   on conflict(project_id) do update set
    status=case when quote_followups.status in ('new','no_answer','retry','contacted','bill','sizing','qualified','draft','prequote')
           then 'sent' else quote_followups.status end,
    next_contact=coalesce(quote_followups.next_contact,today+3)
    where quote_followups.status not in ('accepted','rejected');
  end if;
  return '{"ok":true}';
 end if;

 if exists(select from public.crm_project_archives where project_id=q.project_id)
   or exists(select from public.quote_followups where project_id=q.project_id and status in ('accepted','rejected'))
   or exists(select from public.quotes v where v.project_id=q.project_id and v.deleted_at is null and not v.is_test
     and v.issued_at is not null and (v.created_at,v.id)>(q.created_at,q.id)) then
  return '{"error":"superseded"}';
 end if;
 expires:=(q.issued_at at time zone 'America/Santiago')::date +
   coalesce((q.payload#>>'{input,documentValidDays}')::int,(q.payload#>>'{settings,validDays}')::int);
 select * into prev from public.quote_mail_events where quote_id=q.id and sent_at is not null order by sent_at desc limit 1;
 info:=jsonb_build_object('folio',q.folio,'expires',expires,'total',q.payload#>'{calculation,total}',
  'partial',coalesce(q.payload#>>'{calculation,complete}','false')<>'true' or q.payload#>>'{calculation,tax}' is null,
  'decision',prev.decision);
 if customer and (prev.id is null or prev.token_hash is distinct from p_hash) then return '{"error":"superseded"}'; end if;
 if customer and prev.decision is not null then return info; end if;
 if expires is null or expires<today then return '{"error":"expired"}'; end if;
 if customer then
  if p_action='lookup' then return info; end if;
  if exists(select from public.quote_mail_events where quote_id=q.id and sent_at is null and failed_at is null
      and created_at>now()-interval '2 minutes') then return '{"error":"busy"}'; end if;
  update public.quote_mail_events set decision=p_action,responded_at=now(),comment=nullif(left(trim(p_note),500),'') where id=prev.id;
  update public.quotes set email_reply_on=today where id=q.id and sent_channel='email' and email_reply_on is null;
  insert into public.crm_notifications(user_id,client_id,project_id,kind,title,body,event_key)
   values(owner_user,q.client_id,q.project_id,'quote_reply',
    case p_action when 'accepted' then 'El cliente aceptó la propuesta' else 'El cliente rechazó la propuesta' end,
    q.folio||' · Revisa la respuesta antes de cerrar la oportunidad.','quote_reply:'||prev.id);
  return info||jsonb_build_object('decision',p_action);
 end if;

 if prev.decision is not null then return '{"error":"answered"}'; end if;
 if p_action='preview' then return info||jsonb_build_object('previous',prev.id,'sentAt',prev.sent_at); end if;
 if p_action<>'reserve' or p_hash is null or p_hash!~'^[a-f0-9]{64}$' then raise insufficient_privilege; end if;
 if prev.id::text is distinct from nullif(p_note,'') then return '{"error":"changed"}'; end if;
 if exists(select from public.quote_mail_events where quote_id=q.id and failed_at is null
      and created_at>now()-interval '2 minutes') then return '{"error":"busy"}'; end if;
 insert into public.quote_mail_events(quote_id,actor,recipient,token_hash)
  values(q.id,auth.uid(),trim(q.payload#>>'{input,customer,email}'),p_hash);
 return '{"ok":true}';
end $$;

create function public.quote_mail_command(p_secret text,p_action text,p_quote uuid,p_hash text,p_note text)
returns jsonb language sql security invoker set search_path=''
begin atomic
 select private.quote_mail_command(p_secret,p_action,p_quote,p_hash,p_note);
end;
revoke all on function private.quote_mail_command(text,text,uuid,text,text),public.quote_mail_command(text,text,uuid,text,text) from public;
grant execute on function private.quote_mail_command(text,text,uuid,text,text),public.quote_mail_command(text,text,uuid,text,text) to anon,authenticated;
notify pgrst,'reload schema';
