create function textile.market(op text, d jsonb) returns setof jsonb language sql stable security definer set search_path=textile,pg_catalog as $$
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
