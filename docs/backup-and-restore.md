# Backup and restore

**State: it does not run until you add the secrets below.** It has not yet run against the live project.

Every night at 02:17 Lagos time, GitHub copies the database (and, with step B, the uploaded files) and encrypts the copy. Until Cloudflare R2 is set up, the encrypted copy is kept with the workflow run in this private repository for 14 days.

## Start now, without a bank card

**A. Two secrets.** Repository, **Settings**, **Secrets and variables**, **Actions**, **New repository secret**.
- `SUPABASE_DB_URL`: in Supabase press **Connect** at the top, choose **Session pooler**, copy the string and replace `[YOUR-PASSWORD]` with the database password. To set a new one: **Project Settings**, **Database**, **Reset database password**. Use letters and numbers only.
- `BACKUP_PASSPHRASE`: a new passphrase of at least 20 characters. **Keep a copy outside GitHub and Supabase.** Without it no backup can be opened.

**B. Uploaded files (strongly advised).** In Supabase, **Storage**, **Settings** (or **S3**): create an S3 access key. Add `FILES_S3_ENDPOINT` (`https://qbxvukizvfzjhdmfwzpf.storage.supabase.co/storage/v1/s3`), `FILES_S3_ACCESS_KEY_ID` and `FILES_S3_SECRET_ACCESS_KEY`. These keys can read every file, so put them nowhere else.

**C. Run it.** **Actions**, **Nightly backup**, **Run workflow**. Open the finished run: under **Artifacts** is `cortexa-backup-...`. Download one a week and keep it somewhere outside GitHub.

Limits: a private repository on GitHub Free has 500 MB of artifact storage and 2,000 Actions minutes a month, shared with your other workflows. With 14 copies that is about 35 MB each; beyond that, move to R2.

To restore from a download, unzip the artifact and follow **Restoring** below.

## Later: Cloudflare R2
Adding the R2 secrets switches the job to R2 automatically.

### 1. Cloudflare: a bucket for backups
1. Open your Cloudflare dashboard, then **R2 object storage**. If it asks you to switch R2 on, follow the prompt (it may ask for a payment method).
2. **Create bucket**, name `cortexa-backups`, **Create bucket**. Leave public access off.
3. Open the bucket, **Settings**, **Bucket lock rules**, **Add rule**: name `keep-30-days`, no prefix, retention 30 days. **Save**. Nobody, including a stolen key, can delete a backup younger than 30 days.
4. Same page, **Object Lifecycle Rules**, **Add rule**: delete objects 35 days after upload. **Save**.
5. Back on the R2 overview: **API Tokens**, **Manage**, **Create Account API token**. Permission **Object Read & Write**, **Apply to specific buckets only**: `cortexa-backups`. Create it.
6. Keep the page open: you need the **Access Key ID**, the **Secret Access Key** (shown once) and the endpoint `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`.

### 2. Supabase: the database address
1. Open the project, press **Connect** at the top, choose **Session pooler**. Copy the connection string (port 5432).
2. It contains `[YOUR-PASSWORD]`. Replace it with the database password. If you do not know it: **Project Settings**, **Database**, **Reset database password**. If the password has characters such as `@ : / #`, choose one made of letters and numbers, or encode them.

### 3. Supabase: a key to read the uploaded files
1. **Storage**, **Settings** (S3 access keys): create a new access key. Copy both values.
2. On the S3 configuration page, copy the endpoint (`https://qbxvukizvfzjhdmfwzpf.storage.supabase.co/storage/v1/s3`).

These keys can read every file. Put them only in GitHub secrets.

### 4. GitHub: add the secrets
Repository, **Settings**, **Secrets and variables**, **Actions**, **New repository secret**, one at a time:

| Name | Value |
|---|---|
| `SUPABASE_DB_URL` | the string from step 2 |
| `BACKUP_PASSPHRASE` | a new passphrase of at least 20 characters |
| `R2_ENDPOINT` | the endpoint from step 1 |
| `R2_BACKUP_BUCKET` | `cortexa-backups` |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | from step 1 |
| `FILES_S3_ENDPOINT` | the endpoint from step 3 |
| `FILES_S3_ACCESS_KEY_ID`, `FILES_S3_SECRET_ACCESS_KEY` | from step 3 |

**Write the passphrase down somewhere that is not GitHub, Supabase or Cloudflare.** Without it no backup can be opened, by you or anyone.

### 5. Run it once
**Actions**, **Nightly backup**, **Run workflow**. A good run ends with `Backup stored: ...`. Check that the file is in the bucket. A green run with a warning saying backups are NOT running means the secrets are missing.

Watch for failure emails from GitHub.

## Restoring
Restore into a **new, empty** Supabase project, never over the live one.
1. Apply the migrations in `supabase/migrations` to the new project, in order.
2. Download the backup file from the workflow run or from R2.
3. `TARGET_DB_URL=... BACKUP_PASSPHRASE=... scripts/backup/restore.sh cortexa-<date>.tgz.gpg restored`
4. Upload `restored/files` to the `org-documents` bucket, keeping the folders.
5. Set the Edge Function secrets and sign-in settings again, then point the app at the new project.

Not in the backup: Edge Function secrets, dashboard settings, sign-in sessions (everyone signs in again).

## What has been tested
`scripts/backup/rehearse.sh` runs a full backup and restore on a local Postgres 16 with stand-ins for Supabase and R2: encryption, wrong passphrase, row counts of every table, one file byte for byte, and refusal to restore over data. **Not yet tested:** a run against the live Postgres 17 project and a restore into a real Supabase project. Do one restore drill after the first successful backup.
