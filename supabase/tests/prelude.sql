-- Test-only stand-ins for the Supabase platform (never applied to a real project).
create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  email_confirmed_at timestamptz,
  raw_user_meta_data jsonb default '{}'::jsonb
);
create function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create role anon nologin;
create role authenticated nologin;
grant usage on schema public, auth to anon, authenticated;

-- Supabase ships this event-trigger helper on every project; the hardening
-- migration revokes it, so the test database needs a stand-in to replay it.
create function public.rls_auto_enable() returns void language sql as $$ select 1 $$;
