-- Found by the live check: an organisation must always keep one active owner (a database rule), so the only active
-- owner cannot leave even when other administrators exist. Treat that as a blocker too, and make the nightly job
-- survive one bad account instead of stopping for everybody.
create or replace function private.account_blockers(p_user uuid)
returns table (org_id uuid, org_name text) language sql stable security definer set search_path = '' as $$
  select o.id, o.name
  from public.memberships m
  join public.organisations o on o.id = m.org_id
  join public.roles r on r.id = m.role_id
  where m.user_id = p_user and m.status = 'active'
    and (
      (r.key = 'owner' and not exists (
        select 1 from public.memberships m2 join public.roles r2 on r2.id = m2.role_id
        where m2.org_id = m.org_id and m2.user_id <> p_user and m2.status = 'active' and r2.key = 'owner'))
      or
      (exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission = 'org.manage')
       and not exists (
        select 1 from public.memberships m3
        join public.role_permissions rp3 on rp3.role_id = m3.role_id and rp3.permission = 'org.manage'
        where m3.org_id = m.org_id and m3.user_id <> p_user and m3.status = 'active'))
    )
$$;

create or replace function private.purge_due_accounts()
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in select id from public.profiles where account_status = 'deletion_pending' and deletion_due_at <= now() loop
    begin
      perform private.purge_one_account(r.id);
      n := n + 1;
    exception when others then
      raise warning 'account purge skipped for %: %', r.id, sqlerrm;
    end;
  end loop;
  return n;
end $$;

revoke execute on function private.account_blockers(uuid), private.purge_due_accounts() from public, anon, authenticated;
