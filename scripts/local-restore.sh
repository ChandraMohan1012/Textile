#!/usr/bin/env bash
# Synthetic data only. Use a private cluster with TCP disabled.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
work=$(mktemp -d /tmp/tms-restore.XXXXXXXX)
export PGHOST="$work" PGUSER=postgres PGPORT=5432
unset PGSERVICE PGHOSTADDR PGOPTIONS PGDATABASE
initdb -U postgres -D "$work/db" --no-locale -E UTF8 --auth-local=trust --auth-host=reject >/dev/null
pg_ctl -D "$work/db" -l "$work/log" -o "-k $work -c listen_addresses=''" -w start
trap 'pg_ctl -D "$work/db" -m fast -w stop' EXIT
createdb source_db
createdb restored_db
sql=(psql -Xq -v ON_ERROR_STOP=1)
"${sql[@]}" source_db <<'SQL'
create role anon;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql as $$select null::uuid$$;
SQL
# pg_net and pg_cron delivery are hosted only.
for name in textile operations audit settlement; do
  "${sql[@]}" source_db -f supabase/migrations/*_"$name".sql >/dev/null
done
"${sql[@]}" source_db <<'SQL'
insert into auth.users values(gen_random_uuid());
insert into textile.businesses(name,phone,address,city,timezone,default_unit,pilot)
values('Restore QA','000','Test','Test','Asia/Kolkata','kg',false);
insert into textile.members(business_id,user_id,role,active,locale,preferences)
select b.id,u.id,'owner',true,'ta','{}' from textile.businesses b cross join auth.users u;
SQL
pg_dump -Fc -f "$work/qa.dump" source_db
pg_restore --exit-on-error --single-transaction -d restored_db "$work/qa.dump"
for db in source_db restored_db; do
  pg_dump "$db" | sed -E '/^\\(un)?restrict /d; s/::text AS text$/::text/' >"$work/$db.sql"
done
diff -q "$work/source_db.sql" "$work/restored_db.sql"
test "$("${sql[@]}" -At restored_db -c "select count(*) from textile.members m join textile.businesses b on b.id=m.business_id join auth.users u on m.user_id=u.id where m.role='owner' and b.name='Restore QA'")" = 1
echo "PostgreSQL restore verified. Synthetic archive: $work/qa.dump"
