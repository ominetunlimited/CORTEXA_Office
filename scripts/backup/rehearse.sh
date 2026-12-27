#!/usr/bin/env bash
# Local rehearsal: real Postgres, a stand-in for R2 and for file storage (moto). Run as root or postgres.
# Needs: PostgreSQL 16 binaries, gpg, aws CLI, moto_server.
set -euo pipefail
cd "$(dirname "$0")/../.."
BIN=${PGBIN:-/usr/lib/postgresql/16/bin}; PORT=54329
d=$(mktemp -d); chmod 755 "$d"
as_pg() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$d"
as_pg "$BIN/initdb -D $d/pg -U postgres -A trust >/dev/null && $BIN/pg_ctl -D $d/pg -o '-p $PORT -k $d' -l $d/pg.log -w start >/dev/null"
moto_server -p 54330 >"$d/moto.log" 2>&1 & MOTO=$!
trap 'kill $MOTO 2>/dev/null; as_pg "$BIN/pg_ctl -D $d/pg -w stop >/dev/null" || true; rm -rf "$d"' EXIT
sleep 2
url() { echo "postgresql://postgres@localhost:$PORT/$1"; }
P="$BIN/psql"
for db in source target; do
  $P "$(url postgres)" -qc "create database $db"
  # roles belong to the whole server, so only the first database creates them
  if [ $db = source ]; then cat supabase/tests/prelude.sql; else grep -v '^create role' supabase/tests/prelude.sql; fi | $P "$(url $db)" -q -v ON_ERROR_STOP=1 >/dev/null
  $P "$(url $db)" -qc "create table if not exists auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), provider text)"
  for f in supabase/migrations/*.sql; do $P "$(url $db)" -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>"$d/mig.log" || { echo "$f"; cat "$d/mig.log"; exit 1; }; done
done
$P "$(url source)" -q -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
insert into auth.users (id, email, email_confirmed_at) values ('11111111-1111-4111-8111-111111111111','rehearsal@example.org', now());
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.create_organisation('Rehearsal Org','business');
SQL
export AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test
export R2_ENDPOINT=http://localhost:54330 R2_BUCKET=backups-r2
export FILES_S3_ENDPOINT=http://localhost:54330 FILES_S3_ACCESS_KEY_ID=test FILES_S3_SECRET_ACCESS_KEY=test FILES_S3_REGION=us-east-1
aws s3 mb s3://backups-r2 --endpoint-url $R2_ENDPOINT --region us-east-1 >/dev/null
aws s3 mb s3://org-documents --endpoint-url $R2_ENDPOINT --region us-east-1 >/dev/null
echo "a letter" > "$d/letter.txt"
aws s3 cp "$d/letter.txt" s3://org-documents/org-a/doc-1/letter.txt --endpoint-url $R2_ENDPOINT --region us-east-1 --only-show-errors
export BACKUP_PASSPHRASE="rehearsal-passphrase-not-a-real-one" SUPABASE_DB_URL="$(url source)" PG_DUMP="$BIN/pg_dump" BACKUP_STAMP=rehearsal
scripts/backup/backup.sh
aws s3 cp s3://backups-r2/backups/cortexa-rehearsal.tgz.gpg "$d/got.gpg" --endpoint-url $R2_ENDPOINT --region us-east-1 --only-show-errors
if grep -qa 'rehearsal@example.org' "$d/got.gpg"; then echo "FAIL  the backup is readable without the passphrase"; exit 1; fi
echo "PASS  the stored backup is encrypted"
if BACKUP_PASSPHRASE=wrong-passphrase-wrong TARGET_DB_URL="$(url target)" PSQL="$P" PG_RESTORE="$BIN/pg_restore" scripts/backup/restore.sh "$d/got.gpg" "$d/bad" >/dev/null 2>&1; then echo "FAIL  wrong passphrase accepted"; exit 1; fi
echo "PASS  a wrong passphrase restores nothing"
TARGET_DB_URL="$(url target)" PSQL="$P" PG_RESTORE="$BIN/pg_restore" scripts/backup/restore.sh "$d/got.gpg" "$d/out"
counts="select string_agg(t || '=' || n, ' ' order by t) from (select schemaname||'.'||tablename t, (xpath('/row/c/text()', query_to_xml(format('select count(*) c from %I.%I', schemaname, tablename), false, true, '')))[1]::text n from pg_tables where schemaname in ('public','private') union all select 'auth.users', count(*)::text from auth.users) x"
a=$($P "$(url source)" -tAc "$counts"); b=$($P "$(url target)" -tAc "$counts")
[ "$a" = "$b" ] && echo "PASS  every table has the same number of rows after restore" || { echo "FAIL  row counts differ"; echo "$a" | tr ' ' '\n' > "$d/a"; echo "$b" | tr ' ' '\n' > "$d/b"; diff "$d/a" "$d/b"; exit 1; }
[ "$($P "$(url target)" -tAc "select name from public.organisations")" = "Rehearsal Org" ] && echo "PASS  the organisation is back"
cmp -s "$d/letter.txt" "$d/out/files/org-a/doc-1/letter.txt" && echo "PASS  the uploaded file is back, byte for byte"
if TARGET_DB_URL="$(url target)" PSQL="$P" PG_RESTORE="$BIN/pg_restore" scripts/backup/restore.sh "$d/got.gpg" "$d/again" >/dev/null 2>&1; then echo "FAIL  restored over live data"; exit 1; fi
echo "PASS  restore refuses a database that already holds organisations"
env -u R2_ENDPOINT -u R2_BUCKET OUT_DIR="$d/kept" BACKUP_STAMP=kept scripts/backup/backup.sh >/dev/null
[ -s "$d/kept/cortexa-kept.tgz.gpg" ] && ! grep -qa 'rehearsal@example.org' "$d/kept/cortexa-kept.tgz.gpg" || { echo "FAIL  no encrypted copy without R2"; exit 1; }
echo "PASS  without R2 an encrypted copy is written to a folder"
