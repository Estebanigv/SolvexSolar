-- One decision per commercial project, anchored to the revision under review.
create table public.crm_quote_reviews (
  project_id uuid primary key,
  quote_id uuid not null unique references public.quotes(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id),
  observer_id uuid not null references public.profiles(id),
  reason text not null check (btrim(reason) <> ''),
  decision_note text check (length(decision_note) between 1 and 1500 and decision_note ~ '[^[:space:]]'),
  reviewed_at timestamptz,
  check (reviewer_id <> observer_id),
  check ((decision_note is null) = (reviewed_at is null))
);
create index crm_quote_reviews_reviewer on public.crm_quote_reviews(reviewer_id);
create index crm_quote_reviews_observer on public.crm_quote_reviews(observer_id);
alter table public.crm_quote_reviews enable row level security;
revoke all on public.crm_quote_reviews from public, anon, authenticated;
grant select, update(decision_note) on public.crm_quote_reviews to authenticated;
create policy review_read on public.crm_quote_reviews for select to authenticated using (
  (select private.current_role()) = 'admin' and (select private.crm_can_view_all())
  and (select auth.uid()) in (reviewer_id,observer_id)
  and exists (select from public.quotes q join public.clients c on c.id=q.client_id
    where q.id=quote_id and q.project_id=crm_quote_reviews.project_id and not q.is_test
      and q.deleted_at is null and c.deleted_at is null)
);
create policy review_finish on public.crm_quote_reviews for update to authenticated
 using (reviewer_id=(select auth.uid()) and reviewed_at is null)
 with check (reviewer_id=(select auth.uid()) and reviewed_at is not null);

create function private.finish_quote_review() returns trigger
language plpgsql security invoker set search_path='' as $$
declare customer_id uuid;
begin
  new.decision_note := btrim(new.decision_note);
  new.reviewed_at := now();
  select q.client_id into strict customer_id from public.quotes q where q.id=new.quote_id;
  perform 1 from public.crm_contact_profiles where client_id=customer_id for update;
  if not exists (
    select from public.crm_quote_reviews r join public.quotes q on q.id=r.quote_id
    where q.client_id=customer_id and r.project_id<>new.project_id and r.reviewed_at is null
  ) then
    update public.crm_contact_profiles set tags=array_remove(tags,'Revisar cotización')
      where client_id=customer_id and 'Revisar cotización'=any(tags);
  end if;
  return new;
end $$;
revoke all on function private.finish_quote_review() from public, anon, authenticated;
create trigger finish_review before update on public.crm_quote_reviews
 for each row execute function private.finish_quote_review();

-- Resolve candidates afresh through the caller's policies. A matching phone or
-- document is evidence to inspect, never permission to merge two records.
create view public.crm_quote_review_queue with (security_invoker=true) as
with review as materialized (
  select r.*,q.client_id,substring(regexp_replace(c.details->>'phone','[^0-9]','','g')
    from '^(?:56)?([0-9]{9})$') as phone
  from public.crm_quote_reviews r join public.quotes q on q.id=r.quote_id
  join public.clients c on c.id=q.client_id
), versions as materialized (
  select q.project_id,q.id,q.payload->>'folio' as folio,q.created_at,q.issued_at
  from review r join public.quotes q on q.project_id=r.project_id and q.client_id=r.client_id
  where not q.is_test and q.deleted_at is null
), chats as materialized (
  select i.client_id,case when i.client_id is null then i.id end as pending_id,
    substring(regexp_replace(i.customer->>'phone','[^0-9]','','g') from '^(?:56)?([0-9]{9})$') as phone,
    substring(regexp_replace(c.details->>'phone','[^0-9]','','g') from '^(?:56)?([0-9]{9})$') as client_phone,
    coalesce(c.details->>'name',i.customer->>'name') as name,
    case when m.outgoing and m.attachment in ('document','other')
      then substring(m.body from 'SVX-[0-9]{4}-[0-9]{6}\M') end as ref
  from public.crm_intake i join public.crm_messages m on m.intake_id=i.id
  left join public.clients c on c.id=i.client_id and c.deleted_at is null
  where exists (select from review) and (c.id is not null or
    (i.client_id is null and i.resolution is null and i.chat_review_by is not null and m.channel='launchpro'))
), sources as (
  select r.project_id,coalesce(h.client_id::text,h.pending_id) as id,h.client_id is not null as linked,
    coalesce(h.client_id=r.client_id,false) as verified,max(h.name) as name,max(v.folio) as folio
  from review r cross join chats h left join versions v on v.project_id=r.project_id and v.folio=h.ref
  where h.client_id=r.client_id or r.phone in (h.phone,h.client_phone) or v.id is not null
  group by r.project_id,h.client_id,h.pending_id,r.client_id
)
select r.project_id,r.quote_id,r.client_id,r.reason,r.reviewed_at,r.decision_note,
  r.reviewer_id=(select auth.uid()) as can_review,
  (select jsonb_agg(to_jsonb(v)-'project_id' order by v.created_at desc,v.id desc)
    from versions v where v.project_id=r.project_id) as versions,
  coalesce((select jsonb_agg(to_jsonb(s)-'project_id' order by s.verified desc nulls last,s.id)
    from sources s where s.project_id=r.project_id),'[]'::jsonb) as chats
from review r;
revoke all on public.crm_quote_review_queue from public, anon, authenticated;
grant select on public.crm_quote_review_queue to authenticated;
