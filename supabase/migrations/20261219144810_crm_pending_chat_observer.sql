-- Optional per-case observer. The original reviewer is still the sole decision maker.
alter table public.crm_intake add column chat_observer_id uuid references public.profiles(id) on delete set null;
create index crm_intake_chat_observer on public.crm_intake(chat_observer_id) where chat_observer_id is not null;
create policy intake_chat_observer on public.crm_intake for select to authenticated using (
  chat_observer_id = (select auth.uid()) and reviewer_id = chat_review_by
  and resolution is null and client_id is null
  and (select private.current_role()) = 'admin' and (select private.crm_can_view_all())
);
-- An observer also needs visibility of the pending intake above. Existing attachment,
-- voice and storage policies all check the visibility of the parent message.
create policy message_chat_observer on public.crm_messages for select to authenticated using (
  channel = 'launchpro' and intake_id in (
    select i.id from public.crm_intake i
    where i.chat_observer_id = (select auth.uid()) and i.reviewer_id = i.chat_review_by
      and i.resolution is null and i.client_id is null and (select private.crm_can_view_all())
      and (select private.current_role()) = 'admin'
  )
);
