-- Only messages visible through the existing portfolio policies expose files.
create table public.crm_chat_files (
  message_id text primary key references public.crm_messages(id) on delete cascade,
  object_key text not null check (object_key ~ '^[0-9a-f]{64}\.(jpg|png|webp|pdf|docx)$'),
  thumb_key text check (thumb_key ~ '^[0-9a-f]{64}\.webp$'),
  size_bytes integer not null check (size_bytes between 1 and 12000000),
  filename text not null check (length(filename) between 1 and 150),
  matched_by text not null check (matched_by in ('filename','minute_group','identical','gallery','whatsapp'))
);
create index crm_file_key on public.crm_chat_files(object_key);
create index crm_thumb_key on public.crm_chat_files(thumb_key) where thumb_key is not null;
alter table public.crm_chat_files enable row level security;
revoke all on public.crm_chat_files from public, anon, authenticated;
grant select on public.crm_chat_files to authenticated;
grant select, insert on public.crm_chat_files to service_role;
create policy message_files on public.crm_chat_files for select to authenticated using (
  exists(select 1 from public.crm_messages m where m.id=message_id and m.attachment in ('image','document'))
);
create policy chat_file_download on storage.objects for select to authenticated using (
  bucket_id='crm-archivos' and exists (
    select 1 from public.crm_chat_files f
    where f.object_key=storage.objects.name or f.thumb_key=storage.objects.name
  )
);
