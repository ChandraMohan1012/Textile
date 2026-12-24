-- Supply a disposable QA business UUID in place of QA_UUID.
-- Tables and row images exist only within this transaction.
create temporary table recovery_rows(tab text primary key, payload jsonb) on commit drop;
create temporary table recovery_counts(tab text, n bigint) on commit drop;
do $$
declare
 tenant uuid := 'QA_UUID';
 item record;
 predicate text;
 verified boolean;
begin
 if not exists(select from textile.businesses where id=tenant and name like 'TMS QA %') then raise exception 'QA business required'; end if;
 for item in select tablename from pg_tables where schemaname='textile' and tablename not in ('moderators','invites','commands','devices') loop
  predicate:=case when item.tablename='businesses' then 'id' else 'business_id' end;
  execute format('insert into recovery_rows select %L,coalesce(jsonb_agg(to_jsonb(r)),''[]'') from textile.%I r where %I=$1',item.tablename,item.tablename,predicate) using tenant;
 end loop;
 for item in select tab from recovery_rows loop
  execute format('create temporary table %I (like textile.%I including all) on commit drop','qa_'||item.tab,item.tab);
  execute format('insert into pg_temp.%I select * from jsonb_populate_recordset(null::textile.%I,(select payload from recovery_rows where tab=$1))','qa_'||item.tab,item.tab) using item.tab;
  execute format('select coalesce(jsonb_agg(to_jsonb(r) order by r.id),''[]'')=(select coalesce(jsonb_agg(x order by x->>''id''),''[]'') from jsonb_array_elements((select payload from recovery_rows where tab=$1)) x) from pg_temp.%I r','qa_'||item.tab) into verified using item.tab;
  if not verified then raise exception 'recovery mismatch %',item.tab;end if;
  execute format('insert into recovery_counts select $1,count(*) from pg_temp.%I','qa_'||item.tab) using item.tab;
 end loop;
 if exists(select 1 from qa_lots l where available<>coalesce((select sum(delta) from qa_movements where lot=l.id),0)) then raise exception 'movement mismatch';end if;
 if exists(select 1 from qa_allocations a left join qa_bills b on b.id=a.bill left join qa_payments p on p.id=a.payment where b.id is null or p.id is null or b.party<>p.party) then raise exception 'allocation mismatch';end if;
end $$;
select count(*) restored_tables, sum(n) restored_rows, count(*) filter(where n>0) populated_tables from recovery_counts;
