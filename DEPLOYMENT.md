# Deploying CORTEXA Office

CORTEXA is currently a static Vite single-page application. Two supported targets:

## Vercel (current production host)

Project: `cortexa-office` in team `ominet-digital` (`prj_hgN70p2H7CtoIihATg1AjAi6mfR1`).
Live URL: https://cortexa-office-topaz.vercel.app/ ·
Dashboard: https://vercel.com/ominet-digital/cortexa-office
(The earlier project under team `ominet-world` is superseded.)

`vercel.json` sets the framework, build command and security headers
(including a strict Content-Security-Policy). No server process is needed.

1. Import the GitHub repository in Vercel (framework preset: Vite).
2. Environment variables (Project Settings, Environment Variables); see `.env.example`:
   - `VITE_DEMO_MODE`: `true` for the demonstration build, `false` to hide demo shortcuts.
   - `VITE_SUPABASE_URL` = `https://qbxvukizvfzjhdmfwzpf.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = the publishable key listed in `README.md`.
   The database password and any service-role key must NEVER be set as `VITE_` variables.
3. Build runs `npm run build` (typecheck, then `vite build`). A type error now
   fails the deployment on purpose.
4. If the Vercel team has Vercel Authentication enabled, visitors outside the
   team see a login wall. Disable it for public demos in Project Settings.

## Docker / Railway

`server.cjs` is a zero-dependency static server (CommonJS, hence `.cjs`,
because `package.json` declares `"type": "module"`). The Dockerfile builds on
Node 20 and runs `node server.cjs`. Railway injects `$PORT`.
Set `CSP_CONNECT_SRC` to allow browser calls to a backend origin.

## Troubleshooting

- `require is not defined in ES module scope`: you are running an old
  `server.js`; use `server.cjs`.
- "CORTEXA hit a startup error": the boot watchdog (`public/boot.js`) shows
  this only while the app is starting. Open the browser console for the real
  error. After the app mounts, runtime errors are handled by the in-app
  ErrorBoundary instead.
- Stale build after a deploy: hard refresh once; the service worker is
  network-first for navigations and updates itself.

## Data

The demonstration build stores everything in the browser's localStorage.
See `SECURITY.md` before using it with real information.

## Supabase

Project ref `qbxvukizvfzjhdmfwzpf` (https://qbxvukizvfzjhdmfwzpf.supabase.co).
Link and migrate from a trusted machine:

```bash
supabase login
supabase init
supabase link --project-ref qbxvukizvfzjhdmfwzpf
supabase db push
```

The app does not use Supabase yet (Phase 1). Until row-level security policies
exist on every table, do not expose tables to the browser key.
