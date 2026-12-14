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
create function auth.jwt() returns jsonb language sql stable as
$$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
create table auth.sessions (id uuid primary key, user_id uuid);
create role anon nologin;
create role authenticated nologin;
grant usage on schema public, auth to anon, authenticated;

-- Supabase ships this event-trigger helper on every project; the hardening
-- migration revokes it, so the test database needs a stand-in to replay it.
create function public.rls_auto_enable() returns void language sql as $$ select 1 $$;

-- Minimal stand-in for Supabase Storage so the storage policies and the upload confirmation can be tested.
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text,
  owner uuid,
  metadata jsonb default '{}'::jsonb,
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets to authenticated;

-- The platform's service role (used by the notification sender).
create role service_role nologin;
grant usage on schema public to service_role;
