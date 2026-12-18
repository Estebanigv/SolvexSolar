-- Bind the archive to immutable intake IDs. Reassignments and future review
-- decisions follow the client at read time, without duplicating messages.
create table public.crm_messages (
 id text primary key check (id ~ '^[A-Za-z0-9]{20}$'),
 intake_id text not null references public.crm_intake(id),
 thread_id text not null check (thread_id ~ '^[A-Za-z0-9]{20}$'),
 sent_at timestamptz not null,
 position integer not null check (position>=0),
 outgoing boolean not null,
 body text not null check (length(body)<=65536),
 attachment text check (attachment in ('voice','image','document','video','other')),
 has_audio boolean not null default false,
 check (not has_audio or attachment is not distinct from 'voice')
);
create index crm_messages_history on public.crm_messages(intake_id,sent_at desc,position desc);
alter table public.crm_messages enable row level security;
revoke all on public.crm_messages from public,anon,authenticated;
grant select on public.crm_messages to authenticated;
create policy message_portfolio on public.crm_messages for select to authenticated using (
 exists (select 1 from public.crm_intake i join public.clients c on i.client_id=c.id
 where i.id=intake_id and i.resolution in ('linked','created') and c.deleted_at is null
 and (c.owner_id=(select auth.uid()) or (select private.crm_can_view_all())))
);

-- Separate audio payloads keep the conversation list and searches lightweight.
create table public.crm_voice_clips (
 message_id text primary key references public.crm_messages(id),
 content bytea not null check (octet_length(content) between 128 and 12000000),
 checksum text not null check (checksum=encode(sha256(content),'hex'))
);
alter table public.crm_voice_clips enable row level security;
revoke all on public.crm_voice_clips from public,anon,authenticated;
grant select on public.crm_voice_clips to authenticated;
create policy audio_portfolio on public.crm_voice_clips for select to authenticated using (
 exists (select 1 from public.crm_messages m where m.id=message_id and m.has_audio)
);
create view public.crm_inbox with (security_invoker=true) as
 select distinct on (i.client_id) i.client_id,m.sent_at,m.outgoing,left(m.body,140) preview,m.attachment,
 count(*) over (partition by i.client_id)::integer messages,
 count(*) filter(where m.has_audio) over (partition by i.client_id)::integer audios
 from public.crm_messages m join public.crm_intake i on i.id=m.intake_id
 where i.client_id is not null
 order by i.client_id,m.sent_at desc,m.position desc,m.id desc;
revoke all on public.crm_inbox from public,anon,authenticated;
grant select on public.crm_inbox to authenticated;
