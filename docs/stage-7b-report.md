# Stage 7B report: cloud storage connectors

## Implementation summary
People can now choose where their copies of documents live. CORTEXA connects to twelve storage services, saves a copy of any document version to one, and brings an edited file back as a new version. The pipeline stays in CORTEXA (routing, minuting, audit). The editing can happen anywhere: in Word, in Google Docs, in a Nextcloud editor, then back.

Providers (three adapter families):
- Sign-in (OAuth): Google Drive, Microsoft OneDrive and SharePoint, Dropbox, Box.
- S3-compatible (access keys): Amazon S3, Cloudflare R2, Backblaze B2, Wasabi, DigitalOcean Spaces, MinIO.
- WebDAV (username and app password): Nextcloud, ownCloud.

Google Docs round trip: a Word file can be saved to Google Drive converted to a Google Doc; when brought back, the Google Doc is exported as .docx and added as a new version.

## Architecture changes
- Provider-independent connector library `supabase/functions/_shared/connectors.ts` (fetch and WebCrypto only, so it runs in Deno and in the Node test suite).
- Edge Function `storage-connector` (deployed, `verify_jwt` off because the OAuth return is a browser redirect; every other action checks the caller's JWT itself and reads the connection under the caller's own row level security).
- Secrets: AES-GCM encrypted with a platform key, connection id bound as additional data, stored in `storage_connection_secrets`, which no client role can read or write. The browser sees only status and plain settings.
- OAuth state is HMAC signed and expires after ten minutes.
- Two scopes: organisation connections (administrators create, everyone in the organisation uses) and personal connections (owner only). An organisation can switch either kind off. CORTEXA storage is unaffected.
- Moving a file requires the same right as moving it inside CORTEXA (view, plus download for export or upload for import), and each transfer is audited.

## Database changes
`20261214090000_cloud_storage_connections.sql` (applied live as `cloud_storage_connections`): `storage_providers`, `org_storage_policy`, `storage_connections`, `storage_connection_secrets`; RPCs `create_storage_connection`, `set_storage_connection_status`, `remove_storage_connection`, `set_storage_policy`, `record_storage_transfer`; all revoked from anon.

## Files
Created: the migration, `supabase/functions/_shared/connectors.ts`, `supabase/functions/storage-connector/index.ts`, `scripts/test-connectors.mjs`, `src/lib/storage-service.ts`, `src/components/CloudStorage.tsx`, `tests/e2e-cloud.cjs`.
Modified: `scripts/test-db.mjs`, `package.json` and CI (adds `test:connectors`), `src/lib/store.tsx` (`addServerVersion`), `src/views/Admin.tsx` (Cloud storage tab), `src/views/Account.tsx` (personal Cloud storage tab), `src/views/Documents.tsx` (Cloud storage button), `src/App.tsx` and `src/lib/views.ts`.

Bug found and fixed on the way: the "Profile & security" menu item opened the dashboard, because the Account screen had never been routed. It is routed now.

## Security considerations
Secrets never reach the browser or the database calls (asserted in the end-to-end test). Organisation connections need `org.manage`. Personal connections are invisible to administrators. Provider folders are confined (path traversal stripped, reads outside the connected folder refused). https only for S3 and WebDAV. 15 MB limit per transfer. Remote errors are turned into plain messages.

## Tests
- Database: 816 passed, 0 failed (35 new for storage).
- Connectors: 55 passed (signing, per-provider requests, token refresh, encryption, forged state, 14 MB encoding).
- End to end (mock backend): cloud 21/21; documents 14, workflows 16, switcher 14, approvals 12, external edit 15, all passing. Demo build shows an honest notice instead of fake connection screens.
- Live, rolled back: 12 providers, secret in plain settings refused, secrets table unreadable, status change, removal, 4 audit rows.
- Security advisors: baseline plus one expected INFO (secrets table has RLS and no policy by design).

## What is NOT verified (read this)
- **No provider has been run against its real service.** Everything is built to each provider's published API and tested against recorded mocks. The screens say "not yet verified against the live service" until a provider key is added to `VERIFIED_LIVE` in `CloudStorage.tsx`.
- **The AWS Signature V4 signer matches an independent implementation I wrote from the AWS specification, but has not been confirmed by a real S3-compatible service.** The first real test (a free Cloudflare R2 or Backblaze B2 bucket) is the one to do first.
- The deployed function is a copy of the repository files placed in one folder (the repository keeps the shared `_shared` layout for the CLI). The deployed provider notes are shortened. Redeploy from the repository with the Supabase CLI when convenient.
- The function answers "not configured" until the secrets below are set. Nothing on this list was set by me.
- Drive access uses the `drive.file` scope, so CORTEXA lists only files it created. Editing a file made elsewhere needs the Google Picker, which is not built.
- OAuth redirect and token refresh have not run against a real provider.

## What Omini must provide
1. Edge Function secrets (Supabase, Edge Functions, Secrets): `STORAGE_ENCRYPTION_KEY` (run `openssl rand -base64 32`, keep a safe copy: losing it means every connection must be re-linked) and `SITE_URL`.
2. For each sign-in provider you want live, register an app and set its two secrets. Redirect address for all of them: `https://qbxvukizvfzjhdmfwzpf.supabase.co/functions/v1/storage-connector`
   - Google Drive: Google Cloud console, enable the Drive API, OAuth consent screen, OAuth client (web). Scope `drive.file`. Secrets `OAUTH_GOOGLE_DRIVE_CLIENT_ID`, `OAUTH_GOOGLE_DRIVE_CLIENT_SECRET`. A public launch needs Google's app verification.
   - OneDrive: Microsoft Entra, App registrations, web redirect, Graph permissions `Files.ReadWrite` and `offline_access`. Secrets `OAUTH_ONEDRIVE_CLIENT_ID`, `OAUTH_ONEDRIVE_CLIENT_SECRET`.
   - Dropbox: Dropbox App Console, scoped app, permissions `files.content.write` and `files.content.read`. Secrets `OAUTH_DROPBOX_CLIENT_ID`, `OAUTH_DROPBOX_CLIENT_SECRET`.
   - Box: Box Developer Console, custom app with OAuth 2.0, read and write all files. Secrets `OAUTH_BOX_CLIENT_ID`, `OAUTH_BOX_CLIENT_SECRET`.
3. S3-compatible, Nextcloud and ownCloud need nothing from you as platform owner. Each organisation or person supplies its own bucket keys or app password in the screen.

## Outstanding
Google Picker for pre-existing files; files over 15 MB (needs streaming); sync that notices a changed cloud copy by itself; the Admin Centre's per-organisation default (CORTEXA storage or cloud) beyond today's on/off switches; live verification of each provider.

## Next stage
Live rehearsal against the project once the Supabase Auth, Mailgun and Vercel steps are confirmed, then Stage 8 (notifications and decision reminders) as agreed.
