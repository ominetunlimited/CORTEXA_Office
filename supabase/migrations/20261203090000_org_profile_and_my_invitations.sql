-- Phase 6: organisation profile fields and invitee-visible invitations.
-- Additive only. Existing rows keep working: every new column is nullable or defaulted.

alter table public.organisations
  add column if not exists country   text check (country is null or country ~ '^[A-Z]{2}$'),
  add column if not exists sector    text check (sector is null or char_length(sector) <= 60),
  add column if not exists subsector text check (subsector is null or char_length(subsector) <= 80),
  add column if not exists size_band text check (size_band is null or size_band in ('1-10','11-50','51-200','201-1000','1000+')),
  add column if not exists language  text not null default 'en' check (language ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  add column if not exists currency  text not null default 'USD' check (currency ~ '^[A-Z]{3}$');

-- Replace the three-argument version with one that takes the registration profile.
-- Calls that pass only (p_name, p_type, p_timezone) keep working through the defaults.
drop function if exists public.create_organisation(text, text, text);

create or replace function public.create_organisation(
  p_name text,
  p_type text default 'other',
  p_timezone text default 'UTC',
  p_country text default null,
  p_sector text default null,
  p_subsector text default null,
  p_size text default null,
  p_language text default 'en',
  p_currency text default 'USD')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  org uuid;
  owner_role uuid;
begin
  if uid is null then raise exception 'authentication required' using errcode = '28000'; end if;
  if not exists (select 1 from auth.users u where u.id = uid and u.email_confirmed_at is not null) then
    raise exception 'verify your email first' using errcode = '42501';
  end if;
  insert into public.organisations (name, org_type, timezone, country, sector, subsector, size_band, language, currency, created_by)
  values (btrim(p_name),
          coalesce(nullif(btrim(p_type), ''), 'other'),
          coalesce(nullif(btrim(p_timezone), ''), 'UTC'),
          nullif(upper(btrim(p_country)), ''),
          nullif(btrim(p_sector), ''),
          nullif(btrim(p_subsector), ''),
          nullif(btrim(p_size), ''),
          coalesce(nullif(btrim(p_language), ''), 'en'),
          coalesce(nullif(upper(btrim(p_currency)), ''), 'USD'),
          uid)
  returning id into org;
  perform private.seed_org_roles(org);
  select id into owner_role from public.roles where org_id = org and key = 'owner';
  insert into public.memberships (org_id, user_id, role_id, title) values (org, uid, owner_role, 'Owner');
  insert into public.desks (org_id, key, name, restricted) values
    (org, 'staff', 'General Staff Desk', false), (org, 'registry', 'Registry and Correspondence', false),
    (org, 'executive', 'Executive Desk', true), (org, 'finance', 'Finance and Accounts', true),
    (org, 'hr', 'Human Resources', true), (org, 'audit', 'Audit and Risk', true);
  perform private.write_audit(org, 'organisation.created', 'organisation', org::text,
    jsonb_build_object('name', btrim(p_name), 'country', upper(btrim(p_country)), 'sector', p_sector));
  return org;
end $$;

-- An invited person is not yet a member, so RLS hides the invitation from them.
-- This returns only their own pending invitations, matched on their verified email.
create or replace function public.my_pending_invitations()
returns table (invitation_id uuid, org_name text, role_name text, title text, expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  em text;
  verified boolean;
begin
  if uid is null then raise exception 'authentication required' using errcode = '28000'; end if;
  select lower(u.email), u.email_confirmed_at is not null into em, verified from auth.users u where u.id = uid;
  if not coalesce(verified, false) then return; end if;
  return query
    select i.id, o.name, r.name, i.title, i.expires_at
    from public.invitations i
    join public.organisations o on o.id = i.org_id
    join public.roles r on r.id = i.role_id
    where i.email = em and i.status = 'pending' and i.expires_at > now() and o.status = 'active'
    order by i.created_at desc;
end $$;

revoke execute on function public.create_organisation(text, text, text, text, text, text, text, text, text) from public, anon;
revoke execute on function public.my_pending_invitations() from public, anon;
grant execute on function public.create_organisation(text, text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.my_pending_invitations() to authenticated;
