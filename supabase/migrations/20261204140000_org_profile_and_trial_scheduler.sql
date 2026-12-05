-- Stage 1 gap fixes: organisation profile saved on the server, and a scheduler for trial expiry.

alter table public.organisations
  add column if not exists address       text check (address is null or char_length(address) <= 300),
  add column if not exists official_email text check (official_email is null or official_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column if not exists phone         text check (phone is null or char_length(phone) <= 40),
  add column if not exists logo_initials text check (logo_initials is null or logo_initials ~ '^[A-Z0-9]{1,2}$'),
  add column if not exists ref_prefix    text check (ref_prefix is null or ref_prefix ~ '^[A-Z]{2,5}$');

-- One audited write path. Name, contact details, initials and reference prefix; type and sector are
-- deliberately not editable here because they drive the workspace template.
create or replace function public.update_org_profile(p_org uuid, p_name text, p_address text default null, p_email text default null,
                                                    p_phone text default null, p_logo_initials text default null, p_ref_prefix text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare nm text := btrim(p_name);
begin
  if not private.role_has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if nm is null or char_length(nm) not between 2 and 120 then raise exception 'invalid organisation name' using errcode = '22023'; end if;
  update public.organisations
     set name = nm,
         address = nullif(btrim(p_address), ''),
         official_email = nullif(lower(btrim(p_email)), ''),
         phone = nullif(btrim(p_phone), ''),
         logo_initials = nullif(upper(btrim(p_logo_initials)), ''),
         ref_prefix = nullif(upper(btrim(p_ref_prefix)), '')
   where id = p_org;
  perform private.write_audit(p_org, 'org.profile_updated', 'organisation', p_org::text, '{}'::jsonb);
end $$;

revoke execute on function public.update_org_profile(uuid, text, text, text, text, text, text) from public, anon;
grant execute on function public.update_org_profile(uuid, text, text, text, text, text, text) to authenticated;
