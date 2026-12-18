-- Only a verified server-side delivery may create WhatsApp intakes.
alter table public.crm_messages add column channel text not null default 'launchpro'
 check(channel in ('launchpro','whatsapp'));
alter table public.crm_messages add column ad_ref text;
alter table public.crm_voice_clips add column media_type text not null default 'audio/mpeg'
 check (media_type in ('audio/ogg','audio/mpeg','audio/mp4','audio/aac','audio/amr'));
create or replace view public.crm_inbox with (security_invoker=true) as
 select distinct on (i.client_id) i.client_id,m.sent_at,m.outgoing,left(m.body,140) preview,m.attachment,
 count(*) over (partition by i.client_id)::integer messages,
 count(*) filter(where m.has_audio) over (partition by i.client_id)::integer audios,m.channel
 from public.crm_messages m join public.crm_intake i on i.id=m.intake_id
 where i.client_id is not null
 order by i.client_id,m.sent_at desc,m.position desc,m.id desc;

create function public.crm_incoming_whatsapp(event jsonb, reviewer uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare
 sender text:=event->>'phone'; mid text:=event->>'id'; tid text:=event->>'thread';
 ref text; matched uuid; matches integer; received timestamptz:=(event->>'sent')::timestamptz;
 ad text:=coalesce(event->>'ad',''); clip bytea; candidate public.crm_intake%rowtype;
begin
 if sender !~ '^[1-9][0-9]{7,14}$' or not exists(select 1 from public.profiles where id=reviewer and role='admin') then
  raise exception 'invalid routing';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(sender,0));
 if exists(select 1 from public.crm_messages where id=mid) then return; end if;
 select count(*),(array_agg(c.id))[1] into matches,matched from public.clients c
 where c.deleted_at is null and regexp_replace(c.details->>'phone','[^0-9]','','g')
 in (sender,case when sender ~ '^569[0-9]{8}$' then right(sender,9) end);
 if matches<>1 then matched:=null;end if;
 select * into candidate from public.crm_intake
 where id like 'SVX-WA-%' and customer->>'phone'='+'||sender and
 (resolution is null or (matched is not null and client_id=matched))
 order by received_at desc limit 1 for update;
 if found then
  ref:=candidate.id;
 else
  ref:='SVX-WA-'||mid;
  insert into public.crm_intake(id,client_id,reviewer_id,reason,resolution,resolved_at,received_at,initial_stage,customer,solar)
  values(ref,matched,case when matched is null then reviewer end,
   case when matches>1 then 'match' when matches=0 then 'unassigned' end,
   case when matched is not null then 'linked' end,case when matched is not null then now() end,received,'new',
   jsonb_build_object('name',coalesce(nullif(event->>'name',''),'+'||sender),'email','','phone','+'||sender,
    'commune','','region','','address','','bill',0),
   jsonb_build_object('source',case when ad<>'' then 'Meta Ads' else 'WhatsApp' end,'form','WhatsApp','channel','whatsapp',
    'owner','','stage','Mensaje de WhatsApp','state','open','value',0,'loss','','intent','','spend','','site','',
    'tags','[]'::jsonb,'invalidWhatsapp',false,'campaign','','ad',ad,'content',coalesce(event->>'headline',''),
    'note',coalesce(nullif(left(event->>'body',900),''),'Mensaje con adjunto')));
 end if;
 insert into public.crm_messages(id,intake_id,thread_id,sent_at,position,outgoing,body,attachment,has_audio,channel,ad_ref)
 values(mid,ref,tid,received,(event->>'position')::integer,false,event->>'body',event->>'attachment',
  event?'audio','whatsapp',nullif(ad,''));
 if event?'audio' then
  clip:=decode(event->>'audio','base64');
  insert into public.crm_voice_clips(message_id,content,checksum,media_type) values(mid,clip,event->>'checksum',event->>'mime');
 end if;
end;$$;
revoke all on function public.crm_incoming_whatsapp(jsonb,uuid) from public,anon,authenticated;
grant execute on function public.crm_incoming_whatsapp(jsonb,uuid) to service_role;
