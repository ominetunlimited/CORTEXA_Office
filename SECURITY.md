# Security policy

## Current status (read this first)

CORTEXA Office is in transition from a browser-only demonstration to a
server-backed product. Until the Phase 1 backend ships:

- All data lives in the browser (localStorage). There is no server-side
  authentication, authorisation or tenant isolation.
- The password hash in `src/lib/security.ts` is a demonstration digest, not a
  cryptographic password hash. Do not store real credentials or confidential
  institutional records in this build.
- `VITE_DEMO_MODE=false` removes demo shortcuts from the interface. It is a
  convenience gate, not a security boundary.

Do not onboard real organisations until server-side auth, row-level security
and file storage are in place and tested.

## Reporting a vulnerability

Email the repository owner privately. Do not open a public issue containing
exploit details, credentials or personal data.

## Secrets

Never commit `.env` files, service-role keys, database passwords or personal
access tokens. Only the Supabase URL and the publishable (anon) key may be
exposed to the browser, and only when Row Level Security is enforced on every
table. The service-role key and database password are server-side only.
Rotate any credential that has been pasted into a chat, ticket or log.
