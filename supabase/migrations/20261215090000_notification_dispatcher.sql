-- Stage 8: notification delivery. Everything already funnels through private.notify, so the dispatcher hangs off the
-- notifications table: one row per event for the inbox (unchanged), plus one delivery row per outside channel.
--   * duplicate protection: an identical event for the same person within a minute is dropped; one delivery per channel
--   * preferences: per person (categories, channels, quiet hours, email frequency) and per organisation (policy, critical alerts)
--   * queue: claimed by an Edge Function with service-role rights, retried with back-off, flagged when it keeps failing
--   * a person who is no longer an active member, or who has already read the item, is not sent anything non-critical
--   * email and push never carry the title or body of an item; they say a category and give a link
-- Everything is additive. Existing callers of private.notify are untouched.

-- ---------------------------------------------------------------------------
-- Preferences and policy
-- ---------------------------------------------------------------------------
create table public.notification_policy (
  org_id              uuid primary key references public.organisations(id) on delete cascade,
  email_enabled       boolean not null default true,
  push_enabled        boolean not null default true,
  critical_categories text[] not null default array['Approvals','Deadlines']::text[],
  updated_by          uuid references public.profiles(id),
  updated_at          timestamptz not null default now(),
  check (critical_categories <@ array['Meetings','Tasks','Approvals','Correspondence','Deadlines','System']::text[])
);

create table public.notification_settings (
  org_id          uuid not null references public.organisations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  email_frequency text not null default 'immediate' check (email_frequency in ('immediate','daily','off')),
  quiet_start     time,
  quiet_end       time,
  tz              text not null default 'UTC',
  updated_at      timestamptz not null default now(),
  primary key (org_id, user_id),
  check ((quiet_start is null) = (quiet_end is null))
);

create table public.notification_channel_prefs (
  org_id   uuid not null references public.organisations(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('Meetings','Tasks','Approvals','Correspondence','Deadlines','System')),
  email    boolean not null default true,
  push     boolean not null default true,
  primary key (org_id, user_id, category)
);

create table public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles(id) on delete cascade,
  endpoint     text not null unique check (endpoint like 'https://%' and char_length(endpoint) <= 2000),
  p256dh       text not null check (char_length(p256dh) between 20 and 200),
  auth         text not null check (char_length(auth) between 8 and 100),
  user_agent   text check (char_length(user_agent) <= 300),
  created_at   timestamptz not null default now()
);
create index push_subscriptions_user on public.push_subscriptions (user_id);

create table public.notification_deliveries (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organisations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  notification_id uuid not null references public.notifications(id) on delete cascade,
  channel         text not null check (channel in ('email','push')),
  status          text not null default 'pending' check (status in ('pending','sending','sent','failed','suppressed')),
  attempts        int not null default 0,
  next_attempt_at timestamptz not null default now(),
  digest          boolean not null default false,
  last_error      text check (char_length(last_error) <= 300),
  provider_ref    text check (char_length(provider_ref) <= 200),
  sent_at         timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (notification_id, channel)
);
create index notification_deliveries_due on public.notification_deliveries (next_attempt_at) where status in ('pending','sending');
create index notification_deliveries_failed on public.notification_deliveries (org_id) where status = 'failed';
create index notification_deliveries_user on public.notification_deliveries (user_id, created_at desc);

alter table public.notification_policy enable row level security;
alter table public.notification_settings enable row level security;
alter table public.notification_channel_prefs enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notification_deliveries enable row level security;
revoke all on public.notification_policy, public.notification_settings, public.notification_channel_prefs,
  public.push_subscriptions, public.notification_deliveries from anon, authenticated;

grant select on public.notification_policy to authenticated;
create policy notification_policy_read on public.notification_policy for select to authenticated using (private.is_active_member(org_id));
grant select on public.notification_settings to authenticated;
create policy notification_settings_read on public.notification_settings for select to authenticated using (user_id = auth.uid() and private.is_active_member(org_id));
grant select on public.notification_channel_prefs to authenticated;
create policy notification_prefs_read on public.notification_channel_prefs for select to authenticated using (user_id = auth.uid() and private.is_active_member(org_id));
-- the keys a browser needs to be woken never come back to it, only whether it is registered
grant select (id, user_id, endpoint, user_agent, created_at) on public.push_subscriptions to authenticated;
create policy push_subscriptions_read on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
grant select (id, org_id, user_id, notification_id, channel, status, attempts, sent_at, created_at) on public.notification_deliveries to authenticated;
create policy notification_deliveries_read on public.notification_deliveries for select to authenticated using (user_id = auth.uid() and private.is_active_member(org_id));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function private.is_critical(p_org uuid, p_category text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_category = any (coalesce((select critical_categories from public.notification_policy where org_id = p_org),
                                     array['Approvals','Deadlines']::text[]));
$$;

-- When a non-critical message may leave: after quiet hours end, and at 08:00 local time for a daily digest.
create or replace function private.defer_until(p_tz text, p_qs time, p_qe time, p_daily boolean)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare lt timestamp; res timestamptz := now(); inq boolean; loc timestamp; cand timestamp;
begin
  lt := now() at time zone p_tz;
  if p_qs is not null and p_qe is not null and p_qs <> p_qe then
    inq := case when p_qs < p_qe then lt::time >= p_qs and lt::time < p_qe else lt::time >= p_qs or lt::time < p_qe end;
    if inq then
      res := (lt::date + p_qe) at time zone p_tz;
      if res <= now() then res := ((lt::date + 1) + p_qe) at time zone p_tz; end if;
    end if;
  end if;
  if p_daily then
    loc := res at time zone p_tz;
    cand := loc::date + time '08:00';
    if cand <= loc then cand := cand + interval '1 day'; end if;
    res := cand at time zone p_tz;
  end if;
  return res;
end $$;

-- Drop an identical event for the same person within a minute (a retried request, a double click, a loop).
create or replace function private.drop_duplicate_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.notifications n
              where n.user_id = new.user_id and n.org_id = new.org_id and n.category = new.category
                and n.title = new.title and n.body = new.body and n.link is not distinct from new.link
                and n.created_at > now() - interval '1 minute') then
    return null;
  end if;
  return new;
end $$;
drop trigger if exists notifications_dedupe on public.notifications;
create trigger notifications_dedupe before insert on public.notifications
  for each row execute function private.drop_duplicate_notification();

-- One delivery row per outside channel the person and the organisation allow.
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
  want_push := pol_push and exists (select 1 from public.push_subscriptions ps where ps.user_id = new.user_id)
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
drop trigger if exists notifications_enqueue on public.notifications;
create trigger notifications_enqueue after insert on public.notifications
  for each row execute function private.enqueue_deliveries();

-- ---------------------------------------------------------------------------
-- Person: preferences and push registration
-- ---------------------------------------------------------------------------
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
    'push_devices', (select count(*) from public.push_subscriptions where user_id = auth.uid()));
end $$;

create or replace function public.save_notification_settings(p_org uuid, p_frequency text, p_quiet_start text, p_quiet_end text, p_tz text, p_channels jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare qs time; qe time; c jsonb;
begin
  if not private.is_active_member(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_frequency not in ('immediate','daily','off') then raise exception 'unknown email frequency' using errcode = '22023'; end if;
  qs := nullif(btrim(coalesce(p_quiet_start, '')), '')::time; qe := nullif(btrim(coalesce(p_quiet_end, '')), '')::time;
  if (qs is null) <> (qe is null) then raise exception 'set both ends of quiet hours, or neither' using errcode = '22023'; end if;
  begin perform now() at time zone coalesce(nullif(p_tz, ''), 'UTC'); exception when others then raise exception 'unknown time zone' using errcode = '22023'; end;
  insert into public.notification_settings (org_id, user_id, email_frequency, quiet_start, quiet_end, tz, updated_at)
  values (p_org, auth.uid(), p_frequency, qs, qe, coalesce(nullif(p_tz, ''), 'UTC'), now())
  on conflict (org_id, user_id) do update set email_frequency = excluded.email_frequency, quiet_start = excluded.quiet_start,
    quiet_end = excluded.quiet_end, tz = excluded.tz, updated_at = now();
  for c in select * from jsonb_array_elements(coalesce(p_channels, '[]'::jsonb)) loop
    if (c->>'category') not in ('Meetings','Tasks','Approvals','Correspondence','Deadlines','System') then raise exception 'unknown category' using errcode = '22023'; end if;
    insert into public.notification_channel_prefs (org_id, user_id, category, email, push)
    values (p_org, auth.uid(), c->>'category', coalesce((c->>'email')::boolean, true), coalesce((c->>'push')::boolean, true))
    on conflict (org_id, user_id, category) do update set email = excluded.email, push = excluded.push;
  end loop;
  perform private.write_audit(p_org, 'notifications.preferences_saved', 'user', auth.uid()::text, '{}'::jsonb);
end $$;

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not allowed' using errcode = '42501'; end if;
  -- a browser that signs in as someone else takes the registration over: it can only belong to one person
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
end $$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- Organisation: policy and the failure queue
-- ---------------------------------------------------------------------------
create or replace function public.set_notification_policy(p_org uuid, p_email boolean, p_push boolean, p_critical text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if not (coalesce(p_critical, '{}') <@ array['Meetings','Tasks','Approvals','Correspondence','Deadlines','System']::text[]) then
    raise exception 'unknown category' using errcode = '22023'; end if;
  insert into public.notification_policy (org_id, email_enabled, push_enabled, critical_categories, updated_by, updated_at)
  values (p_org, coalesce(p_email, true), coalesce(p_push, true), coalesce(p_critical, '{}'), auth.uid(), now())
  on conflict (org_id) do update set email_enabled = excluded.email_enabled, push_enabled = excluded.push_enabled,
    critical_categories = excluded.critical_categories, updated_by = excluded.updated_by, updated_at = now();
  perform private.write_audit(p_org, 'notifications.policy_changed', 'organisation', p_org::text,
    jsonb_build_object('email', coalesce(p_email, true), 'push', coalesce(p_push, true), 'critical', to_jsonb(coalesce(p_critical, '{}'))));
end $$;

-- No titles or bodies: an administrator sees that something failed and for whom, not what it said.
create or replace function public.list_failed_deliveries(p_org uuid)
returns table (id uuid, category text, channel text, attempts int, last_error text, created_at timestamptz, recipient text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  return query select d.id, n.category, d.channel, d.attempts, d.last_error, d.created_at,
                      coalesce(p.full_name, 'Unknown') from public.notification_deliveries d
    join public.notifications n on n.id = d.notification_id left join public.profiles p on p.id = d.user_id
   where d.org_id = p_org and d.status = 'failed' order by d.created_at desc limit 100;
end $$;

create or replace function public.retry_delivery(p_org uuid, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.notification_deliveries set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null, updated_at = now()
   where id = p_id and org_id = p_org and status = 'failed';
  if not found then raise exception 'delivery not found' using errcode = 'P0002'; end if;
  perform private.write_audit(p_org, 'notifications.delivery_retried', 'delivery', p_id::text, '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- Worker (service role only): claim, report, and push housekeeping
-- ---------------------------------------------------------------------------
create or replace function public.claim_deliveries(p_limit int default 50, p_channels text[] default array['email','push']::text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare out jsonb;
begin
  p_limit := least(greatest(coalesce(p_limit, 50), 1), 200);
  update public.notification_deliveries set status = 'failed', last_error = coalesce(last_error, 'the sender did not report back'), updated_at = now()
   where status = 'sending' and updated_at < now() - interval '10 minutes' and attempts >= 5;
  -- nothing goes to someone who has left, been suspended or removed
  update public.notification_deliveries d set status = 'suppressed', last_error = 'recipient is not an active member', updated_at = now()
   where ((d.status = 'pending' and d.next_attempt_at <= now()) or (d.status = 'sending' and d.updated_at < now() - interval '10 minutes'))
     and not exists (select 1 from public.memberships m where m.org_id = d.org_id and m.user_id = d.user_id and m.status = 'active');
  -- something already read is not worth an email, unless the organisation calls it critical
  update public.notification_deliveries d set status = 'suppressed', last_error = 'read before delivery', updated_at = now()
    from public.notifications n
   where n.id = d.notification_id and n.read_at is not null and not private.is_critical(d.org_id, n.category)
     and ((d.status = 'pending' and d.next_attempt_at <= now()) or (d.status = 'sending' and d.updated_at < now() - interval '10 minutes'));
  with c as (
    select id from public.notification_deliveries
     where channel = any (p_channels)
       and ((status = 'pending' and next_attempt_at <= now()) or (status = 'sending' and updated_at < now() - interval '10 minutes'))
     order by next_attempt_at limit p_limit for update skip locked),
  u as (
    update public.notification_deliveries d set status = 'sending', attempts = d.attempts + 1, updated_at = now()
      from c where d.id = c.id returning d.*)
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', u.id, 'channel', u.channel, 'digest', u.digest, 'attempts', u.attempts, 'user_id', u.user_id, 'org_id', u.org_id,
      'notification_id', u.notification_id, 'category', n.category, 'link', n.link,
      'email', (select email from auth.users where id = u.user_id),
      'name', (select full_name from public.profiles where id = u.user_id),
      'org_name', (select name from public.organisations where id = u.org_id))), '[]'::jsonb)
    into out from u join public.notifications n on n.id = u.notification_id;
  return out;
end $$;

create or replace function public.complete_delivery(p_id uuid, p_ok boolean, p_error text default null, p_ref text default null, p_permanent boolean default false, p_suppress boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare d public.notification_deliveries; st text;
begin
  select * into d from public.notification_deliveries where id = p_id and status = 'sending' for update;
  if d.id is null then return 'ignored'; end if;
  if p_suppress then   -- nothing to send to (no device, no address): not a failure worth an administrator's attention
    update public.notification_deliveries set status = 'suppressed', last_error = left(coalesce(p_error, 'nothing to deliver to'), 300), updated_at = now() where id = p_id;
    return 'suppressed';
  end if;
  if p_ok then
    update public.notification_deliveries set status = 'sent', sent_at = now(), provider_ref = left(p_ref, 200), last_error = null, updated_at = now() where id = p_id;
    return 'sent';
  end if;
  st := case when p_permanent or d.attempts >= 5 then 'failed' else 'pending' end;
  update public.notification_deliveries set status = st, last_error = left(coalesce(p_error, 'unknown error'), 300), updated_at = now(),
         next_attempt_at = case when st = 'pending' then now() + (power(2, d.attempts) * interval '1 minute') else next_attempt_at end
   where id = p_id;
  return st;
end $$;

create or replace function public.push_targets(p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth)), '[]'::jsonb)
    from public.push_subscriptions where user_id = p_user;
$$;
create or replace function public.drop_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint;
$$;

-- ---------------------------------------------------------------------------
-- Scheduler: every minute, ask the sender to work through the queue. The address is configuration, not code:
--   insert into public.platform_settings (key, value) values ('notifications.dispatch_url', '"https://<ref>.supabase.co/functions/v1/dispatch-notifications"');
-- and, to require a shared secret, store it in Vault under the name dispatch_secret. Until the address is set this does nothing.
-- ---------------------------------------------------------------------------
create or replace function private.run_dispatch()
returns void language plpgsql security definer set search_path = '' as $$
declare url text; sec text;
begin
  select value #>> '{}' into url from public.platform_settings where key = 'notifications.dispatch_url';
  if url is null or url = '' then return; end if;
  if not exists (select 1 from pg_namespace where nspname = 'net') then return; end if;
  if exists (select 1 from pg_namespace where nspname = 'vault') then
    begin
      execute 'select decrypted_secret from vault.decrypted_secrets where name = ''dispatch_secret'' limit 1' into sec;
    exception when others then sec := null; end;
  end if;
  execute 'select net.http_post(url := $1, headers := $2, body := ''{}''::jsonb)'
    using url, jsonb_build_object('Content-Type', 'application/json', 'x-dispatch-secret', coalesce(sec, ''));
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    if not exists (select 1 from cron.job where jobname = 'dispatch-notifications') then
      perform cron.schedule('dispatch-notifications', '* * * * *', 'select private.run_dispatch()');
    end if;
  end if;
end $$;

-- Real time: the inbox table joins Supabase's realtime publication, and the existing row-level policy decides who hears what.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.notifications;
    exception when duplicate_object then null; end;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function private.is_critical(uuid, text), private.defer_until(text, time, time, boolean),
  private.drop_duplicate_notification(), private.enqueue_deliveries(), private.run_dispatch() from public, anon, authenticated;
revoke execute on function
  public.my_notification_settings(uuid), public.save_notification_settings(uuid, text, text, text, text, jsonb),
  public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text),
  public.set_notification_policy(uuid, boolean, boolean, text[]), public.list_failed_deliveries(uuid), public.retry_delivery(uuid, uuid),
  public.claim_deliveries(int, text[]), public.complete_delivery(uuid, boolean, text, text, boolean, boolean),
  public.push_targets(uuid), public.drop_push_subscription(text) from public, anon, authenticated;
grant execute on function
  public.my_notification_settings(uuid), public.save_notification_settings(uuid, text, text, text, text, jsonb),
  public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text),
  public.set_notification_policy(uuid, boolean, boolean, text[]), public.list_failed_deliveries(uuid), public.retry_delivery(uuid, uuid) to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_deliveries(int, text[]), public.complete_delivery(uuid, boolean, text, text, boolean, boolean),
      public.push_targets(uuid), public.drop_push_subscription(text) to service_role;
  end if;
end $$;
