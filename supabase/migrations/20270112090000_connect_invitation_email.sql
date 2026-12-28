-- Connect 2A-1: invitation email, delivery status, resend, invitation expiry, sending limits, and notices for
-- invited individuals (who have no organisation inbox). Additive. Addresses are never copied into the queue:
-- they are read from the participant or the account at the moment of sending, so account deletion still works.

alter table public.connect_participants
  add column invite_expires_at timestamptz not null default (now() + interval '30 days');

create table public.connect_outbox (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.connect_workspaces(id) on delete cascade,
  participant_id  uuid not null references public.connect_participants(id) on delete cascade,
  kind            text not null check (kind in ('invitation', 'activity', 'withdrawn', 'removed')),
  status          text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'suppressed')),
  attempts        int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error      text check (char_length(last_error) <= 300),
  sent_at         timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index connect_outbox_due on public.connect_outbox (next_attempt_at) where status in ('pending', 'sending');
create index connect_outbox_participant on public.connect_outbox (participant_id, kind, created_at desc);
alter table public.connect_outbox enable row level security;
revoke all on public.connect_outbox from anon, authenticated;

-- Limits: 3 invitation emails to one address, and 30 from one lead organisation, in any 24 hours.
create or replace function private.connect_queue_invitation(p_participant uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.connect_participants; o uuid; why text;
begin
  select * into p from public.connect_participants where id = p_participant;
  select owner_org_id into o from public.connect_workspaces where id = p.workspace_id;
  -- one at a time per lead organisation and per address, so that parallel requests cannot pass the limits
  perform pg_advisory_xact_lock(hashtext('connect-mail:' || o::text));
  perform pg_advisory_xact_lock(hashtext('connect-mail:' || p.invited_email));
  if (select count(*) from public.connect_outbox m join public.connect_participants x on x.id = m.participant_id
       where m.kind = 'invitation' and m.status <> 'suppressed' and x.invited_email = p.invited_email
         and m.created_at > now() - interval '24 hours') >= 3 then
    why := 'this address has had 3 invitation emails in 24 hours';
  elsif (select count(*) from public.connect_outbox m join public.connect_workspaces w on w.id = m.workspace_id
       where m.kind = 'invitation' and m.status <> 'suppressed' and w.owner_org_id = o
         and m.created_at > now() - interval '24 hours') >= 30 then
    why := 'your organisation has reached 30 invitation emails in 24 hours';
  end if;
  insert into public.connect_outbox (workspace_id, participant_id, kind, status, last_error)
  values (p.workspace_id, p.id, 'invitation', case when why is null then 'pending' else 'suppressed' end, why);
end $$;

create or replace function private.connect_participant_mail() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; ref text;
begin
  if tg_op = 'INSERT' then
    if new.status = 'invited' then perform private.connect_queue_invitation(new.id); end if;
    return new;
  end if;
  if old.status = 'invited' and new.status = 'active' and old.invite_expires_at <= now() then
    raise exception 'this invitation has expired' using errcode = '22023';
  end if;
  if new.status = 'removed' and old.status in ('invited', 'active') then
    update public.connect_outbox set status = 'suppressed', last_error = 'no longer a participant', updated_at = now()
     where participant_id = new.id and status = 'pending';
    -- someone who never received the invitation is not told it was withdrawn
    if old.status = 'invited' and exists (select 1 from public.connect_outbox where participant_id = new.id and kind = 'invitation' and status = 'sent') then
      insert into public.connect_outbox (workspace_id, participant_id, kind) values (new.workspace_id, new.id, 'withdrawn');
    elsif old.status = 'active' and new.kind = 'individual' then
      insert into public.connect_outbox (workspace_id, participant_id, kind) values (new.workspace_id, new.id, 'removed');
    elsif old.status = 'active' then
      select w.ref into ref from public.connect_workspaces w where w.id = new.workspace_id;
      for r in select user_id from public.connect_representatives where participant_id = new.id and removed_at is null and user_id is distinct from auth.uid()
      loop
        perform private.notify(new.org_id, r.user_id, 'System', 'Your organisation is no longer in a Connect workspace', 'CORTEXA Connect ' || ref, jsonb_build_object('name', 'connect'));
      end loop;
    end if;
  end if;
  return new;
end $$;
create trigger connect_participant_queue after insert on public.connect_participants
  for each row execute function private.connect_participant_mail();
create trigger connect_participant_changes before update of status on public.connect_participants
  for each row execute function private.connect_participant_mail();

-- As before for organisations; individuals are now emailed, at most one activity email an hour per workspace.
create or replace function private.connect_notify(p_ws uuid, p_except uuid, p_title text, p_only uuid[] default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r record; ref text;
begin
  select w.ref into ref from public.connect_workspaces w where w.id = p_ws;
  for r in
    select p.org_id, rep.user_id from public.connect_participants p
      join public.connect_representatives rep on rep.participant_id = p.id and rep.removed_at is null
     where p.workspace_id = p_ws and p.status = 'active' and p.kind = 'organisation' and p.id is distinct from p_except
       and (p_only is null or p.id = any(p_only)) and (p.expires_at is null or p.expires_at > now())
  loop
    perform private.notify(r.org_id, r.user_id, 'System', p_title, 'CORTEXA Connect ' || ref, jsonb_build_object('name', 'connect'));
  end loop;
  insert into public.connect_outbox (workspace_id, participant_id, kind, next_attempt_at)
  select p.workspace_id, p.id, 'activity',
         greatest(now(), coalesce((select max(m.sent_at) from public.connect_outbox m where m.participant_id = p.id and m.kind = 'activity'), '-infinity') + interval '1 hour')
    from public.connect_participants p
   where p.workspace_id = p_ws and p.status = 'active' and p.kind = 'individual' and p.id is distinct from p_except
     and (p_only is null or p.id = any(p_only)) and (p.expires_at is null or p.expires_at > now())
     and not exists (select 1 from public.connect_outbox m where m.participant_id = p.id and m.kind = 'activity' and m.status = 'pending');
end $$;

create or replace function public.connect_resend_invitation(p_seat uuid, p_participant uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare me public.connect_participants; t public.connect_participants; last timestamptz; n int; why text;
begin
  me := private.lead_seat(p_seat);
  perform private.seat(p_seat, true);
  select * into t from public.connect_participants where id = p_participant and workspace_id = me.workspace_id and status = 'invited' for update;
  if t.id is null then raise exception 'invitation not found' using errcode = 'P0002'; end if;
  select max(created_at) filter (where status <> 'suppressed'), count(*) filter (where status <> 'suppressed') into last, n
    from public.connect_outbox where participant_id = t.id and kind = 'invitation';
  if last > now() - interval '1 hour' then raise exception 'wait an hour before sending this invitation again' using errcode = '22023'; end if;
  if n >= 5 then raise exception 'this invitation has been sent 5 times; withdraw it and check the address' using errcode = '22023'; end if;
  update public.connect_participants set invite_expires_at = now() + interval '30 days' where id = t.id;
  update public.connect_outbox set status = 'suppressed', last_error = 'replaced by a newer message', updated_at = now()
   where participant_id = t.id and kind = 'invitation' and status = 'pending';
  perform private.connect_queue_invitation(t.id);
  select last_error into why from public.connect_outbox where participant_id = t.id and kind = 'invitation' and status = 'suppressed' and created_at = now() and last_error like '%24 hours';
  if why is not null then raise exception '%', why using errcode = '53400'; end if;
  perform private.connect_log(me.workspace_id, me.id, 'participant.invited', t.display_name);
  perform private.connect_audit(me, 'connect.invitation_resent', t.id::text);
end $$;

-- Delivery state of each waiting invitation, for the officers who run the workspace only.
create or replace function public.connect_invitation_status(p_seat uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me public.connect_participants;
begin
  me := private.lead_seat(p_seat);
  return coalesce((select jsonb_object_agg(p.id, jsonb_build_object(
      'state', coalesce(m.status, 'none'), 'sent_at', m.sent_at, 'reason', case when m.status = 'suppressed' then m.last_error end,
      'expires_at', p.invite_expires_at, 'expired', p.invite_expires_at <= now()))
    from public.connect_participants p
    left join lateral (select o.status, o.sent_at, o.last_error from public.connect_outbox o
        where o.participant_id = p.id and o.kind = 'invitation' order by o.created_at desc, (o.status = 'suppressed') limit 1) m on true
   where p.workspace_id = me.workspace_id and p.status = 'invited'), '{}'::jsonb);
end $$;

-- The organisation name goes into an email to someone outside, so anything that reads as a link is taken out.
create or replace function private.connect_safe_name(p text)
returns text language sql immutable set search_path = '' as $$
  select coalesce(nullif(btrim(left(regexp_replace(regexp_replace(regexp_replace(coalesce(p, ''),
    '(https?://|www\.)\S*', '', 'gi'), '\S+\.[a-z]{2,}(/\S*)?', '', 'gi'), '([[:cntrl:]<>]|\s)+', ' ', 'g'), 80)), ''), 'An organisation')
$$;

create or replace function public.claim_connect_emails(p_limit int default 50)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare out jsonb;
begin
  p_limit := least(greatest(coalesce(p_limit, 50), 1), 200);
  update public.connect_outbox set status = 'failed', last_error = coalesce(last_error, 'the sender did not report back'), updated_at = now()
   where status = 'sending' and updated_at < now() - interval '10 minutes' and attempts >= 5;
  -- nothing is sent once it no longer applies
  update public.connect_outbox m set status = 'suppressed', last_error = 'no longer applies', updated_at = now()
    from public.connect_participants p, public.connect_workspaces w
   where p.id = m.participant_id and w.id = m.workspace_id
     and (m.status = 'pending' or (m.status = 'sending' and m.updated_at < now() - interval '10 minutes'))
     and ((m.kind = 'invitation' and (p.status <> 'invited' or p.invite_expires_at <= now() or w.status <> 'open' or (p.expires_at is not null and p.expires_at <= now())))
       or (m.kind = 'activity' and (p.status <> 'active' or (p.expires_at is not null and p.expires_at <= now()))));
  with c as (
    select id from public.connect_outbox
     where (status = 'pending' and next_attempt_at <= now()) or (status = 'sending' and updated_at < now() - interval '10 minutes')
     order by next_attempt_at limit p_limit for update skip locked),
  u as (
    update public.connect_outbox m set status = 'sending', attempts = m.attempts + 1, updated_at = now() from c where m.id = c.id returning m.*)
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', u.id, 'kind', u.kind, 'participant_kind', p.kind, 'ref', w.ref, 'expires_at', p.invite_expires_at,
      'from_name', (select private.connect_safe_name(l.display_name) from public.connect_participants l where l.workspace_id = w.id and l.role = 'lead'),
      'email', a.email,
      'has_account', exists (select 1 from auth.users x where lower(x.email) = a.email and x.email_confirmed_at is not null))), '[]'::jsonb)
    into out
    from u join public.connect_participants p on p.id = u.participant_id join public.connect_workspaces w on w.id = u.workspace_id
    cross join lateral (select lower(coalesce((select x.email::text from auth.users x where x.id = p.user_id), nullif(p.invited_email, ''))) as email) a;
  return out;
end $$;

create or replace function public.complete_connect_email(p_id uuid, p_ok boolean, p_error text default null, p_permanent boolean default false, p_suppress boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare m public.connect_outbox; st text;
begin
  select * into m from public.connect_outbox where id = p_id and status = 'sending' for update;
  if m.id is null then return 'ignored'; end if;
  st := case when p_suppress then 'suppressed' when p_ok then 'sent' when p_permanent or m.attempts >= 5 then 'failed' else 'pending' end;
  update public.connect_outbox set status = st, updated_at = now(),
         sent_at = case when st = 'sent' then now() else sent_at end,
         last_error = case when st = 'sent' then null else left(coalesce(p_error, 'unknown error'), 300) end,
         next_attempt_at = case when st = 'pending' then now() + (power(2, m.attempts) * interval '1 minute') else next_attempt_at end
   where id = p_id;
  return st;
end $$;

-- Expired invitations are no longer offered to the person invited.
create or replace function public.connect_home(p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare em text := private.verified_email(); can boolean := false; locked boolean := false;
begin
  if not private.account_ok() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_org is not null and private.has_permission(p_org, 'documents.share') then
    locked := not coalesce((select e.enabled from private.entitlement(p_org, 'collaboration.external') e), false);
    can := not locked;
  end if;
  return jsonb_build_object(
    'can_create', can,
    'needs_plan', locked,
    'can_accept_for_org', p_org is not null and private.has_permission(p_org, 'documents.share'),
    'workspaces', coalesce((
      select jsonb_agg(jsonb_build_object('seat', p.id, 'ref', w.ref, 'title', w.title, 'status', w.status, 'role', p.role,
          'as', p.display_name, 'kind', p.kind, 'updated_at', w.updated_at,
          'participants', (select count(*) from public.connect_participants x where x.workspace_id = w.id and x.status = 'active'))
        order by w.updated_at desc)
        from public.connect_participants p join public.connect_workspaces w on w.id = p.workspace_id
       where p.status = 'active' and ((p.kind = 'organisation' and p.org_id = p_org) or (p.kind = 'individual' and p.user_id = auth.uid()))
         and private.holds_seat(p.id)), '[]'::jsonb),
    'invitations', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'role', p.role, 'title', w.title, 'ref', w.ref, 'purpose', w.purpose,
          'from', (select l.display_name from public.connect_participants l where l.workspace_id = w.id and l.role = 'lead'),
          'expires_at', p.expires_at) order by p.invited_at desc)
        from public.connect_participants p join public.connect_workspaces w on w.id = p.workspace_id
       where p.status = 'invited' and p.invited_email = em and w.status = 'open' and (p.expires_at is null or p.expires_at > now()) and p.invite_expires_at > now()), '[]'::jsonb));
end $$;

-- Same address as the notification sender, one path along. Does nothing until that address is configured.
create or replace function private.run_connect_email()
returns void language plpgsql security definer set search_path = '' as $$
declare url text; sec text;
begin
  select value #>> '{}' into url from public.platform_settings where key = 'notifications.dispatch_url';
  if url is null or url not like '%/dispatch-notifications' then return; end if;
  if not exists (select 1 from pg_namespace where nspname = 'net') then return; end if;
  if not exists (select 1 from public.connect_outbox where status in ('pending', 'sending') and next_attempt_at <= now()) then return; end if;
  if exists (select 1 from pg_namespace where nspname = 'vault') then
    begin
      execute 'select decrypted_secret from vault.decrypted_secrets where name = ''dispatch_secret'' limit 1' into sec;
    exception when others then sec := null; end;
  end if;
  execute 'select net.http_post(url := $1, headers := $2, body := ''{}''::jsonb)'
    using replace(url, '/dispatch-notifications', '/send-connect-email'), jsonb_build_object('Content-Type', 'application/json', 'x-dispatch-secret', coalesce(sec, ''));
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    if not exists (select 1 from cron.job where jobname = 'send-connect-email') then
      perform cron.schedule('send-connect-email', '* * * * *', 'select private.run_connect_email()');
    end if;
  end if;
end $$;

revoke execute on function private.connect_queue_invitation(uuid), private.connect_participant_mail(), private.connect_safe_name(text),
  private.run_connect_email() from public, anon, authenticated;
revoke execute on function public.connect_resend_invitation(uuid, uuid), public.connect_invitation_status(uuid),
  public.claim_connect_emails(int), public.complete_connect_email(uuid, boolean, text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.connect_resend_invitation(uuid, uuid), public.connect_invitation_status(uuid) to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_connect_emails(int), public.complete_connect_email(uuid, boolean, text, boolean, boolean) to service_role;
  end if;
end $$;
