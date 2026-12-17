-- Form submissions enter the existing review queue, never the sales pipeline directly.
-- Configure the reviewer and the SHA-256 digest of an independent random server key
-- out of band. No access to CRM data is given to the website.
create schema solvex_ingress;
revoke all on schema solvex_ingress from public,anon,authenticated;
grant usage on schema solvex_ingress to anon;
create table private.website_inbox (
 singleton boolean primary key default true check(singleton),
 reviewer_id uuid not null references public.profiles(id),
 digest bytea not null check(octet_length(digest)=32)
);
revoke all on private.website_inbox from public,anon,authenticated;
alter table private.website_inbox enable row level security;

create function solvex_ingress.accept_form(submission jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare
 reviewer uuid;
 submitted_key text:=current_setting('request.headers',true)::jsonb->>'x-solvex-form';
 ref text:=submission->>'reference';
 person jsonb:=submission->'customer';
 info jsonb:=submission->'solar';
 phone text:=regexp_replace(person->>'phone','[^0-9]','','g');
 received timestamptz;
 duplicate boolean;
 fingerprint text;
begin
 select c.reviewer_id into reviewer from private.website_inbox c
 join public.profiles p on p.id=c.reviewer_id and p.role='admin'
 where length(submitted_key)=64 and c.digest=sha256(convert_to(submitted_key,'UTF8'));
 if reviewer is null then raise insufficient_privilege; end if;
 -- Authenticated health check for the hosting server. No data returned.
 if submission='{"probe":true}'::jsonb then return 'ready'; end if;
 if (octet_length(submission::text)<=24000 and ref ~ '^SVX-WEB-[0-9]{8}-[A-F0-9]{6,32}$'
     and submission->>'consent'='true' and submission->>'received' is not null
     and jsonb_typeof(person)='object' and jsonb_typeof(info)='object'
     and length(trim(person->>'name')) between 2 and 120
     and length(phone) between 8 and 15
     and length(person->>'email') <= 180 and person->>'email' like '%_@_%'
     and length(person->>'region') between 1 and 100
     and length(person->>'commune') between 1 and 100
     and (person->>'bill')::int between 0 and 100000000
     and (info->>'attachments')::int between 0 and 3) is not true
 then raise exception 'Invalid submission' using errcode='22023'; end if;
 received:=(submission->>'received')::timestamptz;
 if not isfinite(received) or received>now()+interval '10 minutes' then raise exception 'Invalid time'; end if;
 fingerprint:=encode(sha256(convert_to(submission::text,'UTF8')),'hex');
 select exists(
  select from public.clients c where
   lower(trim(c.details->>'email'))=lower(trim(person->>'email')) or
   right(regexp_replace(c.details->>'phone','[^0-9]','','g'),9)=right(phone,9)
  union all
  select from public.crm_intake i where i.resolution is null and
   (lower(trim(i.customer->>'email'))=lower(trim(person->>'email')) or
   right(regexp_replace(i.customer->>'phone','[^0-9]','','g'),9)=right(phone,9))
 ) into duplicate;
 insert into public.crm_intake(id,reviewer_id,reason,received_at,initial_stage,customer,solar)
 values(ref,reviewer,case when duplicate then 'match' else 'unassigned' end,received,'new',
  jsonb_build_object('name',person->>'name','email',person->>'email','phone',phone,
    'commune',person->>'commune','region',person->>'region','address','','bill',(person->>'bill')::int),
  jsonb_build_object('source','solvexsolar.cl','form','Solicitud web','channel','website',
   'owner','','stage','Solicitud web','state','open','value',0,'loss','','intent','',
   'tags','[]'::jsonb,'invalidWhatsapp',false,'fingerprint',fingerprint,
   'attachments',(info->>'attachments')::int,'spend',coalesce(info->>'spend',''),
   'site',coalesce(info->>'site',''),'connection',info->>'connection',
   'service',info->>'service','landing',info->>'landing','medium',info->>'medium',
   'campaign',coalesce(info->>'campaign',''),'ad',coalesce(info->>'ad',''),
   'content',coalesce(info->>'content',''),'note',coalesce(info->>'note','')))
 on conflict (id) do nothing;
 if not found and not exists(select 1 from public.crm_intake where id=ref and solar->>'fingerprint'=fingerprint)
 then raise exception 'Reference conflict' using errcode='23505'; end if;
 return ref;
end $$;
revoke all on function solvex_ingress.accept_form(jsonb) from public,authenticated,anon;
grant execute on function solvex_ingress.accept_form(jsonb) to anon;
create function public.receive_solvex_website(submission jsonb) returns text
language sql security invoker set search_path='' as $$ select solvex_ingress.accept_form(submission) $$;
revoke all on function public.receive_solvex_website(jsonb) from public,authenticated,anon;
grant execute on function public.receive_solvex_website(jsonb) to anon;
