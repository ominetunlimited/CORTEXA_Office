-- Stage 8c-3: an organisation may choose the lock-screen background for everyone, or let each person choose.
-- Adds one editable configuration section, 'lock_screen': { "mode": "user" | "fixed", "background": "<key>" }.
-- Everything else in update_org_config is unchanged.

create or replace function public.update_org_config(p_org uuid, p_section text, p_value jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  objects text[] := array['terminology', 'roles', 'notifications', 'metadata', 'structure', 'term_options', 'lock_screen'];
  arrays  text[] := array['departments', 'dashboard', 'workflows', 'document_categories', 'correspondence_categories', 'reports', 'onboarding', 'subsectors'];
  e jsonb;
begin
  if not private.role_has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  -- 'privacy' and 'modules' are deliberately not editable here: privacy safeguards are set by the sector
  -- template, and modules are switched through set_org_module so entitlements are enforced.
  if not (p_section = any (objects) or p_section = any (arrays)) then raise exception 'this section cannot be edited' using errcode = '22023'; end if;
  if p_value is null or octet_length(p_value::text) > 32768 then raise exception 'invalid configuration value' using errcode = '22023'; end if;
  if p_section = any (objects) and jsonb_typeof(p_value) <> 'object' then raise exception 'invalid configuration value' using errcode = '22023'; end if;
  if p_section = 'lock_screen' then
    if coalesce(p_value ->> 'mode', '') not in ('user', 'fixed') then raise exception 'invalid configuration value' using errcode = '22023'; end if;
    if p_value ? 'background' and coalesce(p_value ->> 'background', '') !~ '^[a-z0-9_-]{1,40}$' then raise exception 'invalid configuration value' using errcode = '22023'; end if;
    if (select count(*) from jsonb_object_keys(p_value)) > 2 or exists (select 1 from jsonb_object_keys(p_value) k where k not in ('mode', 'background')) then
      raise exception 'invalid configuration value' using errcode = '22023';
    end if;
  end if;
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
