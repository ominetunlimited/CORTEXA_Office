-- Stage 2C: Blueprint resolver, step 2. Subsector overlays: small, additive specialisations of a sector template
-- (for example Food and beverage inside Manufacturing). An overlay can only ADD departments, workflows, categories,
-- reports, dashboard items and optional modules. It cannot change terminology, roles, structure, privacy or permissions,
-- and any module it names arrives switched OFF, so plan entitlements always win. Applying one writes a configuration
-- revision, so it can be previewed beforehand and undone through the configuration history.

create table public.subsector_overlays (
  sector_key   text not null,
  subsector_key text not null check (subsector_key ~ '^[a-z][a-z0-9_]*$'),
  version      int  not null default 1,
  label        text not null,
  description  text not null default '',
  status       text not null default 'draft' check (status in ('draft', 'published', 'retired')),
  config       jsonb not null check (jsonb_typeof(config) = 'object'),
  created_at   timestamptz not null default now(),
  primary key (sector_key, subsector_key, version)
);
alter table public.subsector_overlays enable row level security;
create policy subsector_overlays_read on public.subsector_overlays for select to authenticated using (status = 'published');
revoke all on public.subsector_overlays from anon, authenticated;
grant select on public.subsector_overlays to authenticated;

-- An overlay may only contain these sections, and 'modules' may only hold recommended/optional lists.
create or replace function private.check_overlay() returns trigger language plpgsql set search_path = '' as $$
declare k text;
begin
  for k in select jsonb_object_keys(new.config) loop
    if k not in ('departments', 'workflows', 'document_categories', 'correspondence_categories', 'reports', 'dashboard', 'onboarding', 'modules') then
      raise exception 'an overlay may not contain the section %', k using errcode = '22023';
    end if;
  end loop;
  if new.config ? 'modules' then
    for k in select jsonb_object_keys(new.config -> 'modules') loop
      if k not in ('recommended', 'optional') then raise exception 'invalid modules section in overlay' using errcode = '22023'; end if;
    end loop;
  end if;
  return new;
end $$;
create trigger subsector_overlay_check before insert or update on public.subsector_overlays
  for each row execute function private.check_overlay();

-- What overlays exist for this organisation's sector, and which one (if any) is applied.
create or replace function public.list_subsector_overlays(p_org uuid)
returns table (subsector_key text, label text, description text, version int, applied boolean)
language plpgsql stable security definer set search_path = '' as $$
declare c public.org_config;
begin
  if not private.has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into c from public.org_config where org_id = p_org;
  if c.sector_key is null then return; end if;
  return query
    select o.subsector_key, o.label, o.description, o.version, coalesce((c.config -> 'subsector' ->> 'key') = o.subsector_key, false)
      from public.subsector_overlays o
     where o.sector_key = c.sector_key and o.status = 'published'
       and o.version = (select max(x.version) from public.subsector_overlays x where x.sector_key = o.sector_key and x.subsector_key = o.subsector_key and x.status = 'published')
     order by o.label;
end $$;

-- Preview: exactly what applying would add. Nothing is changed.
create or replace function public.preview_subsector_overlay(p_org uuid, p_subsector text)
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare c public.org_config; o public.subsector_overlays;
begin
  if not private.has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into c from public.org_config where org_id = p_org;
  if c.sector_key is null then raise exception 'this organisation has no sector template' using errcode = '22023'; end if;
  select * into o from public.subsector_overlays x
   where x.sector_key = c.sector_key and x.subsector_key = p_subsector and x.status = 'published' order by x.version desc limit 1;
  if o.subsector_key is null then raise exception 'unknown specialisation' using errcode = '22023'; end if;
  return private.json_additions(c.config, o.config, null::jsonb);
end $$;

create or replace function public.apply_subsector_overlay(p_org uuid, p_subsector text)
returns text[] language plpgsql security definer set search_path = '' as $$
declare c public.org_config; o public.subsector_overlays; adds text[];
begin
  if not private.has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into c from public.org_config where org_id = p_org for update;
  if c.sector_key is null then raise exception 'this organisation has no sector template' using errcode = '22023'; end if;
  if c.config ? 'subsector' then
    raise exception 'a specialisation is already applied; restore an earlier revision in the configuration history to change it' using errcode = '22023';
  end if;
  select * into o from public.subsector_overlays x
   where x.sector_key = c.sector_key and x.subsector_key = p_subsector and x.status = 'published' order by x.version desc limit 1;
  if o.subsector_key is null then raise exception 'unknown specialisation' using errcode = '22023'; end if;
  adds := private.json_additions(c.config, o.config, null::jsonb);
  perform set_config('cortexa.config_reason', 'specialisation: ' || o.label, true);
  update public.org_config
     set config = jsonb_set(private.json_merge(c.config, o.config, null::jsonb), '{subsector}',
                            jsonb_build_object('key', o.subsector_key, 'version', o.version, 'label', o.label), true),
         updated_at = now(), updated_by = auth.uid()
   where org_id = p_org;
  perform set_config('cortexa.config_reason', '', true);
  -- Modules named by the overlay arrive switched OFF. An administrator turns them on through the normal path,
  -- which enforces the plan.
  insert into public.org_modules (org_id, module_key, enabled, source)
  select p_org, m.key, false, 'sector'
    from (select jsonb_array_elements_text(coalesce(o.config -> 'modules' -> 'recommended', '[]'::jsonb)) k
          union select jsonb_array_elements_text(coalesce(o.config -> 'modules' -> 'optional', '[]'::jsonb))) n
    join public.modules m on m.key = n.k
   where not exists (select 1 from public.org_modules om where om.org_id = p_org and om.module_key = m.key)
  on conflict do nothing;
  perform private.write_audit(p_org, 'config.subsector_applied', 'org_config', p_org::text,
    jsonb_build_object('subsector', o.subsector_key, 'version', o.version, 'added', to_jsonb(adds)));
  return adds;
end $$;

revoke execute on function private.check_overlay() from public, anon, authenticated;
revoke execute on function public.list_subsector_overlays(uuid), public.preview_subsector_overlay(uuid, text), public.apply_subsector_overlay(uuid, text) from public, anon;
grant execute on function public.list_subsector_overlays(uuid), public.preview_subsector_overlay(uuid, text), public.apply_subsector_overlay(uuid, text) to authenticated;
