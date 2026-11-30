-- CORTEXA Office, Phase 1: core tenancy, roles and permissions, invitations,
-- temporary access grants and an append-only audit log.
--
-- Design rules
--  * Every business row carries org_id. Access is decided in the database by
--    Row Level Security, never by the client.
--  * Authority comes from data: roles -> permissions, plus time-boxed grants.
--  * Writes that change who can do what go through SECURITY DEFINER functions
--    that re-check permission, prevent privilege escalation and write audit.
--  * An organisation can never be left without an active owner.
--  * The audit log cannot be updated or deleted by anyone.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Catalogue of permissions (global, read-only to clients)
-- ---------------------------------------------------------------------------
create table public.permissions (
  key         text primary key,
  description text not null,
  sensitive   boolean not null default false
);

insert into public.permissions (key, description, sensitive) values
  ('org.view',            'See the organisation workspace', false),
  ('org.manage',          'Edit organisation settings, departments and desks', false),
  ('org.transfer',        'Transfer or share organisation ownership', true),
  ('users.manage',        'Invite, suspend, reactivate and remove staff', true),
  ('permissions.manage',  'Change roles and role permissions', true),
  ('access.issue',        'Issue and revoke temporary access grants', true),
  ('audit.view',          'Read the audit log', true),
  ('documents.view',      'View documents', false),
  ('documents.create',    'Create documents', false),
  ('documents.upload',    'Upload documents', false),
  ('documents.edit',      'Edit documents', false),
  ('documents.comment',   'Comment on documents', false),
  ('documents.minute',    'Write official minutes', true),
  ('documents.route',     'Route documents to other officers', false),
  ('documents.approve',   'Approve or reject documents', true),
  ('documents.sign',      'Sign documents', true),
  ('documents.share',     'Share documents', false),
  ('documents.download',  'Download documents', false),
  ('documents.export',    'Export documents and records', false),
  ('documents.delete',    'Delete documents', true),
  ('documents.archive',   'Archive documents', false),
  ('registry.manage',     'Register and dispatch correspondence', false),
  ('executive.desk',      'Use the Executive Desk', true),
  ('finance.view',        'View financial records', true),
  ('finance.manage',      'Create and change financial records', true),
  ('hr.view',             'View staff records', true),
  ('hr.manage',           'Manage staff records', true),
  ('reports.view',        'View reports', false),
  ('tasks.manage',        'Assign and manage tasks for others', false);

-- ---------------------------------------------------------------------------
-- Profiles (mirror of auth.users, kept in sync by trigger)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text not null,
  full_name  text,
  created_at timestamptz not null default now()
);

create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, lower(new.email), coalesce(new.raw_user_meta_data ->> 'full_name', null))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- Organisations, roles, memberships
-- ---------------------------------------------------------------------------
create table public.organisations (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 2 and 120),
  org_type   text not null default 'other',
  timezone   text not null default 'UTC',
  plan       text not null default 'free',
  status     text not null default 'active' check (status in ('active', 'suspended')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.roles (
  id        uuid primary key default gen_random_uuid(),
  org_id    uuid not null references public.organisations(id) on delete cascade,
  key       text not null check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name      text not null,
  is_system boolean not null default false,
  unique (org_id, key)
);

create table public.role_permissions (
  role_id    uuid not null references public.roles(id) on delete cascade,
  permission text not null references public.permissions(key),
  primary key (role_id, permission)
);

create table public.departments (
  id     uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  name   text not null check (char_length(btrim(name)) between 2 and 120),
  code   text,
  active boolean not null default true,
  unique (org_id, name)
);

create table public.desks (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organisations(id) on delete cascade,
  key           text not null check (key ~ '^[a-z][a-z0-9_-]{1,40}$'),
  name          text not null,
  department_id uuid references public.departments(id) on delete set null,
  restricted    boolean not null default false,
  enabled       boolean not null default true,
  unique (org_id, key)
);

create table public.memberships (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organisations(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  role_id       uuid not null references public.roles(id),
  department_id uuid references public.departments(id) on delete set null,
  title         text,
  status        text not null default 'active' check (status in ('active', 'suspended', 'removed')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (org_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id) where status = 'active';

-- role and membership must belong to the same organisation
create or replace function private.check_membership_role_org()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.roles r where r.id = new.role_id and r.org_id = new.org_id) then
    raise exception 'role does not belong to this organisation' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger memberships_role_org before insert or update on public.memberships
  for each row execute function private.check_membership_role_org();

-- An organisation must always keep at least one active owner.
create or replace function private.protect_last_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  was_owner boolean;
  still_owner boolean;
begin
  select exists (select 1 from public.roles r where r.id = old.role_id and r.key = 'owner') into was_owner;
  if not (was_owner and old.status = 'active') then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    still_owner := false;
  else
    select (new.status = 'active') and exists (select 1 from public.roles r where r.id = new.role_id and r.key = 'owner')
      into still_owner;
  end if;
  if not still_owner and not exists (
    select 1 from public.memberships m join public.roles r on r.id = m.role_id
     where m.org_id = old.org_id and m.id <> old.id and m.status = 'active' and r.key = 'owner'
  ) then
    raise exception 'an organisation must keep at least one active owner' using errcode = '23514';
  end if;
  return coalesce(new, old);
end $$;
create trigger memberships_protect_last_owner before update or delete on public.memberships
  for each row execute function private.protect_last_owner();

-- ---------------------------------------------------------------------------
-- Invitations and temporary access grants
-- ---------------------------------------------------------------------------
create table public.invitations (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organisations(id) on delete cascade,
  email         text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role_id       uuid not null references public.roles(id),
  department_id uuid references public.departments(id) on delete set null,
  title         text,
  invited_by    uuid not null references auth.users(id),
  status        text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  expires_at    timestamptz not null default now() + interval '14 days',
  created_at    timestamptz not null default now()
);
create unique index invitations_one_pending on public.invitations (org_id, email) where status = 'pending';

create table public.access_grants (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  permission  text not null references public.permissions(key),
  desk_id     uuid references public.desks(id) on delete cascade,
  purpose     text not null check (char_length(btrim(purpose)) >= 3),
  issued_by   uuid not null references auth.users(id),
  starts_at   timestamptz not null default now(),
  expires_at  timestamptz not null,
  single_use  boolean not null default false,
  used_at     timestamptz,
  revoked_at  timestamptz,
  created_at  timestamptz not null default now(),
  check (expires_at > starts_at),
  check (expires_at <= starts_at + interval '7 days')
);
create index access_grants_lookup on public.access_grants (org_id, user_id, permission);

-- ---------------------------------------------------------------------------
-- Audit log: append-only
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id         bigint generated always as identity primary key,
  org_id     uuid references public.organisations(id) on delete set null,
  actor_id   uuid,
  action     text not null,
  entity     text,
  entity_id  text,
  detail     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_org_time on public.audit_log (org_id, created_at desc);

create or replace function private.audit_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'audit_log is append-only' using errcode = '42501';
end $$;
create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function private.audit_immutable();
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function private.audit_immutable();

create or replace function private.write_audit(p_org uuid, p_action text, p_entity text, p_entity_id text, p_detail jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (org_id, actor_id, action, entity, entity_id, detail)
  values (p_org, auth.uid(), p_action, p_entity, p_entity_id, coalesce(p_detail, '{}'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Authorisation helpers (used by RLS, RPCs, and later by storage, search, AI)
-- ---------------------------------------------------------------------------
create or replace function private.is_active_member(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m join public.organisations o on o.id = m.org_id
     where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and o.status = 'active');
$$;

-- permission granted by the member's role only (ignores temporary grants)
create or replace function private.role_has_permission(p_org uuid, p_perm text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.memberships m
      join public.organisations o on o.id = m.org_id
      join public.role_permissions rp on rp.role_id = m.role_id
     where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active'
       and o.status = 'active' and rp.permission = p_perm);
$$;

-- role permission OR a live temporary grant (not expired, not revoked, not used up)
create or replace function private.has_permission(p_org uuid, p_perm text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.role_has_permission(p_org, p_perm)
      or (private.is_active_member(p_org) and exists (
            select 1 from public.access_grants g
             where g.org_id = p_org and g.user_id = auth.uid() and g.permission = p_perm
               and g.revoked_at is null and now() >= g.starts_at and now() < g.expires_at
               and (not g.single_use or g.used_at is null)));
$$;

-- every permission the caller holds through their role in an org
create or replace function private.caller_role_permissions(p_org uuid)
returns setof text language sql stable security definer set search_path = '' as $$
  select rp.permission
    from public.memberships m
    join public.organisations o on o.id = m.org_id
    join public.role_permissions rp on rp.role_id = m.role_id
   where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and o.status = 'active';
$$;

-- No privilege escalation: the caller may only hand out a role whose
-- permissions are a subset of their own role's permissions.
create or replace function private.can_assign_role(p_org uuid, p_role uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.role_permissions rp
     where rp.role_id = p_role
       and rp.permission not in (select private.caller_role_permissions(p_org)));
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.permissions      enable row level security;
alter table public.profiles         enable row level security;
alter table public.organisations    enable row level security;
alter table public.roles            enable row level security;
alter table public.role_permissions enable row level security;
alter table public.departments      enable row level security;
alter table public.desks            enable row level security;
alter table public.memberships      enable row level security;
alter table public.invitations      enable row level security;
alter table public.access_grants    enable row level security;
alter table public.audit_log        enable row level security;

-- clients never get table privileges beyond what policies allow; anon gets none
revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;
grant select on public.permissions, public.profiles, public.organisations, public.roles,
  public.role_permissions, public.departments, public.desks, public.memberships,
  public.invitations, public.access_grants, public.audit_log to authenticated;
grant update (full_name) on public.profiles to authenticated;
grant update (name, org_type, timezone) on public.organisations to authenticated;
grant insert, update, delete on public.departments, public.desks to authenticated;
grant insert, update, delete on public.role_permissions to authenticated;

create policy permissions_read on public.permissions for select to authenticated using (true);

create policy profiles_read on public.profiles for select to authenticated using (
  id = auth.uid()
  or exists (select 1 from public.memberships a join public.memberships b on a.org_id = b.org_id
              where a.user_id = auth.uid() and a.status = 'active' and b.user_id = profiles.id and b.status = 'active'));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy org_read on public.organisations for select to authenticated using (private.is_active_member(id));
create policy org_update on public.organisations for update to authenticated
  using (private.has_permission(id, 'org.manage')) with check (private.has_permission(id, 'org.manage'));

create policy roles_read on public.roles for select to authenticated using (private.is_active_member(org_id));

create policy role_perms_read on public.role_permissions for select to authenticated using (
  exists (select 1 from public.roles r where r.id = role_id and private.is_active_member(r.org_id)));
-- custom roles only; system roles are immutable from the client, and a role
-- can only be given permissions the editor already holds
create policy role_perms_write on public.role_permissions for all to authenticated
  using (exists (select 1 from public.roles r where r.id = role_id and not r.is_system
                  and private.role_has_permission(r.org_id, 'permissions.manage')))
  with check (exists (select 1 from public.roles r where r.id = role_id and not r.is_system
                  and private.role_has_permission(r.org_id, 'permissions.manage')
                  and permission in (select private.caller_role_permissions(r.org_id))));

create policy dept_read  on public.departments for select to authenticated using (private.is_active_member(org_id));
create policy dept_write on public.departments for all to authenticated
  using (private.has_permission(org_id, 'org.manage')) with check (private.has_permission(org_id, 'org.manage'));
create policy desks_read  on public.desks for select to authenticated using (private.is_active_member(org_id));
create policy desks_write on public.desks for all to authenticated
  using (private.has_permission(org_id, 'org.manage')) with check (private.has_permission(org_id, 'org.manage'));

-- staff directory: active members see colleagues in their own organisation
create policy members_read on public.memberships for select to authenticated using (
  user_id = auth.uid() or private.is_active_member(org_id));

create policy invites_read on public.invitations for select to authenticated using (
  private.has_permission(org_id, 'users.manage'));

create policy grants_read on public.access_grants for select to authenticated using (
  user_id = auth.uid() or private.has_permission(org_id, 'access.issue'));

create policy audit_read on public.audit_log for select to authenticated using (
  org_id is not null and private.has_permission(org_id, 'audit.view'));

-- ---------------------------------------------------------------------------
-- Role templates seeded into every new organisation
-- ---------------------------------------------------------------------------
create or replace function private.seed_org_roles(p_org uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  tpl record;
  rid uuid;
begin
  for tpl in
    select * from (values
      ('owner',     'Owner',                null::text[]),
      ('admin',     'Organisation Admin',   array['org.view','org.manage','users.manage','permissions.manage','access.issue','audit.view',
                                                  'documents.view','documents.create','documents.upload','documents.edit','documents.comment',
                                                  'documents.route','documents.share','documents.download','documents.export','documents.archive',
                                                  'registry.manage','reports.view','tasks.manage']),
      ('executive', 'Executive',            array['org.view','access.issue','executive.desk','finance.view','reports.view','tasks.manage',
                                                  'documents.view','documents.create','documents.upload','documents.edit','documents.comment',
                                                  'documents.minute','documents.route','documents.approve','documents.sign','documents.share',
                                                  'documents.download','documents.export','documents.archive']),
      ('secretary', 'Secretary',            array['org.view','documents.view','documents.create','documents.upload','documents.edit','documents.comment',
                                                  'documents.route','documents.share','documents.download','tasks.manage']),
      ('registry',  'Registry Officer',     array['org.view','documents.view','documents.create','documents.upload','documents.comment','documents.route',
                                                  'documents.download','documents.archive','registry.manage']),
      ('finance',   'Finance Officer',      array['org.view','documents.view','documents.create','documents.upload','documents.comment','documents.download',
                                                  'finance.view','finance.manage','reports.view']),
      ('hr',        'HR Officer',           array['org.view','documents.view','documents.create','documents.upload','documents.comment','documents.download',
                                                  'hr.view','hr.manage']),
      ('programme', 'Programme Officer',    array['org.view','documents.view','documents.create','documents.upload','documents.edit','documents.comment',
                                                  'documents.route','documents.download','reports.view','tasks.manage']),
      ('auditor',   'Auditor (read-only)',  array['org.view','audit.view','documents.view','finance.view','reports.view']),
      ('staff',     'Staff',                array['org.view','documents.view','documents.create','documents.upload','documents.comment','documents.download'])
    ) as t(key, name, perms)
  loop
    insert into public.roles (org_id, key, name, is_system) values (p_org, tpl.key, tpl.name, true) returning id into rid;
    if tpl.perms is null then
      insert into public.role_permissions (role_id, permission) select rid, p.key from public.permissions p;
    else
      insert into public.role_permissions (role_id, permission) select rid, unnest(tpl.perms);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- RPCs (the only way to change membership, roles of people, invitations, grants)
-- ---------------------------------------------------------------------------
create or replace function public.create_organisation(p_name text, p_type text default 'other', p_timezone text default 'UTC')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  org uuid;
  owner_role uuid;
begin
  if uid is null then raise exception 'authentication required' using errcode = '28000'; end if;
  insert into public.organisations (name, org_type, timezone, created_by)
  values (p_name, coalesce(nullif(btrim(p_type), ''), 'other'), coalesce(nullif(btrim(p_timezone), ''), 'UTC'), uid)
  returning id into org;
  perform private.seed_org_roles(org);
  select id into owner_role from public.roles where org_id = org and key = 'owner';
  insert into public.memberships (org_id, user_id, role_id, title) values (org, uid, owner_role, 'Owner');
  insert into public.desks (org_id, key, name, restricted) values
    (org, 'staff', 'General Staff Desk', false), (org, 'registry', 'Registry and Correspondence', false),
    (org, 'executive', 'Executive Desk', true), (org, 'finance', 'Finance and Accounts', true),
    (org, 'hr', 'Human Resources', true), (org, 'audit', 'Audit and Risk', true);
  perform private.write_audit(org, 'organisation.created', 'organisation', org::text, jsonb_build_object('name', p_name));
  return org;
end $$;

create or replace function public.invite_staff(p_org uuid, p_email text, p_role_key text, p_department uuid default null, p_title text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  rid uuid;
  inv uuid;
  em  text := lower(btrim(p_email));
begin
  if not private.role_has_permission(p_org, 'users.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select id into rid from public.roles where org_id = p_org and key = p_role_key;
  if rid is null then raise exception 'unknown role' using errcode = '22023'; end if;
  if not private.can_assign_role(p_org, rid) then
    raise exception 'you cannot assign a role with more authority than your own' using errcode = '42501';
  end if;
  if exists (select 1 from public.memberships m join public.profiles p on p.id = m.user_id
              where m.org_id = p_org and p.email = em and m.status in ('active', 'suspended')) then
    raise exception 'this person is already a member' using errcode = '23505';
  end if;
  insert into public.invitations (org_id, email, role_id, department_id, title, invited_by)
  values (p_org, em, rid, p_department, p_title, auth.uid()) returning id into inv;
  perform private.write_audit(p_org, 'staff.invited', 'invitation', inv::text, jsonb_build_object('email', em, 'role', p_role_key));
  return inv;
end $$;

-- Called by a signed-in user after Supabase Auth has verified their email.
create or replace function public.accept_invitations()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  em  text;
  verified boolean;
  inv record;
  n integer := 0;
begin
  if uid is null then raise exception 'authentication required' using errcode = '28000'; end if;
  select lower(u.email), u.email_confirmed_at is not null into em, verified from auth.users u where u.id = uid;
  if not coalesce(verified, false) then raise exception 'verify your email first' using errcode = '42501'; end if;
  for inv in select * from public.invitations where email = em and status = 'pending' and expires_at > now() loop
    insert into public.memberships (org_id, user_id, role_id, department_id, title)
    values (inv.org_id, uid, inv.role_id, inv.department_id, inv.title)
    on conflict (org_id, user_id) do update
      set role_id = excluded.role_id, department_id = excluded.department_id, title = excluded.title, status = 'active'
      where public.memberships.status = 'removed';
    update public.invitations set status = 'accepted' where id = inv.id;
    perform private.write_audit(inv.org_id, 'staff.joined', 'membership', uid::text, jsonb_build_object('email', em));
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.revoke_invitation(p_invitation uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare inv public.invitations;
begin
  select * into inv from public.invitations where id = p_invitation;
  if inv.id is null or not private.role_has_permission(inv.org_id, 'users.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.invitations set status = 'revoked' where id = p_invitation and status = 'pending';
  perform private.write_audit(inv.org_id, 'invitation.revoked', 'invitation', p_invitation::text);
end $$;

-- Suspend, reactivate or remove. Revokes the person's temporary grants.
create or replace function public.set_member_status(p_org uuid, p_user uuid, p_status text, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare target_role uuid;
begin
  if p_status not in ('active', 'suspended', 'removed') then raise exception 'invalid status' using errcode = '22023'; end if;
  if not private.role_has_permission(p_org, 'users.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  select role_id into target_role from public.memberships where org_id = p_org and user_id = p_user;
  if target_role is null then raise exception 'no such member' using errcode = '02000'; end if;
  if not private.can_assign_role(p_org, target_role) then
    raise exception 'you cannot change a member with more authority than your own' using errcode = '42501';
  end if;
  update public.memberships set status = p_status where org_id = p_org and user_id = p_user;
  if p_status <> 'active' then
    update public.access_grants set revoked_at = now() where org_id = p_org and user_id = p_user and revoked_at is null;
  end if;
  perform private.write_audit(p_org, 'member.status.' || p_status, 'membership', p_user::text, jsonb_build_object('reason', p_reason));
end $$;

create or replace function public.change_member_role(p_org uuid, p_user uuid, p_role_key text)
returns void language plpgsql security definer set search_path = '' as $$
declare new_role uuid; old_role uuid;
begin
  if not private.role_has_permission(p_org, 'permissions.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  select id into new_role from public.roles where org_id = p_org and key = p_role_key;
  select role_id into old_role from public.memberships where org_id = p_org and user_id = p_user;
  if new_role is null or old_role is null then raise exception 'unknown role or member' using errcode = '22023'; end if;
  if not private.can_assign_role(p_org, new_role) or not private.can_assign_role(p_org, old_role) then
    raise exception 'you cannot assign or change a role with more authority than your own' using errcode = '42501';
  end if;
  update public.memberships set role_id = new_role where org_id = p_org and user_id = p_user;
  perform private.write_audit(p_org, 'member.role.changed', 'membership', p_user::text, jsonb_build_object('role', p_role_key));
end $$;

-- Temporary access: scoped, time-limited (max 7 days), revocable, auditable.
-- The issuer must hold the permission through their ROLE (a temporary grant
-- cannot be re-issued), and the recipient must be an active member.
create or replace function public.issue_access_grant(p_org uuid, p_user uuid, p_permission text, p_minutes integer, p_purpose text,
                                                    p_desk uuid default null, p_single_use boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare gid uuid;
begin
  if not private.role_has_permission(p_org, 'access.issue') then raise exception 'not allowed' using errcode = '42501'; end if;
  if not private.role_has_permission(p_org, p_permission) then
    raise exception 'you can only grant permissions you hold through your own role' using errcode = '42501';
  end if;
  if p_minutes is null or p_minutes < 1 or p_minutes > 7 * 24 * 60 then raise exception 'duration must be 1 minute to 7 days' using errcode = '22023'; end if;
  if not exists (select 1 from public.memberships where org_id = p_org and user_id = p_user and status = 'active') then
    raise exception 'recipient is not an active member' using errcode = '22023';
  end if;
  if p_desk is not null and not exists (select 1 from public.desks where id = p_desk and org_id = p_org) then
    raise exception 'desk does not belong to this organisation' using errcode = '22023';
  end if;
  insert into public.access_grants (org_id, user_id, permission, desk_id, purpose, issued_by, expires_at, single_use)
  values (p_org, p_user, p_permission, p_desk, p_purpose, auth.uid(), now() + make_interval(mins => p_minutes), p_single_use)
  returning id into gid;
  perform private.write_audit(p_org, 'access.granted', 'access_grant', gid::text,
    jsonb_build_object('recipient', p_user, 'permission', p_permission, 'minutes', p_minutes, 'purpose', p_purpose));
  return gid;
end $$;

create or replace function public.revoke_access_grant(p_grant uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare g public.access_grants;
begin
  select * into g from public.access_grants where id = p_grant;
  if g.id is null or not private.role_has_permission(g.org_id, 'access.issue') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.access_grants set revoked_at = now() where id = p_grant and revoked_at is null;
  perform private.write_audit(g.org_id, 'access.revoked', 'access_grant', p_grant::text);
end $$;

-- Function execution: signed-in users only
revoke execute on all functions in schema public from public, anon;
grant execute on function public.create_organisation(text, text, text), public.invite_staff(uuid, text, text, uuid, text),
  public.accept_invitations(), public.revoke_invitation(uuid), public.set_member_status(uuid, uuid, text, text),
  public.change_member_role(uuid, uuid, text), public.issue_access_grant(uuid, uuid, text, integer, text, uuid, boolean),
  public.revoke_access_grant(uuid) to authenticated;
revoke execute on all functions in schema private from public, anon;
grant execute on function private.is_active_member(uuid), private.role_has_permission(uuid, text),
  private.has_permission(uuid, text), private.caller_role_permissions(uuid), private.can_assign_role(uuid, uuid) to authenticated;
