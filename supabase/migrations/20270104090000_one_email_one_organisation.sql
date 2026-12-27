-- Stage 11D: organisations may share a name, never an email address, and one account
-- cannot open a second organisation of its own by repeating the sign-up.
-- A person can still belong to any number of organisations by invitation.
-- Additive: existing rows are not removed or merged.

-- Give the first organisation each owner opened that owner's address, where it has none
-- and nobody else is using it, so the rule also covers organisations that already exist.
with owned as (
  select o.id, lower(u.email) as email,
         row_number() over (partition by m.user_id order by o.created_at, o.id) as n
  from public.organisations o
  join public.memberships m on m.org_id = o.id and m.status = 'active'
  join public.roles r on r.id = m.role_id and r.key = 'owner'
  join auth.users u on u.id = m.user_id
  where o.created_by = m.user_id
), pick as (
  select distinct on (email) id, email from owned where n = 1 order by email, id
)
update public.organisations o set official_email = p.email
from pick p
where o.id = p.id and o.official_email is null
  and p.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  and not exists (select 1 from public.organisations x where lower(x.official_email) = p.email);

create unique index if not exists organisations_official_email_unique
  on public.organisations (lower(official_email)) where official_email is not null;

create or replace function private.guard_new_organisation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  em text;
begin
  if new.created_by is null then return new; end if;
  -- two sign-ups for the same account at the same moment must queue, not both pass
  perform pg_advisory_xact_lock(hashtextextended(new.created_by::text, 0));
  select lower(u.email) into em from auth.users u where u.id = new.created_by;
  if exists (
    select 1 from public.memberships m
    join public.roles r on r.id = m.role_id and r.key = 'owner'
    join public.organisations o on o.id = m.org_id and o.status = 'active'
    where m.user_id = new.created_by and m.status = 'active'
  ) then
    raise exception 'an organisation already exists for this email' using errcode = '23505';
  end if;
  if new.official_email is null and em ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then new.official_email := em; end if;
  if new.official_email is not null and exists (
    select 1 from public.organisations o where lower(o.official_email) = lower(new.official_email)
  ) then
    raise exception 'this email is already used by an organisation' using errcode = '23505';
  end if;
  return new;
end $$;

revoke execute on function private.guard_new_organisation() from public, anon, authenticated;

drop trigger if exists organisations_guard_new on public.organisations;
create trigger organisations_guard_new before insert on public.organisations
  for each row execute function private.guard_new_organisation();
