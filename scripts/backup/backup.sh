#!/usr/bin/env bash
# Encrypted backup of the CORTEXA database and uploaded files, to Cloudflare R2 or to a folder.
# Prints sizes and object names only: this repository's build logs may be public.
#
# Required: SUPABASE_DB_URL BACKUP_PASSPHRASE, and either OUT_DIR (keep the encrypted file there)
#           or R2_ENDPOINT R2_BUCKET AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
# For uploaded files: FILES_S3_ENDPOINT FILES_S3_REGION FILES_S3_ACCESS_KEY_ID FILES_S3_SECRET_ACCESS_KEY
# Optional: FILES_BUCKET (default org-documents), PG_DUMP (default pg_dump), BACKUP_STAMP
set -euo pipefail
needed="SUPABASE_DB_URL BACKUP_PASSPHRASE"
[ -n "${R2_ENDPOINT:-}" ] && needed="$needed R2_BUCKET AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY" || needed="$needed OUT_DIR"
for v in $needed; do
  [ -n "${!v:-}" ] || { echo "Missing setting: $v" >&2; exit 2; }
done
[ "${#BACKUP_PASSPHRASE}" -ge 20 ] || { echo "BACKUP_PASSPHRASE must be at least 20 characters." >&2; exit 2; }

export AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
PG_DUMP=${PG_DUMP:-pg_dump}
FILES_BUCKET=${FILES_BUCKET:-org-documents}
STAMP=${BACKUP_STAMP:-$(date -u +%Y-%m-%dT%H%MZ)}
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/set/files"

# the application's own tables, and the sign-in accounts they refer to
$PG_DUMP "$SUPABASE_DB_URL" -Fc --no-owner -n public -n private > "$work/set/app.dump"
$PG_DUMP "$SUPABASE_DB_URL" -Fc --no-owner --data-only -t auth.users -t auth.identities > "$work/set/accounts.dump"

files=0
if [ -n "${FILES_S3_ENDPOINT:-}" ]; then
  AWS_ACCESS_KEY_ID="$FILES_S3_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$FILES_S3_SECRET_ACCESS_KEY" \
    aws s3 sync "s3://$FILES_BUCKET" "$work/set/files" --endpoint-url "$FILES_S3_ENDPOINT" --region "${FILES_S3_REGION:-eu-west-1}" --only-show-errors
  files=$(find "$work/set/files" -type f | wc -l | tr -d ' ')
else
  echo "WARNING: uploaded files are NOT included. Set the FILES_S3_* settings." >&2
fi

tar -C "$work/set" -czf "$work/backup.tgz" .
printf '%s' "$BACKUP_PASSPHRASE" | gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 0 \
  --symmetric --cipher-algo AES256 -o "$work/backup.tgz.gpg" "$work/backup.tgz"

if [ -z "${R2_ENDPOINT:-}" ]; then
  mkdir -p "$OUT_DIR"
  cp "$work/backup.tgz.gpg" "$OUT_DIR/cortexa-$STAMP.tgz.gpg"
  echo "Backup written: cortexa-$STAMP.tgz.gpg ($(stat -c %s "$work/backup.tgz.gpg") bytes, $files uploaded files)."
  exit 0
fi

key="backups/cortexa-$STAMP.tgz.gpg"
aws s3 cp "$work/backup.tgz.gpg" "s3://$R2_BUCKET/$key" --endpoint-url "$R2_ENDPOINT" --region auto --only-show-errors
sent=$(stat -c %s "$work/backup.tgz.gpg")
kept=$(aws s3api head-object --bucket "$R2_BUCKET" --key "$key" --endpoint-url "$R2_ENDPOINT" --region auto --query ContentLength --output text)
[ "$sent" = "$kept" ] || { echo "Upload check failed: sent $sent bytes, stored $kept." >&2; exit 1; }
echo "Backup stored: $key ($kept bytes, $files uploaded files)."
