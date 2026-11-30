# CORTEXA Office

**Your office never closes. Work never stops.**

CORTEXA Office is a digital office operating system for correspondence, documents, digital minuting, approvals, tasks, meetings, finance records and reporting.

> **Status:** the current build is a browser-only demonstration. A server-backed version (Supabase) is being built in phases. See `SECURITY.md` before using it with real information.

## Project resources

| Resource | Value |
| --- | --- |
| Repository | https://github.com/ominetunlimited/CORTEXA_Office |
| Production site (Vercel) | https://cortexa-office-topaz.vercel.app/ |
| Vercel team / project | `ominet-digital` / `cortexa-office` (`prj_hgN70p2H7CtoIihATg1AjAi6mfR1`) |
| Vercel dashboard | https://vercel.com/ominet-digital/cortexa-office |
| Supabase project ref | `qbxvukizvfzjhdmfwzpf` |
| Supabase API URL | https://qbxvukizvfzjhdmfwzpf.supabase.co |
| Supabase publishable key | `sb_publishable_0sPFaIXlqDTsx47oRcc0iQ_X0rzJOD9` (public by design; safe only with Row Level Security on every table) |
| Database host | `db.qbxvukizvfzjhdmfwzpf.supabase.co:5432` (password is secret; never commit it) |

An older Vercel project (`cortexa-office` under team `ominet-world`, `prj_FJdOs3EDl2LVHePvX5lwUr9qXdtz`) was the first deployment and is superseded by the `ominet-digital` project above.

## Develop

```bash
npm install
cp .env.example .env     # then adjust
npm run dev              # http://localhost:3000
npm run typecheck
npm run build
```

## Supabase CLI

```bash
supabase login
supabase init                                  # once; creates supabase/
supabase link --project-ref qbxvukizvfzjhdmfwzpf
supabase db push                               # applies supabase/migrations (Phase 1 onward)
```

The database password is requested by `supabase link` / `db push`. Keep it in your password manager or a local, git-ignored `.env`. Never paste it into chat, issues or commits.

## Documentation

- `DEPLOYMENT.md`: hosting on Vercel or Docker, environment variables, troubleshooting
- `SECURITY.md`: current security status, reporting, secret handling
- `docs/brand/`: official brand guide; logos are in `public/brand/svg`
