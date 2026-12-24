create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;
create or replace function textile.dispatch_reminders() returns integer language plpgsql security definer
set search_path='' set timezone='Asia/Kolkata' as $$
declare row_item record; req bigint; dispatched integer:=0;
begin
 if not pg_try_advisory_xact_lock(77453192) then return 0; end if;
 update textile.push_jobs j set state=case when r.status_code between 200 and 299 then 'sent'
 when attempts>=3 or (r.status_code between 400 and 499 and r.status_code<>429) then 'failed' else 'queued' end,
 next_try=now()+interval '5 minutes'
 from net._http_response r where r.id=j.request_id and j.state='sending';
 update textile.push_jobs set state=case when attempts>=3 then 'failed' else 'queued' end where state='sending' and next_try<now();
 if not exists(select 1 from textile.push_devices where enabled) then return 0;end if;
 insert into textile.push_jobs(device,topic,target,cycle)
 select device,topic,target,cycle from textile.push_candidates on conflict do nothing;
 for row_item in
 select distinct on(j.device) j.device,c.token,c.locale from textile.push_jobs j
 join textile.push_candidates c using(device,topic,target,cycle)
 where j.state='queued' and j.next_try<=now() and j.attempts<3 order by j.device,j.next_try limit 50
 loop
  req:=net.http_post(url:='https://ntfy.sh/',body:=jsonb_build_object('topic',row_item.token,'title','TMS','message',
  case when row_item.locale='ta' then 'புதிய நினைவூட்டல்கள் உள்ளன. TMS செயலியைத் திறக்கவும்.' else 'Open TMS to review your reminders.' end),timeout_milliseconds:=6000);
  update textile.push_jobs set request_id=req,attempts=attempts+1,state='sending',next_try=now()+interval '10 minutes'
  where device=row_item.device and state='queued' and next_try<=now() and cycle=current_date;
  dispatched:=dispatched+1;
 end loop;
 delete from textile.push_jobs where cycle<current_date-30;
 return dispatched;
end $$;
revoke all on function textile.dispatch_reminders() from public,anon,authenticated,textile_api;
select cron.schedule('tms-reminders','*/5 * * * *','select textile.dispatch_reminders()');
