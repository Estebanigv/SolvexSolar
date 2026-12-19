-- One-time retirement of the CRM stage, independent of delivery and quote issuance.
-- The migration runs in a single transaction. Lock before selecting the active projects.
set local lock_timeout = '5s';
lock table public.quotes, public.clients, private.crm_project_archives in share mode;
lock table public.quote_followups, public.crm_leads in access exclusive mode;

-- The normal update stamps would treat this migration as a salesperson's contact.
-- Keep stage time and system audit triggers active. Preserve existing attribution,
-- and seed previously implicit follow-ups from the last actual revision.
alter table public.quote_followups disable trigger followup_stamp;
alter table public.crm_leads disable trigger crm_leads_stamp;

with active as (
  select q.project_id, q.owner_id, q.created_at,
    bool_or(q.sent_on is not null) over (partition by q.project_id) as sent,
    row_number() over (partition by q.project_id order by q.created_at desc,q.id desc) as rn
  from public.quotes q join public.clients c on c.id=q.client_id
  where c.deleted_at is null and q.deleted_at is null and not q.is_test
    and not exists (select from private.crm_project_archives a where a.project_id=q.project_id)
)
insert into public.quote_followups(project_id,status,updated_at,updated_by)
select a.project_id,'prequote',a.created_at,a.owner_id
from active a left join public.quote_followups f on f.project_id=a.project_id
where a.rn=1 and (f.status='draft' or (f.project_id is null and not a.sent))
on conflict(project_id) do update set status='prequote'
where quote_followups.status='draft';

update public.crm_leads l set status='prequote'
from public.clients c where c.id=l.client_id and c.deleted_at is null and l.status='draft'
  and not exists(select from public.quotes q where q.client_id=c.id and q.deleted_at is null and not q.is_test);

alter table public.quote_followups enable trigger followup_stamp;
alter table public.crm_leads enable trigger crm_leads_stamp;
alter table public.quote_followups alter column status set default 'sizing';

-- Keep old rows in the trash untouched. New and updated rows must use a current stage.
alter table public.quote_followups add constraint quote_followups_no_draft check(status <> 'draft') not valid;
alter table public.crm_leads add constraint crm_leads_no_draft check(status <> 'draft') not valid;
alter table public.crm_leads validate constraint crm_leads_no_draft;

-- Only the first project inherits the lead stage, never its subsequent independent
-- projects. A saved follow-up or recorded delivery takes precedence in the app.
create view public.crm_initial_stages with (security_invoker=true) as
select first_project.project_id, coalesce(l.status,origin.initial_stage) as initial_stage
from (
  select distinct on (q.client_id) q.client_id,q.project_id
  from public.quotes q join public.clients c on c.id=q.client_id
  where c.deleted_at is null and q.deleted_at is null and not q.is_test
  order by q.client_id,q.created_at,q.id
) first_project
left join public.crm_leads l on l.client_id=first_project.client_id
left join lateral (
  select i.initial_stage from public.crm_intake i
  where i.client_id=first_project.client_id and i.resolution='created'
  order by i.received_at desc,i.id limit 1
) origin on true
where coalesce(l.status,origin.initial_stage) not in ('draft','accepted','rejected')
  and not exists(select from public.quote_followups f where f.project_id=first_project.project_id);

revoke all on public.crm_initial_stages from public,anon,authenticated;
grant select on public.crm_initial_stages to authenticated;
