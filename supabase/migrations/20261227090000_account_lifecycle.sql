-- Stage 10B: account lifecycle. A person can back up their own data, deactivate their account, or ask for it
-- to be deleted. Deletion has a grace period and can be cancelled until it ends.
--
-- Design rule: institutional records belong to the organisation. When a person's account is deleted their sign-in
-- identity is erased and their profile becomes an anonymous "Former staff member" tombstone, so minutes, approvals,
-- documents and audit entries they took part in keep making sense. Nothing the organisation owns is destroyed.

-- ---------------------------------------------------------------------------
-- 1. Profile no longer depends on the sign-in row, so the sign-in row can be erased while the profile stays.
-- ---------------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_id_fkey;

-- Make sure every sign-in row has a profile before the other references move over to profiles.
insert into public.profiles (id, email, full_name)
select u.id, lower(u.email), coalesce(u.raw_user_meta_data ->> 'full_name', null)
from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;

-- Columns in the public schema that point straight at auth.users without cascading would block erasing the
-- sign-in row. Point them at the profile instead (same values, same meaning).
do $$
declare r record; cols text;
begin
  for r in
    select c.conname, c.conrelid::regclass as tbl, c.conkey, c.conrelid, c.confdeltype
    from pg_constraint c
    join pg_namespace n on n.oid = c.connamespace
    where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and n.nspname = 'public'
      and c.confdeltype <> 'c' and array_length(c.conkey, 1) = 1
  loop
    select attname into cols from pg_attribute where attrelid = r.conrelid and attnum = r.conkey[1];
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
    execute format('alter table %s add constraint %I foreign key (%I) references public.profiles(id)', r.tbl, r.conname, cols);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Account state
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists account_status text not null default 'active'
    check (account_status in ('active', 'deactivated', 'deletion_pending', 'deleted')),
  add column if not exists deactivated_at timestamptz,
  add column if not exists deletion_requested_at timestamptz,
  add column if not exists deletion_due_at timestamptz,
  add column if not exists deleted_at timestamptz;

insert into public.platform_settings (key, value) values ('account.deletion_grace_days', '30')
on conflict (key) do nothing;

-- Personal lifecycle trail (an organisation audit log is the wrong place: these events belong to the person).
create table public.account_events (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id),
  kind       text not null check (kind in ('exported', 'deactivated', 'reactivated', 'deletion_requested', 'deletion_cancelled', 'deleted')),
  detail     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index account_events_user on public.account_events (user_id, created_at desc);
alter table public.account_events enable row level security;
revoke all on public.account_events from anon, authenticated;

-- Which memberships we paused when the account was deactivated, so reactivation restores exactly those and never
-- re-opens a membership an administrator had suspended for their own reasons.
create table public.account_membership_holds (
  user_id    uuid not null references public.profiles(id),
  org_id     uuid not null references public.organisations(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, org_id)
);
alter table public.account_membership_holds enable row level security;
revoke all on public.account_membership_holds from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------------
-- The database itself checks that the caller signed in just now. The browser cannot fake this: the claim is in the
-- signed token. Token refreshes do not count.
create or replace function private.require_recent_login(p_minutes integer default 10)
returns void language plpgsql stable set search_path = '' as $$
declare a jsonb; e jsonb; good boolean := false;
begin
  a := auth.jwt() -> 'amr';
  if a is not null and jsonb_typeof(a) = 'array' then
    for e in select * from jsonb_array_elements(a) loop
      if (e ->> 'method') in ('password', 'otp', 'totp', 'magiclink', 'oauth', 'recovery', 'sso/saml')
         and (e ->> 'timestamp') ~ '^[0-9]{9,12}$'
         and to_timestamp((e ->> 'timestamp')::bigint) > now() - make_interval(mins => p_minutes) then
        good := true;
      end if;
    end loop;
  end if;
  if not good then raise exception 'please confirm your password again to continue' using errcode = '42501'; end if;
end $$;

-- Organisations where this person is the only active holder of organisation management.
create or replace function private.account_blockers(p_user uuid)
returns table (org_id uuid, org_name text) language sql stable security definer set search_path = '' as $$
  select o.id, o.name
  from public.memberships m
  join public.organisations o on o.id = m.org_id
  where m.user_id = p_user and m.status = 'active'
    and exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission = 'org.manage')
    and not exists (
      select 1 from public.memberships m2
      join public.role_permissions rp2 on rp2.role_id = m2.role_id and rp2.permission = 'org.manage'
      where m2.org_id = m.org_id and m2.user_id <> p_user and m2.status = 'active')
$$;

create or replace function private.deletion_grace_days()
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::integer from public.platform_settings where key = 'account.deletion_grace_days'), 30)
$$;

create or replace function private.close_sessions(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.push_subscriptions where user_id = p_user;
  if to_regclass('auth.sessions') is not null then
    execute 'delete from auth.sessions where user_id = $1' using p_user;
  end if;
end $$;

-- Put a person's paused memberships back and mark the account active.
create or replace function private.restore_account(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.memberships m set status = 'active'
  where m.user_id = p_user and m.status = 'suspended'
    and exists (select 1 from public.account_membership_holds h where h.user_id = m.user_id and h.org_id = m.org_id);
  delete from public.account_membership_holds where user_id = p_user;
  update public.profiles set account_status = 'active', deactivated_at = null, deletion_requested_at = null, deletion_due_at = null
  where id = p_user;
end $$;

-- Pause every active membership (the person can no longer reach any workspace) and remember which ones.
create or replace function private.hold_account(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.account_membership_holds (user_id, org_id)
  select user_id, org_id from public.memberships where user_id = p_user and status = 'active'
  on conflict do nothing;
  update public.memberships set status = 'suspended' where user_id = p_user and status = 'active';
  update public.access_grants set revoked_at = now() where user_id = p_user and revoked_at is null;
  perform private.close_sessions(p_user);
end $$;

-- ---------------------------------------------------------------------------
-- 4. Public functions
-- ---------------------------------------------------------------------------
create or replace function public.my_account_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p public.profiles; res jsonb;
begin
  if uid is null then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into p from public.profiles where id = uid;
  if p.id is null then raise exception 'not allowed' using errcode = '42501'; end if;
  res := jsonb_build_object(
    'status', p.account_status,
    'deactivated_at', p.deactivated_at,
    'deletion_requested_at', p.deletion_requested_at,
    'deletion_due_at', p.deletion_due_at,
    'grace_days', private.deletion_grace_days(),
    'blockers', coalesce((select jsonb_agg(jsonb_build_object('org_id', b.org_id, 'org_name', b.org_name)) from private.account_blockers(uid) b), '[]'::jsonb),
    'open_tasks', (select count(*) from public.tasks t where t.assignee_id = uid and t.status not in ('Completed', 'Cancelled')),
    'owned_documents', (select count(*) from public.documents d where d.owner_id = uid),
    'active_delegations', (select count(*) from public.approval_delegations d
                           where (d.delegator_id = uid or d.delegate_id = uid) and d.revoked_at is null and d.expires_at > now()),
    'last_export_at', (select max(created_at) from public.account_events where user_id = uid and kind = 'exported')
  );
  return res;
end $$;

-- A copy of the person's own data. Organisation records stay with the organisation and are not included in bulk,
-- only the items the person created or wrote.
create or replace function public.export_my_data()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p public.profiles; res jsonb;
begin
  if uid is null then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into p from public.profiles where id = uid;
  if p.id is null or p.account_status = 'deleted' then raise exception 'not allowed' using errcode = '42501'; end if;
  res := jsonb_build_object(
    'generated_at', now(),
    'about', 'A copy of the personal data CORTEXA holds about you. Records that belong to your organisation (documents, official minutes, approvals, finance, audit history) stay with the organisation and are listed here only where you created or wrote them.',
    'profile', jsonb_build_object('email', p.email, 'full_name', p.full_name, 'phone', p.phone, 'country', p.country,
                                  'preferences', p.preferences, 'account_created_at', p.created_at),
    'memberships', coalesce((select jsonb_agg(jsonb_build_object('organisation', o.name, 'role', r.name, 'title', m.title, 'status', m.status)
                                              order by o.name)
                             from public.memberships m join public.organisations o on o.id = m.org_id join public.roles r on r.id = m.role_id
                             where m.user_id = uid), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('title', n.title, 'body', n.body, 'visibility', n.visibility, 'created_at', n.created_at)
                                         order by n.created_at desc)
                       from (select * from public.notes where author_id = uid order by created_at desc limit 2000) n), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object('ref', t.ref, 'title', t.title, 'status', t.status, 'due_date', t.due_date,
                                                            'assigned_to_you', t.assignee_id = uid, 'created_by_you', t.created_by = uid)
                                         order by t.created_at desc)
                       from (select * from public.tasks where assignee_id = uid or created_by = uid order by created_at desc limit 2000) t), '[]'::jsonb),
    'documents_you_own', coalesce((select jsonb_agg(jsonb_build_object('file_number', d.file_number, 'title', d.title, 'category', d.category,
                                                                         'status', d.status, 'created_at', d.created_at)
                                                     order by d.created_at desc)
                                   from (select * from public.documents where owner_id = uid or created_by = uid order by created_at desc limit 2000) d), '[]'::jsonb),
    'minutes_you_wrote', coalesce((select jsonb_agg(jsonb_build_object('document_id', x.document_id, 'kind', x.kind, 'text', x.text, 'created_at', x.created_at)
                                                    order by x.created_at desc)
                                   from (select * from public.document_minutes where author_id = uid order by created_at desc limit 5000) x), '[]'::jsonb),
    'comments_you_wrote', coalesce((select jsonb_agg(jsonb_build_object('document_id', x.document_id, 'text', x.text, 'created_at', x.created_at)
                                                      order by x.created_at desc)
                                    from (select * from public.document_comments where author_id = uid order by created_at desc limit 5000) x), '[]'::jsonb),
    'notifications', coalesce((select jsonb_agg(jsonb_build_object('category', x.category, 'title', x.title, 'body', x.body, 'created_at', x.created_at)
                                                order by x.created_at desc)
                               from (select * from public.notifications where user_id = uid order by created_at desc limit 1000) x), '[]'::jsonb),
    'account_history', coalesce((select jsonb_agg(jsonb_build_object('event', e.kind, 'at', e.created_at) order by e.created_at desc)
                                 from public.account_events e where e.user_id = uid), '[]'::jsonb)
  );
  insert into public.account_events (user_id, kind) values (uid, 'exported');
  return res;
end $$;

create or replace function public.deactivate_my_account()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p public.profiles; m record;
begin
  if uid is null then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.require_recent_login(10);
  select * into p from public.profiles where id = uid for update;
  if p.account_status <> 'active' then raise exception 'this account is not active' using errcode = '22023'; end if;
  if exists (select 1 from private.account_blockers(uid)) then
    raise exception 'you are the only administrator of an organisation: make someone else an administrator first' using errcode = '22023';
  end if;
  for m in select org_id from public.memberships where user_id = uid and status = 'active' loop
    perform private.write_audit(m.org_id, 'member.account_deactivated', 'membership', uid::text, '{}'::jsonb);
  end loop;
  perform private.hold_account(uid);
  update public.profiles set account_status = 'deactivated', deactivated_at = now() where id = uid;
  insert into public.account_events (user_id, kind) values (uid, 'deactivated');
end $$;

create or replace function public.reactivate_my_account()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p public.profiles; h record;
begin
  if uid is null then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into p from public.profiles where id = uid for update;
  if p.account_status <> 'deactivated' then raise exception 'this account is not deactivated' using errcode = '22023'; end if;
  for h in select org_id from public.account_membership_holds where user_id = uid loop
    perform private.write_audit(h.org_id, 'member.account_reactivated', 'membership', uid::text, '{}'::jsonb);
  end loop;
  perform private.restore_account(uid);
  insert into public.account_events (user_id, kind) values (uid, 'reactivated');
end $$;

create or replace function public.request_account_deletion()
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p public.profiles; due timestamptz; m record;
begin
  if uid is null then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.require_recent_login(10);
  select * into p from public.profiles where id = uid for update;
  if p.account_status not in ('active', 'deactivated') then raise exception 'this account is already scheduled for deletion' using errcode = '22023'; end if;
  if exists (select 1 from private.account_blockers(uid)) then
    raise exception 'you are the only administrator of an organisation: make someone else an administrator first' using errcode = '22023';
  end if;
  due := now() + make_interval(days => private.deletion_grace_days());
  for m in select org_id from public.memberships where user_id = uid and status in ('active', 'suspended') loop
    perform private.write_audit(m.org_id, 'member.account_deletion_requested', 'membership', uid::text,
                                jsonb_build_object('due_at', due));
  end loop;
  perform private.hold_account(uid);
  update public.profiles set account_status = 'deletion_pending', deletion_requested_at = now(), deletion_due_at = due,
                             deactivated_at = coalesce(deactivated_at, now())
  where id = uid;
  insert into public.account_events (user_id, kind, detail) values (uid, 'deletion_requested', jsonb_build_object('due_at', due));
  return due;
end $$;

create or replace function public.cancel_account_deletion()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p public.profiles; h record;
begin
  if uid is null then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into p from public.profiles where id = uid for update;
  if p.account_status <> 'deletion_pending' then raise exception 'no deletion is pending for this account' using errcode = '22023'; end if;
  for h in select org_id from public.account_membership_holds where user_id = uid loop
    perform private.write_audit(h.org_id, 'member.account_deletion_cancelled', 'membership', uid::text, '{}'::jsonb);
  end loop;
  perform private.restore_account(uid);
  insert into public.account_events (user_id, kind) values (uid, 'deletion_cancelled');
end $$;

-- An administrator may not bring back a person whose own account is deactivated or being deleted.
create or replace function public.set_member_status(p_org uuid, p_user uuid, p_status text, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare target_role uuid; acct text;
begin
  if p_status not in ('active', 'suspended', 'removed') then raise exception 'invalid status' using errcode = '22023'; end if;
  if not private.role_has_permission(p_org, 'users.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  select role_id into target_role from public.memberships where org_id = p_org and user_id = p_user;
  if target_role is null then raise exception 'no such member' using errcode = '02000'; end if;
  if not private.can_assign_role(p_org, target_role) then
    raise exception 'you cannot change a member with more authority than your own' using errcode = '42501';
  end if;
  select account_status into acct from public.profiles where id = p_user;
  if p_status = 'active' and acct is distinct from 'active' then
    raise exception 'this person has deactivated their own account or asked for it to be deleted' using errcode = '22023';
  end if;
  update public.memberships set status = p_status where org_id = p_org and user_id = p_user;
  if p_status <> 'active' then
    update public.access_grants set revoked_at = now() where org_id = p_org and user_id = p_user and revoked_at is null;
  end if;
  perform private.write_audit(p_org, 'member.status.' || p_status, 'membership', p_user::text, jsonb_build_object('reason', p_reason));
end $$;

-- ---------------------------------------------------------------------------
-- 5. The scheduled erasure
-- ---------------------------------------------------------------------------
create or replace function private.purge_one_account(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.profiles; m record;
begin
  select * into p from public.profiles where id = p_user for update;
  if p.id is null or p.account_status <> 'deletion_pending' then return; end if;

  for m in select org_id from public.memberships where user_id = p_user and status <> 'removed' loop
    perform private.write_audit(m.org_id, 'member.account_deleted', 'membership', p_user::text, '{}'::jsonb);
  end loop;
  update public.memberships set status = 'removed' where user_id = p_user;
  update public.access_grants set revoked_at = now() where user_id = p_user and revoked_at is null;
  update public.approval_delegations set revoked_at = now(), revoked_by = p_user
  where (delegator_id = p_user or delegate_id = p_user) and revoked_at is null;
  update public.invitations set status = 'revoked' where email = p.email and status = 'pending';

  -- Personal content goes. Shared and institutional content stays, attributed to the anonymous profile.
  delete from public.notes where author_id = p_user and visibility = 'Private';
  delete from public.notifications where user_id = p_user;
  delete from public.push_subscriptions where user_id = p_user;
  delete from public.notification_settings where user_id = p_user;
  delete from public.notification_channel_prefs where user_id = p_user;
  update public.tasks set assignee_id = null where assignee_id = p_user and status not in ('Completed', 'Cancelled');
  delete from public.account_membership_holds where user_id = p_user;

  update public.profiles
     set account_status = 'deleted', deleted_at = now(), email = 'deleted-' || p_user::text || '@deleted.invalid',
         full_name = 'Former staff member', phone = null, country = null, avatar = null, preferences = '{}'::jsonb,
         deletion_due_at = null
   where id = p_user;
  insert into public.account_events (user_id, kind) values (p_user, 'deleted');

  -- Erase the sign-in identity last. This frees the email address and ends every session.
  delete from auth.users where id = p_user;
end $$;

create or replace function private.purge_due_accounts()
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in select id from public.profiles where account_status = 'deletion_pending' and deletion_due_at <= now() loop
    perform private.purge_one_account(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    if not exists (select 1 from cron.job where jobname = 'purge-due-accounts') then
      perform cron.schedule('purge-due-accounts', '43 2 * * *', 'select private.purge_due_accounts()');
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------------
revoke execute on function public.my_account_status(), public.export_my_data(), public.deactivate_my_account(),
  public.reactivate_my_account(), public.request_account_deletion(), public.cancel_account_deletion() from public, anon;
grant execute on function public.my_account_status(), public.export_my_data(), public.deactivate_my_account(),
  public.reactivate_my_account(), public.request_account_deletion(), public.cancel_account_deletion() to authenticated;
revoke execute on function public.set_member_status(uuid, uuid, text, text) from public, anon;
grant execute on function public.set_member_status(uuid, uuid, text, text) to authenticated;
revoke execute on function private.require_recent_login(integer), private.account_blockers(uuid), private.deletion_grace_days(),
  private.close_sessions(uuid), private.restore_account(uuid), private.hold_account(uuid),
  private.purge_one_account(uuid), private.purge_due_accounts() from public, anon, authenticated;
