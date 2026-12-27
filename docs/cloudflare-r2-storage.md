# Keeping CORTEXA's files in Cloudflare R2

**State: not built.** Files are saved in Supabase Storage today. The R2 connection under Settings only copies single documents (15 MB limit) into an organisation's own bucket. This is the plan for Stage 11E.

## What moves
Uploaded files move to R2. Accounts, records, permissions and history stay in the Supabase database, which decides who may open each file.

## How it will work
1. The app asks a CORTEXA server function to upload. The function checks permission and storage quota.
2. It returns an upload address for that one file, valid for a few minutes. The browser sends the file straight to R2. R2 keys never reach the browser.
3. The function checks the stored size before the document version is recorded.
4. To open a file, the same permission rule runs and a short-lived address is returned. Anyone holding that address can use it until it expires, so it is kept short.
5. Files already in Supabase stay readable until copied across and verified.
6. The nightly backup is extended to cover the R2 files.

Cost: the R2 free tier is 10 GB-month of Standard storage, 1 million write-type and 10 million read-type requests a month, with no download charges (checked 26 December 2026: developers.cloudflare.com/r2/pricing).

## Set-up (you)
1. **R2 object storage**, **Create bucket**, name `cortexa-files`. Leave public access off.
2. Bucket **Settings**, **CORS Policy**, add:
```json
[
  {
    "AllowedOrigins": ["https://cortexa-office-topaz.vercel.app", "http://tauri.localhost", "https://localhost"],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["content-type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```
The last two origins are for the Windows and Android apps and will be confirmed on the devices during the build. Add your own domain when you have one.

3. **API Tokens**, **Manage**, **Create Account API token**: **Object Read & Write**, only `cortexa-files`. Do not reuse the backup token.
4. Supabase, **Edge Functions**, **Secrets**, add: `R2_ACCOUNT_ID`, `R2_FILES_BUCKET` (`cortexa-files`), `R2_FILES_ACCESS_KEY_ID`, `R2_FILES_SECRET_ACCESS_KEY`.

Do not send me the key values. Tell me when they are in place.
