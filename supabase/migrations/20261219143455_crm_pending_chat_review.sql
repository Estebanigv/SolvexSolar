-- The batch is granted separately, never inferred from admin or supervisor access.
alter table public.crm_intake add column chat_review_by uuid references public.profiles(id) on delete set null;
create index crm_intake_chat_review on public.crm_intake(chat_review_by) where chat_review_by is not null;
-- File, storage and audio policies already require a readable parent message.
create policy message_pending_review on public.crm_messages for select to authenticated using (
  channel = 'launchpro' and intake_id in (
    select i.id from public.crm_intake i
    where i.chat_review_by = (select auth.uid()) and i.reviewer_id = (select auth.uid())
      and i.resolution is null and i.client_id is null
      and (select private.current_role()) = 'admin'
  )
);
