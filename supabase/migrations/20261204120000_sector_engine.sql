-- Stage 1C: sector configuration engine.
-- Data-driven and versioned: sector templates are rows, each organisation receives its own copy at
-- registration, customises that copy freely, and upgrades to newer template versions only by
-- ADDING what is new. Nothing an organisation has customised or removed is overwritten.
-- Template seeds are in the next migration (generated from src/config/sectors/*.json).

-- ---------------------------------------------------------------------------
-- Module catalogue (platform level). 'available' means the module is built and working in the app.
-- Modules that are only planned are recorded so sector configurations can name them, but they are
-- never presented as working features.
-- ---------------------------------------------------------------------------
create table public.modules (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]*$'),
  name        text not null,
  pillar      text not null check (pillar in ('information', 'operations', 'people', 'intelligence')),
  is_core     boolean not null default false,
  available   boolean not null default false,
  feature_key text references public.features(key),
  sort_order  int not null default 100
);

insert into public.modules (key, name, pillar, is_core, available, feature_key, sort_order) values
  ('dashboard',      'Dashboard',               'intelligence', true,  true,  null, 10),
  ('correspondence', 'Correspondence',          'information',  true,  true,  null, 20),
  ('documents',      'Documents',               'information',  true,  true,  null, 30),
  ('approvals',      'Approvals',               'operations',   true,  true,  null, 40),
  ('tasks',          'Tasks',                   'operations',   true,  true,  null, 50),
  ('calendar',       'Calendar',                'operations',   true,  true,  null, 60),
  ('notes',          'Notes',                   'information',  true,  true,  null, 70),
  ('departments',    'Departments',             'people',       true,  true,  null, 80),
  ('contacts',       'Contacts',                'people',       true,  true,  null, 90),
  ('announcements',  'Announcements',           'people',       true,  true,  null, 100),
  ('secretary',      'Secretary Desk',          'people',       false, true,  null, 110),
  ('executive',      'Executive Desk',          'people',       false, true,  null, 120),
  ('matters',        'Matters',                 'information',  false, true,  null, 130),
  ('meetings',       'Meetings and Minutes',    'operations',   false, true,  null, 140),
  ('deadlines',      'Deadline Centre',         'operations',   false, true,  null, 150),
  ('finance',        'Finance',                 'operations',   false, true,  null, 160),
  ('assets',         'Assets',                  'operations',   false, true,  null, 170),
  ('reports',        'Reports',                 'intelligence', false, true,  null, 180),
  ('archive',        'Archive',                 'information',  false, true,  null, 190),
  ('integrations',   'Integrations',            'operations',   false, true,  null, 200),
  -- sector extensions: planned, not yet built
  ('registry',            'Registry',                         'information',  false, false, null, 300),
  ('academic_admin',      'Academic Administration',          'operations',   false, false, null, 310),
  ('senate_committee',    'Senate and Committee Administration','operations', false, false, null, 320),
  ('student_affairs',     'Student Affairs Administration',   'people',       false, false, null, 330),
  ('exam_admin',          'Examination Administration',       'operations',   false, false, null, 340),
  ('staff_admin',         'Staff Administration',             'people',       false, false, null, 350),
  ('hr_admin',            'Human Resources Administration',   'people',       false, false, null, 360),
  ('procurement',         'Procurement',                      'operations',   false, false, null, 370),
  ('audit_compliance',    'Audit and Compliance',             'intelligence', false, false, null, 380),
  ('policy_tracking',     'Policy and Programme Tracking',    'operations',   false, false, null, 390),
  ('inter_agency',        'Inter-Agency Collaboration',       'people',       false, false, 'collaboration.external', 400),
  ('external_collaboration','External Collaboration',         'people',       false, false, 'collaboration.external', 410),
  ('medical_committee',   'Medical Committee Administration', 'operations',   false, false, null, 420),
  ('facilities',          'Facilities and Maintenance',       'operations',   false, false, null, 430),
  ('quality_assurance',   'Quality Assurance',                'intelligence', false, false, null, 440),
  ('contracts',           'Contracts',                        'information',  false, false, null, 450),
  ('projects',            'Project Management',               'operations',   false, false, null, 460),
  ('programmes',          'Programme Administration',         'operations',   false, false, null, 470),
  ('grants',              'Grant Administration',             'operations',   false, false, null, 480),
  ('meal',                'Monitoring, Evaluation, Accountability and Learning', 'intelligence', false, false, null, 490),
  ('partners',            'Partner Management',               'people',       false, false, null, 500),
  ('field_ops',           'Field Operations',                 'operations',   false, false, null, 510);

-- ---------------------------------------------------------------------------
-- Templates and per-organisation copies
-- ---------------------------------------------------------------------------
create table public.sector_templates (
  sector_key   text not null check (sector_key ~ '^[a-z][a-z0-9_]*$'),
  version      int  not null check (version >= 1),
  name         text not null,
  status       text not null default 'published' check (status in ('draft', 'published', 'retired')),
  config       jsonb not null check (jsonb_typeof(config) = 'object'),
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  primary key (sector_key, version)
);

create table public.org_config (
  org_id           uuid primary key references public.organisations(id) on delete cascade,
  sector_key       text,
  template_version int,
  config           jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  updated_at       timestamptz not null default now(),
  updated_by       uuid references auth.users(id),
  foreign key (sector_key, template_version) references public.sector_templates (sector_key, version)
);

create table public.org_modules (
  org_id     uuid not null references public.organisations(id) on delete cascade,
  module_key text not null references public.modules(key),
  enabled    boolean not null,
  source     text not null check (source in ('core', 'sector', 'admin')),
  updated_at timestamptz not null default now(),
  primary key (org_id, module_key)
);

alter table public.modules          enable row level security;
alter table public.sector_templates enable row level security;
alter table public.org_config       enable row level security;
alter table public.org_modules      enable row level security;

create policy modules_read          on public.modules          for select to authenticated using (true);
create policy sector_templates_read on public.sector_templates for select to authenticated using (status = 'published');
create policy org_config_read       on public.org_config       for select to authenticated using (private.is_active_member(org_id));
create policy org_modules_read      on public.org_modules      for select to authenticated using (private.is_active_member(org_id));

revoke all on public.modules, public.sector_templates, public.org_config, public.org_modules from anon, authenticated;
grant select on public.modules, public.sector_templates, public.org_config, public.org_modules to authenticated;

-- ---------------------------------------------------------------------------
-- JSON helpers for safe template upgrades.
-- An element counts as new only if it is in the new template, NOT in the organisation's copy and
-- NOT in the template version the organisation started from. So something the organisation deleted
-- is never re-added, and something it changed is never replaced.
-- ---------------------------------------------------------------------------
create or replace function private.json_id(e jsonb)
returns text language sql immutable set search_path = '' as $$
  select case jsonb_typeof(e) when 'object' then e ->> 'key' when 'string' then e #>> '{}' else e::text end;
$$;

create or replace function private.json_merge(cur jsonb, new jsonb, base jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare r jsonb; k text; v jsonb; e jsonb;
begin
  if cur is null then return new; end if;
  if jsonb_typeof(cur) = 'array' and jsonb_typeof(new) = 'array' then
    r := cur;
    for e in select * from jsonb_array_elements(new) loop
      if not exists (select 1 from jsonb_array_elements(cur) c where private.json_id(c) is not distinct from private.json_id(e))
         and not (jsonb_typeof(base) = 'array' and exists (select 1 from jsonb_array_elements(base) b where private.json_id(b) is not distinct from private.json_id(e)))
      then r := r || jsonb_build_array(e); end if;
    end loop;
    return r;
  elsif jsonb_typeof(cur) = 'object' and jsonb_typeof(new) = 'object' then
    r := cur;
    for k, v in select * from jsonb_each(new) loop
      if not (cur ? k) then
        if not (jsonb_typeof(base) = 'object' and base ? k) then r := r || jsonb_build_object(k, v); end if;
      else
        r := r || jsonb_build_object(k, private.json_merge(cur -> k, v, case when jsonb_typeof(base) = 'object' then base -> k end));
      end if;
    end loop;
    return r;
  end if;
  return cur;
end $$;

create or replace function private.json_additions(cur jsonb, new jsonb, base jsonb, path text default '')
returns text[] language plpgsql immutable set search_path = '' as $$
declare out text[] := '{}'; k text; v jsonb; e jsonb; sub text;
begin
  if cur is null then return array[path]; end if;
  if jsonb_typeof(cur) = 'array' and jsonb_typeof(new) = 'array' then
    for e in select * from jsonb_array_elements(new) loop
      if not exists (select 1 from jsonb_array_elements(cur) c where private.json_id(c) is not distinct from private.json_id(e))
         and not (jsonb_typeof(base) = 'array' and exists (select 1 from jsonb_array_elements(base) b where private.json_id(b) is not distinct from private.json_id(e)))
      then out := out || (path || ':' || coalesce(private.json_id(e), '?')); end if;
    end loop;
  elsif jsonb_typeof(cur) = 'object' and jsonb_typeof(new) = 'object' then
    for k, v in select * from jsonb_each(new) loop
      sub := case when path = '' then k else path || '.' || k end;
      if not (cur ? k) then
        if not (jsonb_typeof(base) = 'object' and base ? k) then out := out || sub; end if;
      else
        out := out || private.json_additions(cur -> k, v, case when jsonb_typeof(base) = 'object' then base -> k end, sub);
      end if;
    end loop;
  end if;
  return out;
end $$;

-- ---------------------------------------------------------------------------
-- Applying a template to an organisation
-- ---------------------------------------------------------------------------
create or replace function private.apply_sector_template(p_org uuid, p_sector text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.sector_templates;
  key text := nullif(lower(btrim(p_sector)), '');
begin
  select * into t from public.sector_templates
   where sector_key = key and status = 'published' order by version desc limit 1;

  if t.sector_key is null then
    -- No matching template: the organisation still gets the core modules and can choose a sector later.
    insert into public.org_config (org_id) values (p_org) on conflict (org_id) do nothing;
  else
    insert into public.org_config (org_id, sector_key, template_version, config)
    values (p_org, t.sector_key, t.version, t.config)
    on conflict (org_id) do update
      set sector_key = excluded.sector_key, template_version = excluded.template_version, config = excluded.config, updated_at = now()
      where public.org_config.sector_key is null;
  end if;

  insert into public.org_modules (org_id, module_key, enabled, source)
  select p_org, m.key, true, 'core' from public.modules m where m.is_core
  on conflict do nothing;

  if t.sector_key is not null then
    insert into public.org_modules (org_id, module_key, enabled, source)
    select p_org, m.key, (rec.kind = 'recommended'), 'sector'
      from (select jsonb_array_elements_text(coalesce(t.config -> 'modules' -> 'recommended', '[]'::jsonb)) as k, 'recommended' as kind
            union all
            select jsonb_array_elements_text(coalesce(t.config -> 'modules' -> 'optional', '[]'::jsonb)), 'optional') rec
      join public.modules m on m.key = rec.k
    on conflict do nothing;
  end if;
end $$;

create or replace function private.on_organisation_sector()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.apply_sector_template(new.id, new.sector);
  return new;
end $$;

create trigger organisations_apply_sector after insert on public.organisations
  for each row execute function private.on_organisation_sector();

-- ---------------------------------------------------------------------------
-- Read model for navigation: what each module is to this organisation right now.
--   active  : on, built, and included in the plan
--   locked  : on and built, but the plan does not include it (upgrade path)
--   off     : built, available to switch on
--   planned : named by the sector configuration but not built yet (never shown as working)
-- ---------------------------------------------------------------------------
create or replace function public.my_modules(p_org uuid)
returns table (module_key text, name text, pillar text, is_core boolean, state text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_member(p_org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select m.key, m.name, m.pillar, m.is_core,
      case
        when not m.available then 'planned'
        when om.enabled is not true then 'off'
        when m.feature_key is not null and not (select e.enabled from private.entitlement(p_org, m.feature_key) e) then 'locked'
        else 'active' end
    from public.modules m
    join public.org_modules om on om.org_id = p_org and om.module_key = m.key
    order by m.sort_order;
end $$;

-- ---------------------------------------------------------------------------
-- Customisation (organisation managers only)
-- ---------------------------------------------------------------------------
create or replace function public.choose_sector(p_org uuid, p_sector text)
returns void language plpgsql security definer set search_path = '' as $$
declare key text := lower(btrim(p_sector));
begin
  if not private.role_has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.org_config where org_id = p_org and sector_key is null) then
    raise exception 'this organisation already has a sector' using errcode = '23505';
  end if;
  if not exists (select 1 from public.sector_templates where sector_key = key and status = 'published') then
    raise exception 'unknown sector' using errcode = '22023';
  end if;
  perform private.apply_sector_template(p_org, key);
  update public.organisations set sector = key where id = p_org;
  perform private.write_audit(p_org, 'config.sector_chosen', 'org_config', p_org::text, jsonb_build_object('sector', key));
end $$;

create or replace function public.update_org_config(p_org uuid, p_section text, p_value jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  objects text[] := array['terminology', 'roles', 'notifications', 'metadata', 'structure', 'term_options'];
  arrays  text[] := array['departments', 'dashboard', 'workflows', 'document_categories', 'correspondence_categories', 'reports', 'onboarding', 'subsectors'];
  e jsonb;
begin
  if not private.role_has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  -- 'privacy' and 'modules' are deliberately not editable here: privacy safeguards are set by the sector
  -- template, and modules are switched through set_org_module so entitlements are enforced.
  if not (p_section = any (objects) or p_section = any (arrays)) then raise exception 'this section cannot be edited' using errcode = '22023'; end if;
  if p_value is null or octet_length(p_value::text) > 32768 then raise exception 'invalid configuration value' using errcode = '22023'; end if;
  if p_section = any (objects) and jsonb_typeof(p_value) <> 'object' then raise exception 'invalid configuration value' using errcode = '22023'; end if;
  if p_section = any (arrays) then
    if jsonb_typeof(p_value) <> 'array' then raise exception 'invalid configuration value' using errcode = '22023'; end if;
    for e in select * from jsonb_array_elements(p_value) loop
      if jsonb_typeof(e) not in ('string', 'object') or (jsonb_typeof(e) = 'object' and coalesce(e ->> 'key', '') !~ '^[a-z][a-z0-9_]*$') then
        raise exception 'invalid configuration value' using errcode = '22023';
      end if;
    end loop;
  end if;
  update public.org_config
     set config = jsonb_set(config, array[p_section], p_value, true), updated_at = now(), updated_by = auth.uid()
   where org_id = p_org;
  if not found then raise exception 'organisation has no configuration' using errcode = '22023'; end if;
  perform private.write_audit(p_org, 'config.updated', 'org_config', p_org::text, jsonb_build_object('section', p_section));
end $$;

create or replace function public.set_org_module(p_org uuid, p_module text, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.modules;
begin
  if not private.role_has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into m from public.modules where key = p_module;
  if m.key is null then raise exception 'unknown module' using errcode = '22023'; end if;
  if not m.available then raise exception 'this module is not available yet' using errcode = '22023'; end if;
  if not p_enabled and m.is_core then raise exception 'core modules cannot be switched off' using errcode = '22023'; end if;
  if p_enabled and m.feature_key is not null then perform private.require_feature(p_org, m.feature_key); end if;
  insert into public.org_modules (org_id, module_key, enabled, source) values (p_org, p_module, p_enabled, 'admin')
  on conflict (org_id, module_key) do update set enabled = excluded.enabled, source = 'admin', updated_at = now();
  perform private.write_audit(p_org, case when p_enabled then 'config.module_enabled' else 'config.module_disabled' end,
                              'module', p_module, '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- Controlled template upgrades
-- ---------------------------------------------------------------------------
create or replace function public.template_upgrade_status(p_org uuid)
returns table (sector_key text, current_version int, latest_version int, upgrade_available boolean, additions text[])
language plpgsql stable security definer set search_path = '' as $$
declare c public.org_config; latest public.sector_templates; base public.sector_templates;
begin
  if not private.role_has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into c from public.org_config where org_id = p_org;
  if c.sector_key is null then return; end if;
  select * into latest from public.sector_templates t where t.sector_key = c.sector_key and t.status = 'published' order by t.version desc limit 1;
  select * into base from public.sector_templates t where t.sector_key = c.sector_key and t.version = c.template_version;
  sector_key := c.sector_key; current_version := c.template_version; latest_version := latest.version;
  upgrade_available := latest.version > c.template_version;
  additions := case when upgrade_available then private.json_additions(c.config, latest.config, base.config) else '{}' end;
  return next;
end $$;

create or replace function public.apply_template_upgrade(p_org uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare c public.org_config; latest public.sector_templates; base public.sector_templates; adds text[];
begin
  if not private.role_has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into c from public.org_config where org_id = p_org for update;
  if c.sector_key is null then raise exception 'this organisation has no sector template' using errcode = '22023'; end if;
  select * into latest from public.sector_templates t where t.sector_key = c.sector_key and t.status = 'published' order by t.version desc limit 1;
  if latest.version <= c.template_version then raise exception 'already on the latest template' using errcode = '22023'; end if;
  select * into base from public.sector_templates t where t.sector_key = c.sector_key and t.version = c.template_version;
  adds := private.json_additions(c.config, latest.config, base.config);
  update public.org_config
     set config = private.json_merge(c.config, latest.config, base.config), template_version = latest.version,
         updated_at = now(), updated_by = auth.uid()
   where org_id = p_org;
  -- Newly recommended modules arrive switched OFF; a manager decides whether to turn them on.
  insert into public.org_modules (org_id, module_key, enabled, source)
  select p_org, m.key, false, 'sector'
    from (select jsonb_array_elements_text(coalesce(latest.config -> 'modules' -> 'recommended', '[]'::jsonb)) k
          union select jsonb_array_elements_text(coalesce(latest.config -> 'modules' -> 'optional', '[]'::jsonb))) n
    join public.modules m on m.key = n.k
   where not exists (select 1 from public.org_modules om where om.org_id = p_org and om.module_key = m.key)
  on conflict do nothing;
  perform private.write_audit(p_org, 'config.template_upgraded', 'org_config', p_org::text,
    jsonb_build_object('sector', c.sector_key, 'from', c.template_version, 'to', latest.version, 'added', to_jsonb(adds)));
  return adds;
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function private.json_id(jsonb), private.json_merge(jsonb, jsonb, jsonb), private.json_additions(jsonb, jsonb, jsonb, text),
  private.apply_sector_template(uuid, text), private.on_organisation_sector() from public, anon, authenticated;
revoke execute on function public.my_modules(uuid), public.choose_sector(uuid, text), public.update_org_config(uuid, text, jsonb),
  public.set_org_module(uuid, text, boolean), public.template_upgrade_status(uuid), public.apply_template_upgrade(uuid) from public, anon;
grant execute on function public.my_modules(uuid), public.choose_sector(uuid, text), public.update_org_config(uuid, text, jsonb),
  public.set_org_module(uuid, text, boolean), public.template_upgrade_status(uuid), public.apply_template_upgrade(uuid) to authenticated;
