-- Stage 9B: organisation offline policy and policy-checked offline copies of documents.
-- An administrator decides whether staff may keep copies on their devices, up to which security level, how large,
-- and for how long. The database enforces it: a device can only obtain an offline copy through offline_copy_path(),
-- which applies the same access check as a normal download and then the organisation's policy.

create table public.offline_policy (
  org_id        uuid primary key references public.organisations(id) on delete cascade,
  enabled       boolean not null default true,
  max_security  text    not null default 'Internal' check (max_security in ('Public','Internal','Confidential','Highly Confidential')),
  max_file_mb   int     not null default 25  check (max_file_mb between 1 and 200),
  max_total_mb  int     not null default 200 check (max_total_mb between 10 and 2000),
  expiry_days   int     not null default 14  check (expiry_days between 1 and 90),
  updated_by    uuid references public.profiles(id) on delete set null,
  updated_at    timestamptz not null default now()
);
alter table public.offline_policy enable row level security;
revoke all on public.offline_policy from anon, authenticated;

create or replace function private.security_rank(p text) returns int language sql immutable set search_path = '' as $$
  select case p when 'Public' then 0 when 'Internal' then 1 when 'Confidential' then 2 when 'Highly Confidential' then 3 else 99 end
$$;

-- Any active member may read the policy that applies to them (defaults when none has been saved).
create or replace function public.offline_policy(p_org uuid)
returns table (enabled boolean, max_security text, max_file_mb int, max_total_mb int, expiry_days int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_active_member(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
    select coalesce(o.enabled, true), coalesce(o.max_security, 'Internal'), coalesce(o.max_file_mb, 25),
           coalesce(o.max_total_mb, 200), coalesce(o.expiry_days, 14)
      from (select 1) s left join public.offline_policy o on o.org_id = p_org;
end $$;

create or replace function public.set_offline_policy(p_org uuid, p_enabled boolean, p_max_security text, p_max_file_mb int, p_max_total_mb int, p_expiry_days int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.offline_policy (org_id, enabled, max_security, max_file_mb, max_total_mb, expiry_days, updated_by, updated_at)
  values (p_org, coalesce(p_enabled, true), coalesce(p_max_security, 'Internal'), coalesce(p_max_file_mb, 25), coalesce(p_max_total_mb, 200), coalesce(p_expiry_days, 14), auth.uid(), now())
  on conflict (org_id) do update set enabled = excluded.enabled, max_security = excluded.max_security, max_file_mb = excluded.max_file_mb,
    max_total_mb = excluded.max_total_mb, expiry_days = excluded.expiry_days, updated_by = excluded.updated_by, updated_at = now();
  perform private.write_audit(p_org, 'offline.policy_changed', 'organisation', p_org::text,
    jsonb_build_object('enabled', p_enabled, 'max_security', p_max_security, 'max_file_mb', p_max_file_mb, 'max_total_mb', p_max_total_mb, 'expiry_days', p_expiry_days));
end $$;

-- The only way to obtain a file for keeping on a device. Same access check as a download, then the policy.
create or replace function public.offline_copy_path(p_version uuid)
returns table (storage_path text, file_name text, mime text, sha256 text, size_bytes bigint, document_id uuid, title text, file_number text,
               security text, version_label text, row_version int, expiry_days int, max_total_mb int)
language plpgsql security definer set search_path = '' as $$
declare v public.document_versions; d public.documents; pol record;
begin
  select * into v from public.document_versions where id = p_version and state = 'stored';
  if v.id is null or v.storage_path is null then raise exception 'file not found' using errcode = 'P0002'; end if;
  perform private.load_doc_for(v.document_id, 'documents.download');
  select * into d from public.documents where id = v.document_id;
  select * into pol from public.offline_policy(v.org_id);
  if not pol.enabled then raise exception 'your organisation does not allow offline copies' using errcode = '42501'; end if;
  if private.security_rank(d.security) > private.security_rank(pol.max_security) then
    raise exception 'documents marked % may not be kept offline by your organisation', d.security using errcode = '42501';
  end if;
  if coalesce(v.size_bytes, 0) > pol.max_file_mb::bigint * 1048576 then
    raise exception 'this file is larger than your organisation allows offline (% MB)', pol.max_file_mb using errcode = '42501';
  end if;
  perform private.write_audit(v.org_id, 'document.offline_copy', 'document', v.document_id::text, jsonb_build_object('version', v.label));
  return query select v.storage_path, v.file_name, v.mime, v.sha256, v.size_bytes, d.id, d.title, d.file_number, d.security, v.label, d.row_version,
                      pol.expiry_days, pol.max_total_mb;
end $$;

revoke all on function public.offline_policy(uuid), public.set_offline_policy(uuid, boolean, text, int, int, int), public.offline_copy_path(uuid) from public, anon;
grant execute on function public.offline_policy(uuid), public.set_offline_policy(uuid, boolean, text, int, int, int), public.offline_copy_path(uuid) to authenticated;
