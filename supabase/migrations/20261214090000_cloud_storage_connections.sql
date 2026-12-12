-- Stage 7B: cloud storage connections.
-- Additive. Connections hold NON-secret settings (provider, bucket, folder, region). Secrets (access keys,
-- OAuth tokens) live in storage_connection_secrets, encrypted by the storage-connector Edge Function, in a table
-- no client role can read or write. Every change is a permission-checked RPC that writes an audit row.
--   organisation connections: created and removed by administrators (org.manage), usable by every member
--   personal connections:     created, used and removed by their owner only
-- An organisation can switch either kind off (org_storage_policy). CORTEXA-managed storage is unaffected.

create table public.storage_providers (
  key     text primary key check (key ~ '^[a-z][a-z0-9_]{1,30}$'),
  name    text not null,
  adapter text not null check (adapter in ('s3','webdav','oauth')),
  sort    int  not null default 100
);
insert into public.storage_providers (key, name, adapter, sort) values
  ('google_drive', 'Google Drive', 'oauth', 10),
  ('onedrive', 'Microsoft OneDrive and SharePoint', 'oauth', 20),
  ('dropbox', 'Dropbox', 'oauth', 30),
  ('box', 'Box', 'oauth', 40),
  ('aws_s3', 'Amazon S3', 's3', 50),
  ('cloudflare_r2', 'Cloudflare R2', 's3', 60),
  ('backblaze_b2', 'Backblaze B2', 's3', 70),
  ('wasabi', 'Wasabi', 's3', 80),
  ('digitalocean_spaces', 'DigitalOcean Spaces', 's3', 90),
  ('minio', 'MinIO (self-hosted S3)', 's3', 100),
  ('nextcloud', 'Nextcloud', 'webdav', 110),
  ('owncloud', 'ownCloud', 'webdav', 120);

create table public.org_storage_policy (
  org_id                 uuid primary key references public.organisations(id) on delete cascade,
  allow_organisation     boolean not null default true,
  allow_personal         boolean not null default true,
  updated_by             uuid references public.profiles(id),
  updated_at             timestamptz not null default now()
);

create table public.storage_connections (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organisations(id) on delete cascade,
  scope           text not null check (scope in ('organisation','personal')),
  provider_key    text not null references public.storage_providers(key),
  label           text not null check (char_length(btrim(label)) between 1 and 80),
  config          jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object' and pg_column_size(config) < 4096),
  status          text not null default 'Pending' check (status in ('Pending','Connected','Needs attention')),
  last_checked_at timestamptz,
  last_error      text check (char_length(last_error) <= 500),
  created_by      uuid not null references public.profiles(id),
  created_at      timestamptz not null default now(),
  row_version     int not null default 1
);
create unique index storage_connections_org_label on public.storage_connections (org_id, lower(btrim(label))) where scope = 'organisation';
create unique index storage_connections_personal_label on public.storage_connections (org_id, created_by, lower(btrim(label))) where scope = 'personal';

create table public.storage_connection_secrets (
  connection_id uuid primary key references public.storage_connections(id) on delete cascade,
  ciphertext    text not null,
  updated_at    timestamptz not null default now()
);

create or replace function private.can_use_storage_connection(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.storage_connections c
                  where c.id = p_id and private.is_active_member(c.org_id)
                    and (c.scope = 'organisation' or c.created_by = auth.uid()));
$$;

alter table public.storage_providers enable row level security;
alter table public.org_storage_policy enable row level security;
alter table public.storage_connections enable row level security;
alter table public.storage_connection_secrets enable row level security;
revoke all on public.storage_providers, public.org_storage_policy, public.storage_connections, public.storage_connection_secrets from anon, authenticated;
grant select on public.storage_providers, public.org_storage_policy, public.storage_connections to authenticated;
create policy storage_providers_read on public.storage_providers for select to authenticated using (true);
create policy storage_policy_read on public.org_storage_policy for select to authenticated using (private.is_active_member(org_id));
create policy storage_connections_read on public.storage_connections for select to authenticated using (private.can_use_storage_connection(id));
-- storage_connection_secrets: RLS on, no policy and no grants. Only the service role (the Edge Function) can touch it.
revoke execute on function private.can_use_storage_connection(uuid) from public, anon;
grant execute on function private.can_use_storage_connection(uuid) to authenticated;

create or replace function public.set_storage_policy(p_org uuid, p_allow_org boolean, p_allow_personal boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_active_member(p_org) or not private.has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.org_storage_policy (org_id, allow_organisation, allow_personal, updated_by, updated_at)
  values (p_org, coalesce(p_allow_org, true), coalesce(p_allow_personal, true), auth.uid(), now())
  on conflict (org_id) do update set allow_organisation = excluded.allow_organisation, allow_personal = excluded.allow_personal, updated_by = auth.uid(), updated_at = now();
  perform private.write_audit(p_org, 'storage.policy', 'storage_policy', p_org::text, jsonb_build_object('organisation', p_allow_org, 'personal', p_allow_personal));
end $$;

create or replace function public.create_storage_connection(p_org uuid, p_scope text, p_provider text, p_label text, p_config jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := gen_random_uuid(); pol public.org_storage_policy; k text; v jsonb;
begin
  if not private.is_active_member(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_scope not in ('organisation','personal') then raise exception 'invalid scope' using errcode = '22023'; end if;
  if p_scope = 'organisation' and not private.has_permission(p_org, 'org.manage') then raise exception 'only an administrator can connect organisation storage' using errcode = '42501'; end if;
  select * into pol from public.org_storage_policy where org_id = p_org;
  if p_scope = 'organisation' and pol.org_id is not null and not pol.allow_organisation then raise exception 'organisation cloud storage is switched off for this organisation' using errcode = '42501'; end if;
  if p_scope = 'personal' and pol.org_id is not null and not pol.allow_personal then raise exception 'personal cloud storage is switched off for this organisation' using errcode = '42501'; end if;
  if not exists (select 1 from public.storage_providers where key = p_provider) then raise exception 'unknown provider' using errcode = '22023'; end if;
  if nullif(btrim(coalesce(p_label, '')), '') is null then raise exception 'give the connection a name' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_config, '{}'::jsonb)) <> 'object' then raise exception 'invalid settings' using errcode = '22023'; end if;
  for k, v in select * from jsonb_each(coalesce(p_config, '{}'::jsonb)) loop
    if k not in ('endpoint','region','bucket','prefix','baseUrl','folder') or jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 300 then
      raise exception 'invalid setting %', k using errcode = '22023'; end if;
  end loop;
  begin
    insert into public.storage_connections (id, org_id, scope, provider_key, label, config, created_by)
    values (cid, p_org, p_scope, p_provider, left(btrim(p_label), 80), coalesce(p_config, '{}'::jsonb), auth.uid());
  exception when unique_violation then raise exception 'a connection with that name already exists' using errcode = '23505'; end;
  perform private.write_audit(p_org, 'storage.connection_created', 'storage_connection', cid::text, jsonb_build_object('provider', p_provider, 'scope', p_scope, 'label', p_label));
  return cid;
end $$;

create or replace function public.set_storage_connection_status(p_id uuid, p_status text, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.storage_connections;
begin
  select * into c from public.storage_connections where id = p_id;
  if c.id is null or not private.can_use_storage_connection(p_id) then raise exception 'connection not found' using errcode = 'P0002'; end if;
  if p_status not in ('Pending','Connected','Needs attention') then raise exception 'invalid status' using errcode = '22023'; end if;
  update public.storage_connections set status = p_status, last_checked_at = now(), last_error = case when p_status = 'Connected' then null else left(p_error, 500) end, row_version = row_version + 1 where id = p_id;
  if p_status = 'Connected' and c.status <> 'Connected' then
    perform private.write_audit(c.org_id, 'storage.connected', 'storage_connection', p_id::text, jsonb_build_object('provider', c.provider_key));
  end if;
end $$;

create or replace function public.remove_storage_connection(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.storage_connections;
begin
  select * into c from public.storage_connections where id = p_id;
  if c.id is null or not private.can_use_storage_connection(p_id) then raise exception 'connection not found' using errcode = 'P0002'; end if;
  if not (c.created_by = auth.uid() or (c.scope = 'organisation' and private.has_permission(c.org_id, 'org.manage'))) then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.storage_connections where id = p_id;
  perform private.write_audit(c.org_id, 'storage.connection_removed', 'storage_connection', p_id::text, jsonb_build_object('provider', c.provider_key, 'label', c.label));
end $$;

-- Every file copied to or from a cloud account leaves an audit row, and is allowed only if the person could
-- download (export) or upload (import) that document in CORTEXA anyway.
create or replace function public.record_storage_transfer(p_connection uuid, p_document uuid, p_direction text, p_remote_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.storage_connections; d public.documents;
begin
  select * into c from public.storage_connections where id = p_connection;
  if c.id is null or not private.can_use_storage_connection(p_connection) then raise exception 'connection not found' using errcode = 'P0002'; end if;
  if p_direction not in ('export','import') then raise exception 'invalid direction' using errcode = '22023'; end if;
  select * into d from public.documents where id = p_document and org_id = c.org_id and deleted_at is null;
  if d.id is null or not private.can_view_doc(p_document) then raise exception 'document not found' using errcode = 'P0002'; end if;
  if p_direction = 'export' and not private.has_permission(c.org_id, 'documents.download') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_direction = 'import' and not private.has_permission(c.org_id, 'documents.upload') then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.write_audit(c.org_id, 'storage.' || p_direction || 'ed', 'document', p_document::text,
    jsonb_build_object('provider', c.provider_key, 'connection', c.label, 'file', left(coalesce(p_remote_name, ''), 200), 'file_number', d.file_number));
end $$;

revoke execute on function public.set_storage_policy(uuid, boolean, boolean), public.create_storage_connection(uuid, text, text, text, jsonb),
  public.set_storage_connection_status(uuid, text, text), public.remove_storage_connection(uuid), public.record_storage_transfer(uuid, uuid, text, text) from public, anon;
grant execute on function public.set_storage_policy(uuid, boolean, boolean), public.create_storage_connection(uuid, text, text, text, jsonb),
  public.set_storage_connection_status(uuid, text, text), public.remove_storage_connection(uuid), public.record_storage_transfer(uuid, uuid, text, text) to authenticated;
