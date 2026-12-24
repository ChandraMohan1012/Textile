set search_path=textile,pg_catalog;
alter table payments add column refund_bill uuid,add foreign key (business_id,refund_bill) references bills(business_id,id);
create unique index one_payment_reversal on payments(business_id,reversal) where reversal is not null;
create unique index unique_release on models(business_id,model_version);
create unique index one_active_model on models(business_id) where status='approved';
create index scan_session_time on scans(business_id,session,captured);
create index command_rate on commands(actor,business_id,created_at);
create unique index reminder_identity on alerts(business_id,recipient,target,topic);
create table closings(id uuid primary key default gen_random_uuid(),business_id uuid not null references businesses,period date not null,summary jsonb not null,created_at timestamptz default now(),unique(business_id,period));
alter table closings enable row level security;
create policy closing_scope on closings to textile_api using(business_id=current_setting('app.tenant',true)::uuid);
grant insert,select on closings to textile_api;
create view balances with(security_invoker=true) as
select b.*,b.total
-coalesce((select sum(total) from bills where reversal=b.id),0)
-coalesce((select sum(a.amount) from allocations a join payments p on p.id=a.payment where a.bill=b.id and not exists(select from payments r where r.reversal=p.id)),0)
+coalesce((select sum(p.amount) from payments p where refund_bill=b.id and not exists(select from payments r where r.reversal=p.id)),0) balance
from bills b where side!='return';
grant select on balances to textile_api;
create table public.tms_market_revision(singleton boolean primary key default true check(singleton),revision bigint not null);
insert into public.tms_market_revision values(true,0);
alter table public.tms_market_revision enable row level security;
revoke all on public.tms_market_revision from anon,authenticated;
grant select on public.tms_market_revision to authenticated;
create policy market_changes on public.tms_market_revision for select to authenticated using(true);
create function textile.refresh_market() returns trigger language plpgsql security definer set search_path='' as $$
begin update public.tms_market_revision set revision=revision+1;return null;end$$;
revoke all on function textile.refresh_market() from public;
do $$declare t text;begin
foreach t in array array['quotes','profiles','listings','enquiries'] loop
 execute format('create trigger market_changed after insert or update on textile.%I for each row execute function textile.refresh_market()',t);
end loop;
if exists(select from pg_publication where pubname='supabase_realtime') then
alter publication supabase_realtime add table public.tms_market_revision;
end if; end$$;
create function textile.my_businesses() returns table(id uuid,name text,role text) language sql stable security definer set search_path='' as $$
select b.id,b.name,m.role from textile.members m join textile.businesses b on b.id=m.business_id where m.active and m.user_id=current_setting('app.uid')::uuid$$;
revoke all on function textile.my_businesses() from public;
grant execute on function textile.my_businesses() to textile_api;
reset search_path;
