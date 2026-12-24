set search_path=textile,pg_catalog;
alter table scans add column event_digest text;
alter table batches add column sorted_at timestamptz;
update batches set sorted_at=created_at where state in ('sorted','lost');
create index on samples(business_id,garment_key);
create index on bills(business_id,reversal);
create index on payments(business_id,refund_bill);
create index on lines(business_id,returned_line);
create index on corrections(business_id,scan,created_at desc);
create index on lots(business_id,bucket,created_at);
create unique index single_purchase_cancel on bills(business_id,reversal) where side='purchase_return';
create index on quotes(business_id,previous);
create or replace view balances with(security_invoker=true) as
select b.*,b.total
-coalesce((select sum(total) from bills where reversal=b.id),0)
-coalesce((select sum(a.amount) from allocations a join payments p on p.id=a.payment where a.bill=b.id and not exists(select from payments r where r.reversal=p.id)),0)
+coalesce((select sum(p.amount) from payments p where refund_bill=b.id and not exists(select from payments r where r.reversal=p.id)),0) balance
from bills b where side in ('sale','purchase');
grant select on balances to textile_api;
create or replace function textile.market(op text, d jsonb) returns setof jsonb language sql stable security definer set search_path=textile,pg_catalog as $$
select jsonb_build_object('business',p.business_id,'name',p.display_name,'contact',p.contact,'city',p.city,'type',p.business_type,'verification',p.verification,'buys',p.buys,'sells',p.sells)||x.fields
from profiles p cross join lateral (
 select '{}'::jsonb fields,0::bigint price where op='discover' and (d->>'city' is null or p.city=d->>'city') and (d->>'business_type' is null or p.business_type=d->>'business_type')
 and (d->>'fibre' is null or exists(select from listings l join lots t on t.id=l.lot join materials m on m.id=t.material where l.business_id=p.business_id and l.state='active' and m.fibre=d->>'fibre') or exists(select from quotes q join materials m on m.id=q.material where q.business_id=p.business_id and q.state='active' and q.expires>now() and m.fibre=d->>'fibre'))
 union all
 select jsonb_build_object('quote',q.id,'price',q.price,'terms',q.terms,'expires',q.expires,'updated',q.created_at,'unit',q.unit,'minimum',q.minimum),q.price
 from quotes q join materials m on m.id=q.material where op='compare' and p.buys and q.business_id=p.business_id and q.state='active' and q.expires>now()
 and q.unit=d->>'unit' and q.city=d->>'city' and q.minimum<=(d->>'quantity')::numeric
 and (m.fibre,m.category,m.colour,m.grade)=(d->>'fibre',d->>'category',d->>'colour',d->>'grade')
 union all
 select jsonb_build_object('listing',s.id,'photos',s.photos,'listing_city',s.city,'quantity',s.quantity,'asking',s.asking,'unit',b.unit,'fibre',m.fibre,'grade',m.grade,'colour',m.colour,'category',m.category),0
 from listings s join lots l on l.id=s.lot join batches b on b.id=l.batch join materials m on m.id=l.material
 where op='listings' and p.sells and s.business_id=p.business_id and s.state='active' and l.available>=s.quantity and (d->>'city' is null or s.city=d->>'city')
 and (d->>'fibre' is null or m.fibre=d->>'fibre') and (d->>'grade' is null or m.grade=d->>'grade')
 and (d->>'colour' is null or m.colour=d->>'colour') and (d->>'unit' is null or b.unit=d->>'unit')
) x where p.visible and p.verification!='suspended' order by price desc,p.business_id,x.fields limit 100 offset greatest(0,coalesce((d->>'offset')::int,0))
$$;
revoke all on function textile.market(text,jsonb) from public;
grant execute on function textile.market(text,jsonb) to textile_api;

reset search_path;
create function textile.case_queue() returns setof textile.cases language sql stable security definer set search_path='' as $$
select c.* from textile.cases c where c.resolved is null and exists(select 1 from textile.moderators m where m.uid=current_setting('app.uid')::uuid) order by c.created_at limit 100
$$;
revoke all on function textile.case_queue() from public;
grant execute on function textile.case_queue() to textile_api;
