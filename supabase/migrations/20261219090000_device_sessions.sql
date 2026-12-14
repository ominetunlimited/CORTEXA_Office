-- Stage 8c-1: a person may be signed in on at most two devices at a time.
--
-- Every browser or app session registers itself after sign-in (register_device). A third device is not admitted:
-- the person chooses which of the two existing devices to sign out (replace_device), having just authenticated
-- on the new one. The limit is a platform setting; an address on the exemption list (the master office account)
-- has no limit.
--
-- Enforcement is on the server. A session that is not registered, or whose device has been signed out, fails the
-- membership and permission checks that every organisation table and RPC relies on, so a signed-out device loses
-- access to organisation data at once rather than when its token expires. Callers with no session id (the service
-- role, migrations, tests) are unaffected.

create table if not exists public.device_sessions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  session_id     uuid not null unique,
  label          text not null check (char_length(label) between 1 and 80),
  created_at     timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  revoked_at     timestamptz,
  revoked_reason text
);
create index if not exists device_sessions_active on public.device_sessions (user_id) where revoked_at is null;

alter table public.device_sessions enable row level security;
drop policy if exists device_sessions_own on public.device_sessions;
create policy device_sessions_own on public.device_sessions for select to authenticated using (user_id = auth.uid());
revoke all on public.device_sessions from public, anon;
grant select on public.device_sessions to authenticated;

insert into public.platform_settings (key, value) values
  ('sessions.max_devices', '2'::jsonb),
  ('sessions.exempt_emails', '[]'::jsonb)
on conflict (key) do nothing;

-- ── the caller's session ───────────────────────────────────────────────────
create or replace function private.current_session_id() returns uuid
language sql stable set search_path = '' as $$
  select case when coalesce(auth.jwt() ->> 'session_id', '') ~ '^[0-9a-fA-F-]{36}$' then (auth.jwt() ->> 'session_id')::uuid end
$$;

create or replace function private.session_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when private.current_session_id() is null then true
    else exists (select 1 from public.device_sessions d where d.session_id = private.current_session_id() and d.revoked_at is null)
  end
$$;

-- Same checks as before, plus: the session itself must be an admitted device.
create or replace function private.is_active_member(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.session_ok() and exists (
    select 1 from public.memberships m join public.organisations o on o.id = m.org_id
     where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and o.status = 'active');
$$;

create or replace function private.role_has_permission(p_org uuid, p_perm text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.session_ok() and exists (
    select 1
      from public.memberships m
      join public.organisations o on o.id = m.org_id
      join public.role_permissions rp on rp.role_id = m.role_id
     where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active'
       and o.status = 'active' and rp.permission = p_perm);
$$;

-- ── housekeeping: devices whose sign-in no longer exists, or that have been idle for a month ──
create or replace function private.prune_devices(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.device_sessions set revoked_at = now(), revoked_reason = 'expired'
   where user_id = p_user and revoked_at is null and last_seen_at < now() - interval '30 days';
  if to_regclass('auth.sessions') is not null then
    execute 'update public.device_sessions d set revoked_at = now(), revoked_reason = ''signed out'' '
         || 'where d.user_id = $1 and d.revoked_at is null and not exists (select 1 from auth.sessions s where s.id = d.session_id)'
      using p_user;
  end if;
end $$;

create or replace function private.end_auth_session(p_session uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if to_regclass('auth.sessions') is not null then
    execute 'delete from auth.sessions where id = $1' using p_session;
  end if;
end $$;

create or replace function private.device_list(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'label', d.label, 'last_seen_at', d.last_seen_at,
           'created_at', d.created_at, 'current', d.session_id = private.current_session_id()) order by d.last_seen_at desc), '[]'::jsonb)
    from public.device_sessions d where d.user_id = p_user and d.revoked_at is null
$$;

create or replace function private.device_limit_for(p_user uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from auth.users u, public.platform_settings s, jsonb_array_elements_text(s.value) e
                  where u.id = p_user and s.key = 'sessions.exempt_emails' and jsonb_typeof(s.value) = 'array'
                    and lower(e.value) = lower(coalesce(u.email, '')))
      then 2147483647
    else coalesce((select (value #>> '{}')::int from public.platform_settings where key = 'sessions.max_devices'), 2)
  end
$$;

-- ── RPCs ───────────────────────────────────────────────────────────────────
-- status: ok (admitted), limit (choose a device to sign out), revoked (this device was signed out)
create or replace function public.register_device(p_label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); sid uuid := private.current_session_id(); lbl text; n integer; st text;
begin
  if uid is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if sid is null then return jsonb_build_object('status', 'ok'); end if;
  lbl := left(btrim(coalesce(nullif(p_label, ''), 'Unknown device')), 80);

  select case when revoked_at is null then 'active' else 'revoked' end into st from public.device_sessions where session_id = sid;
  if st = 'active' then
    update public.device_sessions set last_seen_at = now() where session_id = sid;
    return jsonb_build_object('status', 'ok');
  elsif st = 'revoked' then
    return jsonb_build_object('status', 'revoked');
  end if;

  perform private.prune_devices(uid);
  select count(*) into n from public.device_sessions where user_id = uid and revoked_at is null;
  if n < private.device_limit_for(uid) then
    insert into public.device_sessions (user_id, session_id, label) values (uid, sid, lbl);
    return jsonb_build_object('status', 'ok');
  end if;
  return jsonb_build_object('status', 'limit', 'max', private.device_limit_for(uid), 'devices', private.device_list(uid));
end $$;

-- Admit this device by signing out one of the others. The person has just authenticated on this device.
create or replace function public.replace_device(p_revoke uuid, p_label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); sid uuid := private.current_session_id(); lbl text; target public.device_sessions; n integer;
begin
  if uid is null or sid is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.device_sessions where session_id = sid) then
    raise exception 'this device is already registered' using errcode = '22023';
  end if;
  select * into target from public.device_sessions where id = p_revoke and user_id = uid and revoked_at is null for update;
  if not found then raise exception 'device not found' using errcode = '22023'; end if;
  lbl := left(btrim(coalesce(nullif(p_label, ''), 'Unknown device')), 80);

  update public.device_sessions set revoked_at = now(), revoked_reason = 'replaced by a new sign-in' where id = target.id;
  perform private.end_auth_session(target.session_id);
  perform private.prune_devices(uid);
  select count(*) into n from public.device_sessions where user_id = uid and revoked_at is null;
  if n >= private.device_limit_for(uid) then raise exception 'device limit reached' using errcode = '22023'; end if;
  insert into public.device_sessions (user_id, session_id, label) values (uid, sid, lbl);
  return jsonb_build_object('status', 'ok');
end $$;

-- Sign out one of my own devices from another (the Account page).
create or replace function public.revoke_device(p_device uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); target public.device_sessions;
begin
  if uid is null then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into target from public.device_sessions where id = p_device and user_id = uid and revoked_at is null for update;
  if not found then raise exception 'device not found' using errcode = '22023'; end if;
  update public.device_sessions set revoked_at = now(), revoked_reason = 'signed out by the owner' where id = target.id;
  perform private.end_auth_session(target.session_id);
end $$;

create or replace function public.my_devices() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.prune_devices(auth.uid());
  return private.device_list(auth.uid());
end $$;

revoke execute on function private.current_session_id(), private.session_ok(), private.prune_devices(uuid), private.end_auth_session(uuid),
  private.device_list(uuid), private.device_limit_for(uuid) from public, anon;
grant execute on function private.current_session_id(), private.session_ok() to authenticated;
revoke execute on function public.register_device(text), public.replace_device(uuid, text), public.revoke_device(uuid), public.my_devices() from public, anon;
grant execute on function public.register_device(text), public.replace_device(uuid, text), public.revoke_device(uuid), public.my_devices() to authenticated;

-- A signed-out device hears about it at once.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'device_sessions') then
    alter publication supabase_realtime add table public.device_sessions;
  end if;
end $$;
