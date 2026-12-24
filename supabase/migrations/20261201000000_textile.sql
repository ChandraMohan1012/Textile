create schema textile;
create role textile_api nologin nobypassrls;
grant textile_api to postgres;
grant usage on schema textile to textile_api;
set search_path=textile,pg_catalog;
create table moderators(uid uuid primary key references auth.users);
alter table moderators enable row level security;
create policy moderator_check on moderators for select to textile_api using(uid=current_setting('app.uid',true)::uuid);
grant select on moderators to textile_api;

create table businesses (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  name text not null,
  phone text not null,
  address text not null,
  city text not null,
  logo_path text,
  timezone text not null,
  default_unit text not null check (default_unit in ('kg','piece')),
  pilot boolean not null
);
alter table businesses enable row level security;
create policy scoped on businesses to textile_api using (id=nullif(current_setting('app.tenant',true),'')::uuid) with check (id=nullif(current_setting('app.tenant',true),'')::uuid);
create table members (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  user_id uuid not null references auth.users,
  role text not null,
  active boolean not null,
  locale text not null,
  preferences jsonb not null,
  unique(business_id,user_id), check(role in ('owner','staff','accountant'))
);
alter table members enable row level security;
create policy scoped on members to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table invites (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  email text not null,
  role text not null,
  token_digest text not null,
  expires timestamptz not null,
  accepted_at timestamptz
);
alter table invites enable row level security;
create policy scoped on invites to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table parties (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  name text not null,
  phone text not null,
  company text,
  address text,
  buys boolean not null,
  supplies boolean not null,
  archived boolean not null,
  preferences jsonb not null
);
alter table parties enable row level security;
create policy scoped on parties to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table materials (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  fibre text not null,
  category text not null,
  colour text not null,
  grade text not null,
  archived boolean not null
);
alter table materials enable row level security;
create policy scoped on materials to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table rates (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  material uuid not null,
  foreign key(business_id,material) references materials(business_id,id),
  party uuid,
  foreign key(business_id,party) references parties(business_id,id),
  side text not null,
  unit text not null check (unit in ('kg','piece')),
  price bigint not null check (price>=0),
  effective timestamptz not null
);
create index on rates(business_id,material);
create index on rates(business_id,party);
alter table rates enable row level security;
create policy scoped on rates to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table drafts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  author uuid not null references auth.users,
  party uuid not null,
  foreign key(business_id,party) references parties(business_id,id),
  kind text not null,
  lines jsonb not null,
  state text not null
);
create index on drafts(business_id,party);
alter table drafts enable row level security;
create policy scoped on drafts to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table batches (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  reference text not null,
  supplier uuid not null,
  foreign key(business_id,supplier) references parties(business_id,id),
  unit text not null check (unit in ('kg','piece')),
  received numeric(15,3) not null check (received>=0),
  received_at timestamptz not null,
  state text not null,
  unique(business_id,reference)
);
create index on batches(business_id,supplier);
alter table batches enable row level security;
create policy scoped on batches to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table devices (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  serial text not null,
  credential_ref text not null,
  heartbeat timestamptz,
  enabled boolean not null,
  unique(serial)
);
alter table devices enable row level security;
create policy scoped on devices to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table sessions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  batch uuid not null,
  foreign key(business_id,batch) references batches(business_id,id),
  device uuid,
  foreign key(business_id,device) references devices(business_id,id),
  operator uuid not null references auth.users,
  state text not null,
  started timestamptz not null,
  ended timestamptz
);
create index on sessions(business_id,batch);
create index on sessions(business_id,device);
alter table sessions enable row level security;
create policy scoped on sessions to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table models (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  model_version text not null,
  calibration text not null,
  metrics jsonb not null,
  artifact_path text not null,
  status text not null
);
alter table models enable row level security;
create policy scoped on models to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table samples (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  garment_key text not null,
  label text not null,
  evidence text not null,
  readings jsonb not null,
  split text not null,
  calibration text not null
);
alter table samples enable row level security;
create policy scoped on samples to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table scans (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  session uuid not null,
  foreign key(business_id,session) references sessions(business_id,id),
  device uuid,
  foreign key(business_id,device) references devices(business_id,id),
  event_key text not null,
  fibre text not null,
  confidence numeric(5,4) check (confidence between 0 and 1),
  model uuid,
  foreign key(business_id,model) references models(business_id,id),
  captured timestamptz not null,
  source text not null,
  state text not null,
  unique(device,event_key),unique(session,event_key)
);
create index on scans(business_id,session);
create index on scans(business_id,device);
create index on scans(business_id,model);
alter table scans enable row level security;
create policy scoped on scans to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table corrections (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  scan uuid not null,
  foreign key(business_id,scan) references scans(business_id,id),
  replacement text,
  reason text not null,
  reviewer uuid not null references auth.users
);
create index on corrections(business_id,scan);
alter table corrections enable row level security;
create policy scoped on corrections to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table lots (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  batch uuid not null,
  foreign key(business_id,batch) references batches(business_id,id),
  material uuid,
  foreign key(business_id,material) references materials(business_id,id),
  bucket text not null,
  available numeric(15,3) not null check (available>=0),
  low_limit numeric(15,3) check (low_limit>=0)
);
create index on lots(business_id,batch);
create index on lots(business_id,material);
alter table lots enable row level security;
create policy scoped on lots to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table movements (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  lot uuid not null,
  foreign key(business_id,lot) references lots(business_id,id),
  delta numeric(15,3) not null,
  kind text not null,
  operation uuid not null,
  actor uuid not null references auth.users,
  reason text,
  reversed uuid,
  foreign key(business_id,reversed) references movements(business_id,id)
);
create index on movements(business_id,lot);
create index on movements(business_id,reversed);
alter table movements enable row level security;
create policy scoped on movements to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table waste (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  movement uuid not null,
  foreign key(business_id,movement) references movements(business_id,id),
  cause text not null,
  disposition text not null
);
create index on waste(business_id,movement);
alter table waste enable row level security;
create policy scoped on waste to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table bills (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  reference text not null,
  party uuid not null,
  foreign key(business_id,party) references parties(business_id,id),
  batch uuid,
  foreign key(business_id,batch) references batches(business_id,id),
  side text not null,
  issued date not null,
  due date,
  discount bigint not null check (discount>=0),
  delivery bigint not null check (delivery>=0),
  total bigint not null check (total>=0),
  reversal uuid,
  foreign key(business_id,reversal) references bills(business_id,id),
  unique(business_id,reference)
);
create index on bills(business_id,party);
create index on bills(business_id,batch);
create index on bills(business_id,reversal);
alter table bills enable row level security;
create policy scoped on bills to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table lines (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  bill uuid not null,
  foreign key(business_id,bill) references bills(business_id,id),
  material uuid,
  foreign key(business_id,material) references materials(business_id,id),
  lot uuid,
  foreign key(business_id,lot) references lots(business_id,id),
  unit text not null check (unit in ('kg','piece')),
  quantity numeric(15,3) not null check (quantity>=0),
  rate bigint not null check (rate>=0),
  cost bigint not null check (cost>=0),
  amount bigint not null check (amount>=0),
  returned_line uuid,
  foreign key(business_id,returned_line) references lines(business_id,id),
  movement_id uuid,foreign key(business_id,movement_id) references movements(business_id,id)
);
create index on lines(business_id,bill);
create index on lines(business_id,material);
create index on lines(business_id,lot);
create index on lines(business_id,returned_line);
alter table lines enable row level security;
create policy scoped on lines to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table payments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  party uuid not null,
  foreign key(business_id,party) references parties(business_id,id),
  direction text not null,
  amount bigint not null check (amount>=0),
  method text not null,
  external_ref text,
  paid timestamptz not null,
  reversal uuid,
  foreign key(business_id,reversal) references payments(business_id,id)
);
create index on payments(business_id,party);
create index on payments(business_id,reversal);
alter table payments enable row level security;
create policy scoped on payments to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table allocations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  payment uuid not null,
  foreign key(business_id,payment) references payments(business_id,id),
  bill uuid not null,
  foreign key(business_id,bill) references bills(business_id,id),
  amount bigint not null check (amount>=0)
);
create index on allocations(business_id,payment);
create index on allocations(business_id,bill);
alter table allocations enable row level security;
create policy scoped on allocations to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table templates (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  category text not null,
  amount bigint not null check (amount>=0),
  next_due date not null,
  frequency text not null
);
alter table templates enable row level security;
create policy scoped on templates to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table expenses (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  batch uuid,
  foreign key(business_id,batch) references batches(business_id,id),
  category text not null,
  amount bigint not null check (amount>=0),
  method text not null,
  spent date not null,
  template uuid,
  foreign key(business_id,template) references templates(business_id,id)
);
create index on expenses(business_id,batch);
create index on expenses(business_id,template);
alter table expenses enable row level security;
create policy scoped on expenses to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table receipts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  number text not null,
  bill uuid,
  foreign key(business_id,bill) references bills(business_id,id),
  payment uuid,
  foreign key(business_id,payment) references payments(business_id,id),
  snapshot jsonb not null,
  issued timestamptz not null,
  unique(business_id,number)
);
create index on receipts(business_id,bill);
create index on receipts(business_id,payment);
alter table receipts enable row level security;
create policy scoped on receipts to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table exports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  requester uuid not null references auth.users,
  format text not null,
  filters jsonb not null,
  path text,
  state text not null,
  expires timestamptz not null
);
alter table exports enable row level security;
create policy scoped on exports to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table alerts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  recipient uuid not null references auth.users,
  topic text not null,
  target uuid not null,
  due timestamptz not null,
  state text not null
);
alter table alerts enable row level security;
create policy scoped on alerts to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table commands (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  actor uuid not null references auth.users,
  key uuid not null,
  payload_digest text not null,
  result_ref uuid not null,
  unique(business_id,actor,key), response jsonb
);
alter table commands enable row level security;
create policy scoped on commands to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table audit (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  actor uuid references auth.users,
  action text not null,
  target uuid not null,
  reason text,
  operation uuid not null
);
alter table audit enable row level security;
create policy scoped on audit to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table outbox (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  sequence bigint not null,
  topic text not null,
  target uuid not null,
  delivered timestamptz,
  unique(business_id,sequence)
);
alter table outbox enable row level security;
create policy scoped on outbox to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table profiles (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  display_name text not null,
  city text not null,
  business_type text not null,
  buys boolean not null,
  sells boolean not null,
  contact text not null,
  verification text not null,
  visible boolean not null,
  unique(business_id)
);
alter table profiles enable row level security;
create policy scoped on profiles to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table quotes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  material uuid not null,
  foreign key(business_id,material) references materials(business_id,id),
  unit text not null check (unit in ('kg','piece')),
  price bigint not null check (price>=0),
  minimum numeric(15,3) not null check (minimum>=0),
  city text not null,
  terms text not null,
  expires timestamptz not null,
  state text not null,
  previous uuid,
  foreign key(business_id,previous) references quotes(business_id,id)
);
create index on quotes(business_id,material);
create index on quotes(business_id,previous);
alter table quotes enable row level security;
create policy scoped on quotes to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table listings (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  lot uuid not null,
  foreign key(business_id,lot) references lots(business_id,id),
  quantity numeric(15,3) not null check (quantity>=0),
  asking bigint not null check (asking>=0),
  city text not null,
  photos jsonb not null,
  state text not null
);
create index on listings(business_id,lot);
alter table listings enable row level security;
create policy scoped on listings to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table enquiries (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  listing uuid not null,
  foreign key(business_id,listing) references listings(business_id,id),
  buyer_business uuid not null,
  quantity numeric(15,3) not null check (quantity>=0),
  desired date not null,
  note text,
  state text not null,
  foreign key(buyer_business) references businesses
);
create index on enquiries(business_id,listing);
alter table enquiries enable row level security;
create policy scoped on enquiries to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create table cases (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1,
  business_id uuid not null references businesses,
  unique(business_id,id),
  reporter uuid not null references auth.users,
  target uuid not null,
  kind text not null,
  reason text not null,
  reviewer uuid references auth.users,
  decision text,
  resolved timestamptz
);
alter table cases enable row level security;
create policy scoped on cases to textile_api using (business_id=nullif(current_setting('app.tenant',true),'')::uuid) with check (business_id=nullif(current_setting('app.tenant',true),'')::uuid);
create unique index active_session on sessions(device) where state in ('open','paused');
create index on members(user_id,active);
create index on bills(business_id,due);
create index on quotes(city,unit,state,expires);
grant select,insert,update on all tables in schema textile to textile_api;
revoke insert,update on moderators from textile_api;
revoke update on audit,movements,receipts,corrections from textile_api;
revoke all on schema textile from public,anon,authenticated;
create table public.textile_changes(business_id uuid primary key, revision bigint not null);
alter table public.textile_changes enable row level security;
revoke all on public.textile_changes from anon,authenticated;
grant select on public.textile_changes to authenticated;
grant select,insert,update on public.textile_changes to textile_api;
create policy publish_revision on public.textile_changes to textile_api using(business_id=current_setting('app.tenant')::uuid);
create function textile.can_watch(b uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from textile.members where business_id=b and active and user_id=auth.uid()) $$;
revoke all on function textile.can_watch(uuid) from public;
grant execute on function textile.can_watch(uuid) to authenticated;
create policy subscribe on public.textile_changes for select to authenticated using(textile.can_watch(business_id));
do $$ begin if exists(select from pg_publication where pubname='supabase_realtime') then
 alter publication supabase_realtime add table public.textile_changes;
end if; end $$;
reset search_path;create function textile.market(op text, d jsonb) returns setof jsonb language sql stable security definer set search_path=textile,pg_catalog as $$
select jsonb_build_object('business',p.business_id,'name',p.display_name,'contact',p.contact,'city',p.city)||x.fields
from profiles p cross join lateral (
 select '{}'::jsonb fields,0::bigint price where op='discover'
 union all
 select jsonb_build_object('quote',q.id,'price',q.price,'terms',q.terms,'expires',q.expires,'updated',q.created_at,'unit',q.unit,'minimum',q.minimum),q.price
 from quotes q join materials m on m.id=q.material where op='compare' and p.buys and q.business_id=p.business_id and q.state='active' and q.expires>now()
 and q.unit=d->>'unit' and q.city=d->>'city' and q.minimum<=(d->>'quantity')::numeric
 and (m.fibre,m.category,m.colour,m.grade)=(d->>'fibre',d->>'category',d->>'colour',d->>'grade')
 union all
 select jsonb_build_object('listing',s.id,'quantity',s.quantity,'asking',s.asking,'unit',b.unit,'fibre',m.fibre,'grade',m.grade,'colour',m.colour,'category',m.category),0
 from listings s join lots l on l.id=s.lot join batches b on b.id=l.batch join materials m on m.id=l.material
 where op='listings' and p.sells and s.business_id=p.business_id and s.state='active' and l.available>=s.quantity
) x where p.visible and p.verification!='suspended' order by price desc limit 100
$$;
revoke all on function textile.market(text,jsonb) from public;
grant execute on function textile.market(text,jsonb) to textile_api;
