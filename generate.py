from pathlib import Path
import re
sql=["""create schema textile;
create role textile_api nologin nobypassrls;
grant textile_api to postgres;
grant usage on schema textile to textile_api;
set search_path=textile,pg_catalog;
create table moderators(uid uuid primary key references auth.users);
alter table moderators enable row level security;
create policy moderator_check on moderators for select to textile_api using(uid=current_setting('app.uid',true)::uuid);
grant select on moderators to textile_api;
"""]
types=dict(a='uuid',u='text',b='boolean',t='timestamptz',d='date',p='bigint',q='numeric(15,3)',n='numeric(5,4)',j='jsonb',x='uuid',i='bigint')
for row in open('schema.txt'):
 if row.startswith('#'):continue
 name,_,fields=row.split('|')
 cols=['id uuid primary key default gen_random_uuid()','created_at timestamptz not null default clock_timestamp()','version bigint not null default 1']
 if name!='businesses':cols+=['business_id uuid not null references businesses','unique(business_id,id)']
 idx=[]
 for f in fields.split():
  k,_,v=f.rstrip('?').partition(':')
  if k=='version':k='model_version'
  if k=='user':k='user_id'
  typ='uuid' if v.startswith('@') else types.get(v,'text')
  c=k+' '+typ+('' if f.endswith('?') else ' not null')
  if v=='a':c+=' references auth.users'
  if v=='u':c+=f" check ({k} in ('kg','piece'))"
  if v=='n':c+=f' check ({k} between 0 and 1)'
  if v in ('p','q') and k!='delta':c+=f' check ({k}>=0)'
  cols.append(c)
  if v.startswith('@'):
   cols.append(f'foreign key(business_id,{k}) references {v[1:]}(business_id,id)')
   idx.append(f'create index on {name}(business_id,{k});')
 extra={'members':"unique(business_id,user_id), check(role in ('owner','staff','accountant'))",'commands':'unique(business_id,actor,key), response jsonb','profiles':'unique(business_id)','scans':'unique(device,event_key),unique(session,event_key)','devices':'unique(serial)','batches':'unique(business_id,reference)','outbox':'unique(business_id,sequence)','receipts':'unique(business_id,number)','enquiries':'foreign key(buyer_business) references businesses','bills':'unique(business_id,reference)','lines':'movement_id uuid,foreign key(business_id,movement_id) references movements(business_id,id)'}
 if name in extra:cols.append(extra[name])
 sql.append('create table '+name+' (\n  '+',\n  '.join(cols)+'\n);')
 sql+=idx
 key='id' if name=='businesses' else 'business_id'
 scope=key+"=nullif(current_setting('app.tenant',true),'')::uuid"
 sql.append(f"""alter table {name} enable row level security;
create policy scoped on {name} to textile_api using ({scope}) with check ({scope});""")
sql.append("""create unique index active_session on sessions(device) where state in ('open','paused');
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
reset search_path;""")
Path('supabase/migrations/20261201000000_textile.sql').write_text('\n'.join(sql))
with Path('supabase/migrations/20261201000000_textile.sql').open('a') as file: file.write(open('market.sql').read())
