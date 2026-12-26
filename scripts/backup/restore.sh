#!/usr/bin/env bash
# Restore one backup into an EMPTY Supabase project that already has the migrations applied.
# Usage: TARGET_DB_URL=... BACKUP_PASSPHRASE=... scripts/backup/restore.sh backup.tgz.gpg out-folder
# This empties the target's application tables first. It refuses a database that already holds organisations.
set -euo pipefail
file=$1; out=$2
for v in TARGET_DB_URL BACKUP_PASSPHRASE; do [ -n "${!v:-}" ] || { echo "Missing setting: $v" >&2; exit 2; }; done
PSQL=${PSQL:-psql}; PG_RESTORE=${PG_RESTORE:-pg_restore}

mkdir -p "$out"
printf '%s' "$BACKUP_PASSPHRASE" | gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 0 -d "$file" | tar -C "$out" -xzf -

held=$($PSQL "$TARGET_DB_URL" -tAc "select count(*) from public.organisations")
[ "$held" = "0" ] || { echo "Refusing: the target already holds $held organisation(s). Restore into an empty project." >&2; exit 1; }

# one script, one transaction: it either restores completely or changes nothing.
# Triggers are switched off while loading so history is copied, not re-created.
{
  echo "set session_replication_role = replica;"
  $PSQL "$TARGET_DB_URL" -tAc "select 'truncate ' || string_agg(format('%I.%I', schemaname, tablename), ', ') || ' cascade;' from pg_tables where schemaname in ('public','private')"
  echo "delete from auth.identities; delete from auth.users;"
  $PG_RESTORE --data-only -f - "$out/accounts.dump"
  $PG_RESTORE --data-only -f - "$out/app.dump"
} | $PSQL "$TARGET_DB_URL" -q -v ON_ERROR_STOP=1 --single-transaction -f - >/dev/null
echo "Database restored. Uploaded files are in $out/files: upload them to the org-documents bucket, keeping the folder layout."
