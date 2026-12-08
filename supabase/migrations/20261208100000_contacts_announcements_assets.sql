-- Stage 6A: contacts, announcements and the asset register on the server. Additive.
-- Same pattern as every earlier stage: clients never write these tables, each change is a permission-checked
-- function that writes an audit row, and row-level security decides what can be read.
--
-- Contacts: the organisation's external address book. Every active member can read it; creating needs
--   documents.create; changing a contact needs its creator, the registry or an administrator.
-- Announcements: published by administrators or the executive desk. Everyone sees organisation-wide ones; a
--   department-targeted one is seen by that department, the publisher, and the administrators and executive desk.
--   Publishing notifies the audience through the notification table.
-- Assets: the register of equipment and property. Cost is financial data, so the register is read by holders of
--   finance.view, finance.manage or org.manage, plus whoever the asset is assigned to. Managed by finance.manage
--   or org.manage.
-- Not here: editing or retracting an announcement, asset depreciation, asset movement history beyond the audit log.

-- ---------------------------------------------------------------------------
-- Contacts
-- ---------------------------------------------------------------------------
create table public.contacts (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organisations(id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 200),
  position     text not null default '' check (char_length(position) <= 200),
  organisation text not null default '' check (char_length(organisation) <= 200),
  email        text not null default '' check (char_length(email) <= 254),
  phone        text not null default '' check (char_length(phone) <= 60),
  address      text not null default '' check (char_length(address) <= 500),
  website      text not null default '' check (char_length(website) <= 300),
  notes        text not null default '' check (char_length(notes) <= 2000),
  tags         text[] not null default '{}' check (cardinality(tags) <= 20),
  created_by   uuid references public.profiles(id),
  row_version  int not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index contacts_org on public.contacts (org_id, name);

-- ---------------------------------------------------------------------------
-- Announcements
-- ---------------------------------------------------------------------------
create table public.announcements (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references public.organisations(id) on delete cascade,
  title                text not null check (char_length(btrim(title)) between 1 and 200),
  body                 text not null default '' check (char_length(body) <= 4000),
  priority             text not null default 'Routine' check (priority in ('Routine','Important','Urgent')),
  target_department_id uuid references public.departments(id) on delete cascade,
  expires_at           date,
  created_by           uuid not null references public.profiles(id),
  created_at           timestamptz not null default now()
);
create index announcements_org on public.announcements (org_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Assets
-- ---------------------------------------------------------------------------
create table public.assets (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organisations(id) on delete cascade,
  asset_code    text not null check (char_length(btrim(asset_code)) between 1 and 80),
  name          text not null check (char_length(btrim(name)) between 1 and 200),
  category      text not null default 'General' check (char_length(category) between 1 and 80),
  serial        text check (char_length(serial) <= 120),
  purchase_date date,
  cost          numeric(14,2) check (cost is null or cost >= 0),
  condition     text check (char_length(condition) <= 80),
  assigned_to   uuid references public.profiles(id),
  department_id uuid references public.departments(id) on delete set null,
  location      text check (char_length(location) <= 200),
  status        text not null default 'Available' check (status in ('Available','Assigned','Under Repair','Lost','Retired','Disposed')),
  row_version   int not null default 1,
  created_by    uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (org_id, asset_code),
  check (status <> 'Assigned' or assigned_to is not null)
);
create index assets_org on public.assets (org_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Row-level security: select only
-- ---------------------------------------------------------------------------
alter table public.contacts enable row level security;
alter table public.announcements enable row level security;
alter table public.assets enable row level security;
revoke all on public.contacts, public.announcements, public.assets from anon, authenticated;
grant select on public.contacts, public.announcements, public.assets to authenticated;

create policy contacts_read on public.contacts for select to authenticated using (private.is_active_member(org_id));
create policy announcements_read on public.announcements for select to authenticated using (
  private.is_active_member(org_id) and (
    target_department_id is null
    or created_by = auth.uid()
    or target_department_id = private.caller_department(org_id)
    or private.has_permission(org_id, 'org.manage')
    or private.role_has_permission(org_id, 'executive.desk')));
create policy assets_read on public.assets for select to authenticated using (
  private.is_active_member(org_id) and (
    assigned_to = auth.uid()
    or private.has_permission(org_id, 'finance.view')
    or private.has_permission(org_id, 'finance.manage')
    or private.has_permission(org_id, 'org.manage')));

-- ---------------------------------------------------------------------------
-- Contacts
-- ---------------------------------------------------------------------------
create or replace function public.create_contact(
  p_org uuid, p_name text, p_position text default '', p_organisation text default '', p_email text default '', p_phone text default '',
  p_address text default '', p_website text default '', p_notes text default '', p_tags text[] default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := gen_random_uuid();
begin
  if not private.has_permission(p_org, 'documents.create') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_name is null or char_length(btrim(p_name)) = 0 then raise exception 'invalid contact' using errcode = '22023'; end if;
  if p_email is not null and p_email <> '' and p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid contact' using errcode = '22023'; end if;
  insert into public.contacts (id, org_id, name, position, organisation, email, phone, address, website, notes, tags, created_by)
  values (cid, p_org, btrim(p_name), coalesce(left(p_position, 200), ''), coalesce(left(p_organisation, 200), ''), coalesce(left(btrim(p_email), 254), ''),
          coalesce(left(p_phone, 60), ''), coalesce(left(p_address, 500), ''), coalesce(left(p_website, 300), ''), coalesce(left(p_notes, 2000), ''),
          coalesce(p_tags, '{}'), auth.uid());
  perform private.write_audit(p_org, 'contact.created', 'contact', cid::text, jsonb_build_object('name', btrim(p_name)));
  return cid;
end $$;

create or replace function public.update_contact(
  p_id uuid, p_expected int, p_name text default null, p_position text default null, p_organisation text default null, p_email text default null,
  p_phone text default null, p_address text default null, p_website text default null, p_notes text default null, p_tags text[] default null)
returns int language plpgsql security definer set search_path = '' as $$
declare c public.contacts; rv int;
begin
  select * into c from public.contacts where id = p_id;
  if c.id is null or not private.is_active_member(c.org_id) then raise exception 'contact not found' using errcode = 'P0002'; end if;
  if not (c.created_by = auth.uid() or private.has_permission(c.org_id, 'registry.manage') or private.has_permission(c.org_id, 'org.manage')) then
    raise exception 'not allowed' using errcode = '42501'; end if;
  if c.row_version <> p_expected then raise exception 'the contact was changed by someone else' using errcode = '40001'; end if;
  if p_name is not null and char_length(btrim(p_name)) = 0 then raise exception 'invalid contact' using errcode = '22023'; end if;
  if p_email is not null and p_email <> '' and p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid contact' using errcode = '22023'; end if;
  update public.contacts set
      name = coalesce(nullif(btrim(p_name), ''), name), position = coalesce(left(p_position, 200), position), organisation = coalesce(left(p_organisation, 200), organisation),
      email = coalesce(left(btrim(p_email), 254), email), phone = coalesce(left(p_phone, 60), phone), address = coalesce(left(p_address, 500), address),
      website = coalesce(left(p_website, 300), website), notes = coalesce(left(p_notes, 2000), notes), tags = coalesce(p_tags, tags),
      row_version = row_version + 1, updated_at = now()
   where id = p_id returning row_version into rv;
  perform private.write_audit(c.org_id, 'contact.updated', 'contact', p_id::text, '{}'::jsonb);
  return rv;
end $$;

-- ---------------------------------------------------------------------------
-- Announcements
-- ---------------------------------------------------------------------------
create or replace function public.publish_announcement(
  p_org uuid, p_title text, p_body text default '', p_priority text default 'Routine', p_department uuid default null, p_expires date default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare aid uuid := gen_random_uuid(); u uuid;
begin
  if not (private.has_permission(p_org, 'org.manage') or private.role_has_permission(p_org, 'executive.desk')) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_title is null or char_length(btrim(p_title)) = 0 or p_priority not in ('Routine','Important','Urgent') then raise exception 'invalid announcement' using errcode = '22023'; end if;
  if p_expires is not null and p_expires < current_date then raise exception 'invalid announcement' using errcode = '22023'; end if;
  if p_department is not null and not exists (select 1 from public.departments d where d.id = p_department and d.org_id = p_org) then
    raise exception 'unknown department' using errcode = '22023'; end if;
  insert into public.announcements (id, org_id, title, body, priority, target_department_id, expires_at, created_by)
  values (aid, p_org, btrim(p_title), coalesce(left(p_body, 4000), ''), p_priority, p_department, p_expires, auth.uid());
  for u in select m.user_id from public.memberships m
            where m.org_id = p_org and m.status = 'active' and (p_department is null or m.department_id = p_department) loop
    perform private.notify(p_org, u, 'System', 'Announcement: ' || btrim(p_title), left(coalesce(p_body, ''), 300), jsonb_build_object('name', 'dashboard'));
  end loop;
  perform private.write_audit(p_org, 'announcement.published', 'announcement', aid::text, jsonb_build_object('priority', p_priority));
  return aid;
end $$;

-- ---------------------------------------------------------------------------
-- Assets
-- ---------------------------------------------------------------------------
create or replace function private.can_manage_assets(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_permission(p_org, 'finance.manage') or private.has_permission(p_org, 'org.manage');
$$;

create or replace function public.register_asset(
  p_org uuid, p_name text, p_category text default 'General', p_serial text default null, p_purchase_date date default null, p_cost numeric default null,
  p_condition text default null, p_department uuid default null, p_location text default null, p_asset_code text default null)
returns table (asset_id uuid, asset_code text)
language plpgsql security definer set search_path = '' as $$
declare aid uuid := gen_random_uuid(); code text;
begin
  if not private.can_manage_assets(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_name is null or char_length(btrim(p_name)) = 0 or (p_cost is not null and p_cost < 0) then raise exception 'invalid asset' using errcode = '22023'; end if;
  if p_department is not null and not exists (select 1 from public.departments d where d.id = p_department and d.org_id = p_org) then
    raise exception 'unknown department' using errcode = '22023'; end if;
  code := nullif(btrim(coalesce(p_asset_code, '')), '');
  if code is null then code := private.next_ref(p_org, 'asset', p_department); end if;
  if exists (select 1 from public.assets a where a.org_id = p_org and a.asset_code = code) then raise exception 'that asset code is already in use' using errcode = '23505'; end if;
  insert into public.assets (id, org_id, asset_code, name, category, serial, purchase_date, cost, condition, department_id, location, created_by)
  values (aid, p_org, code, btrim(p_name), coalesce(nullif(btrim(p_category), ''), 'General'), nullif(left(btrim(coalesce(p_serial, '')), 120), ''), p_purchase_date, p_cost,
          nullif(left(btrim(coalesce(p_condition, '')), 80), ''), p_department, nullif(left(btrim(coalesce(p_location, '')), 200), ''), auth.uid());
  perform private.write_audit(p_org, 'asset.registered', 'asset', aid::text, jsonb_build_object('code', code));
  return query select aid, code;
end $$;

create or replace function public.set_asset_status(p_id uuid, p_expected int, p_status text, p_assignee uuid default null)
returns int language plpgsql security definer set search_path = '' as $$
declare a public.assets; rv int;
begin
  select * into a from public.assets where id = p_id;
  if a.id is null or not private.is_active_member(a.org_id) then raise exception 'asset not found' using errcode = 'P0002'; end if;
  if not private.can_manage_assets(a.org_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if a.row_version <> p_expected then raise exception 'the asset was changed by someone else' using errcode = '40001'; end if;
  if p_status not in ('Available','Assigned','Under Repair','Lost','Retired','Disposed') then raise exception 'invalid asset' using errcode = '22023'; end if;
  if a.status = 'Disposed' then raise exception 'a disposed asset cannot be changed' using errcode = '55000'; end if;
  if p_status = 'Assigned' and (p_assignee is null or not exists (select 1 from public.memberships m where m.org_id = a.org_id and m.user_id = p_assignee and m.status = 'active')) then
    raise exception 'that person is not an active member of this organisation' using errcode = '22023'; end if;
  update public.assets set status = p_status,
      assigned_to = case when p_status = 'Assigned' then p_assignee else null end,
      row_version = row_version + 1, updated_at = now()
   where id = p_id returning row_version into rv;
  if p_status = 'Assigned' then
    perform private.notify(a.org_id, p_assignee, 'System', 'An asset was assigned to you', a.asset_code || ' ' || a.name, jsonb_build_object('name', 'assets'));
  end if;
  perform private.write_audit(a.org_id, 'asset.status', 'asset', p_id::text, jsonb_build_object('from', a.status, 'to', p_status));
  return rv;
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function
  public.create_contact(uuid, text, text, text, text, text, text, text, text, text[]),
  public.update_contact(uuid, int, text, text, text, text, text, text, text, text, text[]),
  public.publish_announcement(uuid, text, text, text, uuid, date),
  public.register_asset(uuid, text, text, text, date, numeric, text, uuid, text, text),
  public.set_asset_status(uuid, int, text, uuid)
  from public, anon;
grant execute on function
  public.create_contact(uuid, text, text, text, text, text, text, text, text, text[]),
  public.update_contact(uuid, int, text, text, text, text, text, text, text, text, text[]),
  public.publish_announcement(uuid, text, text, text, uuid, date),
  public.register_asset(uuid, text, text, text, date, numeric, text, uuid, text, text),
  public.set_asset_status(uuid, int, text, uuid)
  to authenticated;
revoke execute on function private.can_manage_assets(uuid) from public, anon;
