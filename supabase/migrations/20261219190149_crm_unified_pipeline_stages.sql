-- A commercial stage can be set independently of quote issuance or delivery.
alter table public.crm_leads drop constraint crm_leads_status_check,
  add constraint crm_leads_status_check check (status in
  ('new','no_answer','retry','contacted','bill','sizing','qualified','draft','prequote','visit','credit','sent','followup','negotiation','deferred','accepted','rejected'));
alter table public.quote_followups drop constraint quote_followups_status_check,
  add constraint quote_followups_status_check check (status in
  ('new','no_answer','retry','contacted','bill','sizing','qualified','draft','prequote','visit','credit','sent','followup','negotiation','deferred','accepted','rejected'));

-- Client-wide interactions have no project ID. Only aggregate timestamps, under
-- the same portfolio and message visibility policies as the client's timeline.
create view public.crm_client_activity with (security_invoker = true) as
select c.id as client_id, c.owner_id, max(a.at_time) as last_activity_at
from public.clients c
join (
  select client_id, max(created_at) as at_time from public.client_notes group by client_id
  union all
  select client_id, max(completed_at) from public.crm_tasks where status = 'completed' group by client_id
  union all
  select i.client_id, max(m.sent_at) from public.crm_messages m
    join public.crm_intake i on i.id = m.intake_id
    where m.outgoing and i.resolution in ('created','linked') group by i.client_id
) a on a.client_id = c.id
where c.deleted_at is null and a.at_time is not null
group by c.id,c.owner_id;
revoke all on public.crm_client_activity from public, anon, authenticated;
grant select on public.crm_client_activity to authenticated;
