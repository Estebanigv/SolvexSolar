-- A test is only deliverable when explicitly enrolled for a fixed owner and recipient.
create table private.quote_mail_trials(
 quote_id uuid primary key references public.quotes(id) on delete cascade,
 owner_id uuid not null,recipient text not null
);
revoke all on private.quote_mail_trials from public,anon,authenticated;

do $migration$
declare
 body text:=pg_get_functiondef('private.quote_mail_command(text,text,uuid,text,text)'::regprocedure);
begin
 if strpos(body,'or q.is_test or q.issued_at is null')=0 then raise exception 'Unexpected mail command';end if;
 body:=replace(body,'or q.is_test or q.issued_at is null',$guard$or q.issued_at is null
   or (q.is_test and not exists(
    select from private.quote_mail_trials t join public.profiles p on p.id=t.owner_id
    where t.quote_id=q.id and t.owner_id=owner_user and t.owner_id=q.owner_id and p.role='admin'
     and t.recipient=q.payload#>>'{input,customer,email}' and (customer or auth.uid()=t.owner_id)
     and q.payload#>>'{input,isTest}'='true'
   ))$guard$);
 body:=replace(body,'if p_action=''review'' then',$check$
 if q.is_test and p_action='reserve' and exists(select from public.quote_mail_events where quote_id=q.id and failed_at is null)
  then return '{"error":"changed"}'; end if;
 if p_action='review' then$check$);
 execute body;
end $migration$;
