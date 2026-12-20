-- Stage 10C: push to the native apps. Phones register a Firebase Cloud Messaging token (Android now; iOS later through
-- Apple's service). A token is only a delivery address: it carries no content, and the notification text stays the same
-- generic line as web push ("You have a new approval"), so nothing confidential reaches Google's servers.
create table public.device_push_tokens (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles(id) on delete cascade,
  platform     text not null check (platform in ('android', 'ios')),
  token        text not null unique check (char_length(token) between 20 and 4096),
  app_id       text check (char_length(app_id) <= 200),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index device_push_tokens_user on public.device_push_tokens (user_id);
alter table public.device_push_tokens enable row level security;
revoke all on public.device_push_tokens from anon, authenticated;
grant select (id, user_id, platform, created_at) on public.device_push_tokens to authenticated;
create policy device_push_tokens_read on public.device_push_tokens for select to authenticated using (user_id = auth.uid());

-- A person registers a phone. The token follows whoever signed in last, because it can belong to only one person.
-- At most ten phones per person; the least recently seen is forgotten first.
create or replace function public.save_native_push_token(p_platform text, p_token text, p_app_id text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); acct text;
begin
  if uid is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_platform not in ('android', 'ios') then raise exception 'unknown platform' using errcode = '22023'; end if;
  if p_token is null or char_length(p_token) not between 20 and 4096 then raise exception 'invalid device token' using errcode = '22023'; end if;
  select account_status into acct from public.profiles where id = uid;
  if acct is distinct from 'active' then raise exception 'this account is not active' using errcode = '22023'; end if;
  insert into public.device_push_tokens (user_id, platform, token, app_id)
  values (uid, p_platform, p_token, left(p_app_id, 200))
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, app_id = excluded.app_id, last_seen_at = now();
  delete from public.device_push_tokens where id in (
    select id from public.device_push_tokens where user_id = uid order by last_seen_at desc offset 10);
end $$;

create or replace function public.remove_native_push_token(p_token text)
returns void language sql security definer set search_path = '' as $$
  delete from public.device_push_tokens where token = p_token and user_id = auth.uid();
$$;

-- Sender only (service role).
create or replace function public.native_push_targets(p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('token', token, 'platform', platform)), '[]'::jsonb)
    from public.device_push_tokens where user_id = p_user;
$$;
create or replace function public.drop_native_push_token(p_token text)
returns void language sql security definer set search_path = '' as $$
  delete from public.device_push_tokens where token = p_token;
$$;

-- A person with only a phone registered still gets push deliveries queued.
create or replace function private.enqueue_deliveries()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  pol_email boolean := coalesce((select email_enabled from public.notification_policy where org_id = new.org_id), true);
  pol_push  boolean := coalesce((select push_enabled  from public.notification_policy where org_id = new.org_id), true);
  crit boolean := private.is_critical(new.org_id, new.category);
  freq text := 'immediate'; qs time; qe time; tzn text := 'UTC';
  want_email boolean; want_push boolean; due timestamptz;
begin
  select s.email_frequency, s.quiet_start, s.quiet_end, s.tz into freq, qs, qe, tzn
    from public.notification_settings s where s.org_id = new.org_id and s.user_id = new.user_id;
  freq := coalesce(freq, 'immediate'); tzn := coalesce(tzn, 'UTC');

  want_email := pol_email and (crit or (freq <> 'off' and coalesce(
    (select p.email from public.notification_channel_prefs p where p.org_id = new.org_id and p.user_id = new.user_id and p.category = new.category),
    new.category <> 'System')));
  want_push := pol_push
    and (exists (select 1 from public.push_subscriptions ps where ps.user_id = new.user_id)
         or exists (select 1 from public.device_push_tokens dt where dt.user_id = new.user_id))
    and (crit or coalesce((select p.push from public.notification_channel_prefs p where p.org_id = new.org_id and p.user_id = new.user_id and p.category = new.category), true));

  if want_email then
    due := case when crit then now() else private.defer_until(tzn, qs, qe, freq = 'daily') end;
    insert into public.notification_deliveries (org_id, user_id, notification_id, channel, next_attempt_at, digest)
    values (new.org_id, new.user_id, new.id, 'email', due, (not crit) and freq = 'daily')
    on conflict (notification_id, channel) do nothing;
  end if;
  if want_push then
    due := case when crit then now() else private.defer_until(tzn, qs, qe, false) end;
    insert into public.notification_deliveries (org_id, user_id, notification_id, channel, next_attempt_at)
    values (new.org_id, new.user_id, new.id, 'push', due)
    on conflict (notification_id, channel) do nothing;
  end if;
  return null;
end $$;

-- The settings screen counts phones as devices too.
create or replace function public.my_notification_settings(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.notification_settings; pol public.notification_policy;
begin
  if not private.is_active_member(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into s from public.notification_settings where org_id = p_org and user_id = auth.uid();
  select * into pol from public.notification_policy where org_id = p_org;
  return jsonb_build_object(
    'email_frequency', coalesce(s.email_frequency, 'immediate'),
    'quiet_start', to_char(s.quiet_start, 'HH24:MI'), 'quiet_end', to_char(s.quiet_end, 'HH24:MI'),
    'tz', coalesce(s.tz, 'UTC'),
    'channels', (select coalesce(jsonb_agg(jsonb_build_object('category', c,
        'email', coalesce(p.email, c <> 'System'), 'push', coalesce(p.push, true), 'critical', private.is_critical(p_org, c)) order by c), '[]'::jsonb)
        from unnest(array['Meetings','Tasks','Approvals','Correspondence','Deadlines','System']) c
        left join public.notification_channel_prefs p on p.org_id = p_org and p.user_id = auth.uid() and p.category = c),
    'policy', jsonb_build_object('email_enabled', coalesce(pol.email_enabled, true), 'push_enabled', coalesce(pol.push_enabled, true),
        'critical_categories', to_jsonb(coalesce(pol.critical_categories, array['Approvals','Deadlines']::text[]))),
    'push_devices', (select count(*) from public.push_subscriptions where user_id = auth.uid())
                  + (select count(*) from public.device_push_tokens where user_id = auth.uid()));
end $$;

-- Deactivation and deletion forget the phones too.
create or replace function private.close_sessions(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.push_subscriptions where user_id = p_user;
  delete from public.device_push_tokens where user_id = p_user;
  if to_regclass('auth.sessions') is not null then
    execute 'delete from auth.sessions where user_id = $1' using p_user;
  end if;
end $$;

revoke execute on function public.save_native_push_token(text, text, text), public.remove_native_push_token(text),
  public.native_push_targets(uuid), public.drop_native_push_token(text), private.close_sessions(uuid),
  private.enqueue_deliveries(), public.my_notification_settings(uuid) from public, anon, authenticated;
grant execute on function public.save_native_push_token(text, text, text), public.remove_native_push_token(text),
  public.my_notification_settings(uuid) to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.native_push_targets(uuid), public.drop_native_push_token(text) to service_role;
  end if;
end $$;
