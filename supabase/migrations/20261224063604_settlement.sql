set search_path=textile,pg_catalog;
-- Calculate allocations in integer paise. Subtract rounded cumulative totals
-- so every bill reconciles exactly even for fractional or zero-value lines.
create view settlement with (security_invoker=true) as
with weights as (
select l.id,l.business_id,l.bill,l.amount,b.discount,b.delivery,
case when sum(l.amount) over(partition by l.bill)>0 then l.amount else 1 end w
from lines l join bills b on b.id=l.bill where b.side in ('sale','purchase')
), running as (
select *,sum(w) over(partition by bill order by id) cum,sum(w) over(partition by bill) denom from weights
), charges as (
select id,business_id,bill,amount,
(round(discount*cum/denom)-round(discount*(cum-w)/denom))::bigint discount_share,
(round(delivery*cum/denom)-round(delivery*(cum-w)/denom))::bigint delivery_share
from running)
select *,amount-discount_share+delivery_share net from charges;
grant select on settlement to textile_api;
create table push_devices(
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null,user_id uuid not null, token text not null,
 enabled boolean not null default true, updated_at timestamptz default now(),
 unique(business_id,user_id,token),
 foreign key(business_id,user_id) references members(business_id,user_id));
alter table push_devices enable row level security;
create policy push_self on push_devices to textile_api using
 (business_id=current_setting('app.tenant')::uuid and user_id=current_setting('app.uid')::uuid);
grant select,insert,update on push_devices to textile_api;
create table push_jobs(
 id uuid primary key default gen_random_uuid(),device uuid not null references push_devices on delete cascade,
 topic text not null,target uuid not null,cycle date not null,attempts integer not null default 0,
 request_id bigint,next_try timestamptz not null default now(),state text not null default 'queued',
 unique(device,topic,target,cycle));
alter table push_jobs enable row level security;
revoke all on push_jobs from public,anon,authenticated,textile_api;
create function textile.disable_push() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not new.active or new.role<>old.role then
 update textile.push_devices set enabled=false where user_id=new.user_id and business_id=new.business_id;
 end if;
 return new;
end$$;
revoke all on function textile.disable_push() from public;
create trigger revoke_push after update on members for each row execute function textile.disable_push();
create view push_candidates with (security_invoker=true) as
select d.id device,m.locale,x.topic,x.target,d.token,current_date cycle
from push_devices d join members m using(business_id,user_id)
cross join lateral (
 select id target,'due' topic from balances where business_id=d.business_id and balance>0 and due<=current_date and m.role in ('accountant','owner')
 union all select id,'low_stock' from lots where business_id=d.business_id and available<=low_limit and bucket='saleable'
 union all select id,'enquiry' from enquiries where business_id=d.business_id and state='new' and m.role='owner'
 union all select id,'unfinished' from batches where business_id=d.business_id and state='received' and received_at<now()-interval '24 hours'
 union all select id,'ageing' from lots where business_id=d.business_id and available>0 and bucket='saleable' and created_at<now()-interval '30 days'
 union all select id,'offline' from devices where business_id=d.business_id and enabled and heartbeat<now()-interval '5 minutes'
 union all select d.business_id,'daily_close' where m.preferences->>'daily_close'='true' and localtime>=time '18:00'
 union all select q.id,'market_price' from quotes q join profiles p using(business_id)
 where q.business_id<>d.business_id and q.state='active' and q.expires>now() and q.created_at>now()-interval '1 hour'
 and p.visible and p.verification<>'suspended' and m.role='owner' and m.preferences->'alerts'->>'market_price'='true'
) x
where d.enabled and m.active and coalesce(m.preferences->'alerts'->>x.topic,'true')<>'false'
and not exists(select from alerts a where a.business_id=d.business_id and a.recipient=d.user_id and a.target=x.target and a.topic=x.topic and (x.topic<>'daily_close' or a.created_at::date=current_date));
revoke all on push_candidates from public,anon,authenticated,textile_api;
reset search_path;
