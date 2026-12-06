-- Stage 3A: server-backed documents, immutable versions, private storage, registry numbers,
-- digital minutes, comments, search and clearance. Additive: nothing existing is altered
-- except one new column on roles.
--
-- Design rules (master Section 24, Part 6.5, Section 29, Section 30):
--  * Clients never write these tables. Every change goes through an RPC that checks permission,
--    clearance and tenancy, and writes an audit row.
--  * A saved version is immutable. A new revision is a new row; nothing is overwritten.
--  * Files live in a private bucket under server-minted paths. A version only becomes real once
--    the upload is confirmed (object exists, size matches, SHA-256 recorded, storage limit respected).
--  * Visibility is enforced in the database (row-level security), so search, storage and any
--    future AI retrieval inherit the same rule.
--  * Approved and Circulated statuses are reserved for the workflow engine (Stage 4) and cannot be
--    set by these RPCs yet.

-- ---------------------------------------------------------------------------
-- Clearance: how sensitive a document a role may read (0 Public .. 3 Highly Confidential).
-- Mirrors the client's role clearance. Provisional values for system roles; not editable by clients.
-- ---------------------------------------------------------------------------
alter table public.roles add column if not exists clearance smallint not null default 1 check (clearance between 0 and 3);

create or replace function private.set_role_clearance()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.is_system then
    new.clearance := case new.key
      when 'owner' then 3 when 'admin' then 3 when 'executive' then 3
      when 'secretary' then 2 when 'registry' then 2 when 'finance' then 2 when 'hr' then 2 when 'auditor' then 2
      else 1 end;
  end if;
  return new;
end $$;
drop trigger if exists roles_set_clearance on public.roles;
create trigger roles_set_clearance before insert on public.roles for each row execute function private.set_role_clearance();

update public.roles set clearance = case key
  when 'owner' then 3 when 'admin' then 3 when 'executive' then 3
  when 'secretary' then 2 when 'registry' then 2 when 'finance' then 2 when 'hr' then 2 when 'auditor' then 2
  else 1 end
 where is_system;

create or replace function private.sec_rank(p_level text)
returns int language sql immutable set search_path = '' as $$
  select case p_level when 'Public' then 0 when 'Internal' then 1 when 'Confidential' then 2 when 'Highly Confidential' then 3 else 99 end;
$$;

create or replace function private.caller_clearance(p_org uuid)
returns int language sql stable security definer set search_path = '' as $$
  select coalesce((select r.clearance from public.memberships m join public.roles r on r.id = m.role_id
                    where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active'), -1)::int;
$$;

create or replace function private.caller_department(p_org uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select m.department_id from public.memberships m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active';
$$;

-- ---------------------------------------------------------------------------
-- Registry numbers: atomic, per organisation, kind, department code and year.
-- ---------------------------------------------------------------------------
create table public.registry_counters (
  org_id     uuid not null references public.organisations(id) on delete cascade,
  kind       text not null check (kind ~ '^[a-z][a-z0-9_]{1,30}$'),
  dept_code  text not null,
  year       int  not null,
  last_value int  not null default 0,
  primary key (org_id, kind, dept_code, year)
);
alter table public.registry_counters enable row level security;
revoke all on public.registry_counters from anon, authenticated;

create or replace function private.next_ref(p_org uuid, p_kind text, p_department uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  prefix text; tz text; yr int; code text; n int;
begin
  select coalesce(o.ref_prefix, 'ORG'), coalesce(o.timezone, 'UTC') into prefix, tz from public.organisations o where o.id = p_org;
  begin yr := extract(year from (now() at time zone tz))::int; exception when others then yr := extract(year from now())::int; end;
  select coalesce(nullif(upper(btrim(d.code)), ''), 'GEN') into code from public.departments d where d.id = p_department and d.org_id = p_org;
  code := coalesce(code, 'GEN');
  insert into public.registry_counters as c (org_id, kind, dept_code, year, last_value) values (p_org, p_kind, code, yr, 1)
  on conflict (org_id, kind, dept_code, year) do update set last_value = c.last_value + 1
  returning c.last_value into n;
  return prefix || '/' || code || '/' || yr::text || '/' || lpad(n::text, 4, '0');
end $$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.documents (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organisations(id) on delete cascade,
  file_number     text not null,
  title           text not null check (char_length(btrim(title)) between 1 and 300),
  category        text not null default 'Other' check (category in
                    ('Policy','Report','Contract','Minutes','Scan','Memo','Briefing','Financial','Legal','Communication','Form','Other')),
  department_id   uuid references public.departments(id) on delete set null,
  owner_id        uuid not null references public.profiles(id),
  created_by      uuid not null references public.profiles(id),
  security        text not null default 'Internal' check (security in ('Public','Internal','Confidential','Highly Confidential')),
  status          text not null default 'Draft' check (status in ('Draft','In Review','Approved','Circulated','Archived')),
  retention       text not null default 'Active' check (retention in ('Active','Closed','Archived','Scheduled for Destruction')),
  legal_hold      boolean not null default false,
  tags            text[] not null default '{}' check (cardinality(tags) <= 20),
  body_text       text not null default '' check (char_length(body_text) <= 200000),
  ocr             boolean not null default false,
  route_to        uuid references public.profiles(id),
  current_version int not null default 0,
  row_version     int not null default 1,
  locked_by       uuid references public.profiles(id),
  lock_expires_at timestamptz,
  search          tsvector,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  unique (org_id, file_number)
);
create index documents_org_updated on public.documents (org_id, updated_at desc) where deleted_at is null;
create index documents_search on public.documents using gin (search);
create index documents_route on public.documents (route_to) where route_to is not null;

create or replace function private.documents_search_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.search := to_tsvector('simple', coalesce(new.title, '') || ' ' || coalesce(new.file_number, '') || ' ' ||
                                       coalesce(array_to_string(new.tags, ' '), '') || ' ' || coalesce(new.body_text, ''));
  return new;
end $$;
create trigger documents_search_trg before insert or update of title, tags, body_text on public.documents
  for each row execute function private.documents_search_update();

create table public.document_versions (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  document_id uuid not null references public.documents(id),
  version_no  int  not null check (version_no >= 1),
  label       text not null,
  kind        text not null default 'working' check (kind in ('working','submitted','reviewed','approved')),
  state       text not null default 'stored' check (state in ('pending','stored')),
  storage_path text,
  file_name   text not null check (char_length(file_name) between 1 and 200 and file_name !~ '[/\\]'),
  mime        text not null,
  size_bytes  bigint not null default 0 check (size_bytes >= 0),
  sha256      text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  body_text   text,
  note        text not null default '' check (char_length(note) <= 1000),
  author_id   uuid not null references public.profiles(id),
  created_at  timestamptz not null default now(),
  stored_at   timestamptz,
  unique (document_id, version_no)
);
create index document_versions_path on public.document_versions (storage_path) where storage_path is not null;

create table public.document_shares (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organisations(id) on delete cascade,
  document_id   uuid not null references public.documents(id),
  user_id       uuid references public.profiles(id),
  department_id uuid references public.departments(id),
  granted_by    uuid not null references public.profiles(id),
  created_at    timestamptz not null default now(),
  revoked_at    timestamptz,
  revoked_by    uuid references public.profiles(id),
  check ((user_id is null) <> (department_id is null))
);
create unique index document_shares_user_live on public.document_shares (document_id, user_id) where revoked_at is null and user_id is not null;
create unique index document_shares_dept_live on public.document_shares (document_id, department_id) where revoked_at is null and department_id is not null;

create table public.document_minutes (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  document_id uuid not null references public.documents(id),
  kind        text not null check (kind in ('Minute','Instruction','Response','Returned','Closed')),
  author_id   uuid not null references public.profiles(id),
  to_user_id  uuid references public.profiles(id),
  text        text not null check (char_length(btrim(text)) between 1 and 4000),
  due_date    date,
  urgent      boolean not null default false,
  created_at  timestamptz not null default now()
);
create index document_minutes_doc on public.document_minutes (document_id, created_at);
create index document_minutes_to on public.document_minutes (to_user_id) where to_user_id is not null;

create table public.document_comments (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  document_id uuid not null references public.documents(id),
  author_id   uuid not null references public.profiles(id),
  text        text not null check (char_length(btrim(text)) between 1 and 2000),
  created_at  timestamptz not null default now()
);
create index document_comments_doc on public.document_comments (document_id, created_at);

-- Immutability. A stored version, a minute and a comment can never be changed or removed
-- (except together with their whole organisation). Only a pending version may become stored.
create or replace function private.record_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.organisations o where o.id = old.org_id) then return old; end if;
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end $$;
create trigger document_minutes_immutable before update or delete on public.document_minutes
  for each row execute function private.record_immutable();
create trigger document_comments_immutable before update or delete on public.document_comments
  for each row execute function private.record_immutable();

create or replace function private.version_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.state = 'pending' or not exists (select 1 from public.organisations o where o.id = old.org_id) then return old; end if;
    raise exception 'a stored document version cannot be deleted' using errcode = '42501';
  end if;
  -- UPDATE: only pending -> stored, and only the fields confirmation sets
  if old.state = 'pending' and new.state = 'stored'
     and (new.id, new.org_id, new.document_id, new.version_no, new.label, new.kind, new.storage_path, new.file_name, new.mime, new.body_text, new.note, new.author_id, new.created_at)
         is not distinct from
         (old.id, old.org_id, old.document_id, old.version_no, old.label, old.kind, old.storage_path, old.file_name, old.mime, old.body_text, old.note, old.author_id, old.created_at)
  then return new; end if;
  raise exception 'a document version is immutable' using errcode = '42501';
end $$;
create trigger document_versions_guard before update or delete on public.document_versions
  for each row execute function private.version_guard();

-- ---------------------------------------------------------------------------
-- Visibility (one rule, used by row-level security, storage policies and search)
-- ---------------------------------------------------------------------------
create or replace function private.can_view_doc(p_doc uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.documents d
     where d.id = p_doc and d.deleted_at is null and private.is_active_member(d.org_id)
       and (
         d.owner_id = auth.uid() or d.created_by = auth.uid()
         or (
           private.has_permission(d.org_id, 'documents.view')
           and private.caller_clearance(d.org_id) >= private.sec_rank(d.security)
           and (
             private.sec_rank(d.security) <= 1
             or (d.department_id is not null and d.department_id = private.caller_department(d.org_id))
             or d.route_to = auth.uid()
             or exists (select 1 from public.document_shares s where s.document_id = d.id and s.revoked_at is null
                          and (s.user_id = auth.uid() or (s.department_id is not null and s.department_id = private.caller_department(d.org_id))))
             or exists (select 1 from public.document_minutes mn where mn.document_id = d.id and mn.to_user_id = auth.uid())
             or private.role_has_permission(d.org_id, 'executive.desk')
           )
         )
       )
  );
$$;

alter table public.documents          enable row level security;
alter table public.document_versions  enable row level security;
alter table public.document_shares    enable row level security;
alter table public.document_minutes   enable row level security;
alter table public.document_comments  enable row level security;

revoke all on public.documents, public.document_versions, public.document_shares, public.document_minutes, public.document_comments from anon, authenticated;
grant select on public.documents, public.document_versions, public.document_shares, public.document_minutes, public.document_comments to authenticated;

create policy documents_read  on public.documents         for select to authenticated using (private.can_view_doc(id));
create policy versions_read   on public.document_versions for select to authenticated
  using (private.can_view_doc(document_id) and (state = 'stored' or author_id = auth.uid()));
create policy shares_read     on public.document_shares   for select to authenticated using (private.can_view_doc(document_id));
create policy minutes_read    on public.document_minutes  for select to authenticated using (private.can_view_doc(document_id));
create policy comments_read   on public.document_comments for select to authenticated using (private.can_view_doc(document_id));

-- ---------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------
create or replace function private.doc_mime_ok(p_mime text)
returns boolean language sql immutable set search_path = '' as $$
  select p_mime = any (array[
    'application/pdf','text/plain','text/csv','text/markdown','application/rtf',
    'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.oasis.opendocument.text','application/vnd.oasis.opendocument.spreadsheet',
    'image/jpeg','image/png','image/tiff','image/webp','application/zip'])
$$;

-- Bytes of stored, distinct objects an organisation holds (restored versions share an object).
create or replace function private.org_storage_bytes(p_org uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(x.size_bytes), 0)::bigint from (
    select distinct on (v.storage_path) v.size_bytes
      from public.document_versions v where v.org_id = p_org and v.state = 'stored' and v.storage_path is not null
      order by v.storage_path, v.version_no) x;
$$;

-- Loads a document the caller may act on, or raises. p_perm is the action's permission.
create or replace function private.load_doc_for(p_doc uuid, p_perm text)
returns public.documents language plpgsql security definer set search_path = '' as $$
declare d public.documents;
begin
  select * into d from public.documents where id = p_doc and deleted_at is null;
  if d.id is null or not private.can_view_doc(p_doc) then raise exception 'document not found' using errcode = 'P0002'; end if;
  if p_perm is not null and not private.has_permission(d.org_id, p_perm) then raise exception 'not allowed' using errcode = '42501'; end if;
  return d;
end $$;

create or replace function private.check_lock(d public.documents)
returns void language plpgsql set search_path = '' as $$
begin
  if d.locked_by is not null and d.locked_by <> auth.uid() and d.lock_expires_at > now() then
    raise exception 'the document is locked by another officer' using errcode = '55P03';
  end if;
end $$;

create or replace function private.next_label(p_doc uuid, p_kind text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare lbl text; major int; minor int;
begin
  select v.label into lbl from public.document_versions v where v.document_id = p_doc order by v.version_no desc limit 1;
  if lbl is null then return '1.0'; end if;
  major := split_part(lbl, '.', 1)::int; minor := split_part(lbl, '.', 2)::int;
  return case when p_kind = 'submitted' then (major + 1)::text || '.0' else major::text || '.' || (minor + 1)::text end;
end $$;

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------
-- Creates a document and its first version. With a file, the version is pending and the caller uploads
-- to the returned path, then calls confirm_document_version.
create or replace function public.create_document(
  p_org uuid, p_title text, p_category text default 'Other', p_department uuid default null,
  p_security text default 'Internal', p_file_name text default null, p_mime text default null,
  p_size bigint default 0, p_has_file boolean default false, p_body text default '', p_tags text[] default '{}')
returns table (document_id uuid, version_id uuid, file_number text, storage_path text, row_version int)
language plpgsql security definer set search_path = '' as $$
declare
  d_id uuid := gen_random_uuid(); v_id uuid := gen_random_uuid(); ref text; path text;
  fname text := coalesce(nullif(btrim(p_file_name), ''), 'document');
  mime text := coalesce(nullif(btrim(p_mime), ''), case when p_has_file then null else 'text/plain' end);
begin
  if not private.has_permission(p_org, 'documents.create') or (p_has_file and not private.has_permission(p_org, 'documents.upload')) then
    raise exception 'not allowed' using errcode = '42501'; end if;
  if private.sec_rank(p_security) > private.caller_clearance(p_org) then raise exception 'you are not cleared to file a % document', p_security using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 300 then raise exception 'invalid title' using errcode = '22023'; end if;
  if p_department is not null and not exists (select 1 from public.departments x where x.id = p_department and x.org_id = p_org and x.active) then
    raise exception 'unknown department' using errcode = '22023'; end if;
  if fname ~ '[/\\]' or char_length(fname) > 200 then raise exception 'invalid file name' using errcode = '22023'; end if;
  if p_has_file then
    if not private.doc_mime_ok(mime) then raise exception 'this file type is not accepted' using errcode = '22023'; end if;
    if p_size <= 0 or p_size > 52428800 then raise exception 'files are limited to 50 MB' using errcode = '22023'; end if;
  end if;
  begin
    insert into public.documents (id, org_id, file_number, title, category, department_id, owner_id, created_by, security, tags, body_text, route_to)
    values (d_id, p_org, private.next_ref(p_org, 'doc', p_department), btrim(p_title), p_category, p_department, auth.uid(), auth.uid(), p_security,
            coalesce(p_tags, '{}'), coalesce(p_body, ''), null) returning documents.file_number into ref;
  exception when check_violation then raise exception 'invalid document details' using errcode = '22023'; end;
  path := case when p_has_file then p_org::text || '/' || d_id::text || '/' || v_id::text end;
  insert into public.document_versions (id, org_id, document_id, version_no, label, kind, state, storage_path, file_name, mime, size_bytes, body_text, note, author_id, stored_at)
  values (v_id, p_org, d_id, 1, '1.0', 'working', case when p_has_file then 'pending' else 'stored' end, path, fname, mime,
          case when p_has_file then p_size else char_length(coalesce(p_body, '')) end, nullif(p_body, ''), 'Created', auth.uid(),
          case when p_has_file then null else now() end);
  if not p_has_file then update public.documents set current_version = 1 where id = d_id; end if;
  perform private.write_audit(p_org, 'document.created', 'document', d_id::text, jsonb_build_object('file_number', ref, 'security', p_security));
  return query select d_id, v_id, ref, path, 1;
end $$;

-- Confirms an upload. The object must exist in storage and match the declared size.
create or replace function public.confirm_document_version(p_version uuid, p_size bigint, p_sha256 text)
returns table (document_id uuid, version_no int, row_version int)
language plpgsql security definer set search_path = '' as $$
declare
  v public.document_versions; lim bigint; ent_on boolean; found_size bigint; has_storage boolean := to_regclass('storage.objects') is not null;
begin
  select * into v from public.document_versions where id = p_version;
  if v.id is null or v.author_id <> auth.uid() or not private.is_active_member(v.org_id) then raise exception 'version not found' using errcode = 'P0002'; end if;
  if v.state <> 'pending' then raise exception 'this version is already confirmed' using errcode = '22023'; end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'a SHA-256 checksum is required' using errcode = '22023'; end if;
  if p_size is distinct from v.size_bytes then raise exception 'the uploaded size does not match' using errcode = '22023'; end if;
  if has_storage then
    execute 'select coalesce((metadata->>''size'')::bigint, -1) from storage.objects where bucket_id = ''org-documents'' and name = $1' into found_size using v.storage_path;
    if found_size is null then raise exception 'the file has not been uploaded' using errcode = '22023'; end if;
    if found_size >= 0 and found_size <> p_size then raise exception 'the stored file does not match the declared size' using errcode = '22023'; end if;
  end if;
  select e.enabled, e.limit_value into ent_on, lim from private.entitlement(v.org_id, 'storage.gb') e;
  if not coalesce(ent_on, false) then raise exception 'storage is not included in this plan' using errcode = '53400'; end if;
  if lim is not null and private.org_storage_bytes(v.org_id) + p_size > lim * 1073741824 then
    raise exception 'storage limit reached; upgrade the plan or remove files' using errcode = '53400'; end if;
  update public.document_versions set state = 'stored', size_bytes = p_size, sha256 = p_sha256, stored_at = now() where id = p_version;
  update public.documents set current_version = v.version_no, row_version = documents.row_version + 1, updated_at = now() where id = v.document_id;
  perform private.write_audit(v.org_id, 'document.version_stored', 'document', v.document_id::text,
                              jsonb_build_object('version', v.label, 'bytes', p_size, 'sha256', p_sha256));
  return query select d.id, v.version_no, d.row_version from public.documents d where d.id = v.document_id;
end $$;

-- A new revision. Optimistic concurrency: the caller states the row_version they saw.
create or replace function public.add_document_version(
  p_doc uuid, p_expected int, p_note text default '', p_kind text default 'working',
  p_file_name text default null, p_mime text default null, p_size bigint default 0, p_has_file boolean default false, p_body text default null)
returns table (version_id uuid, version_no int, label text, storage_path text, row_version int)
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents; v_id uuid := gen_random_uuid(); n int; lbl text; path text; fname text; mime text; rv int;
begin
  d := private.load_doc_for(p_doc, 'documents.edit');
  if p_kind not in ('working', 'submitted') then raise exception 'invalid version kind' using errcode = '22023'; end if;
  if p_kind = 'submitted' and not private.has_permission(d.org_id, 'documents.route') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_has_file and not private.has_permission(d.org_id, 'documents.upload') then raise exception 'not allowed' using errcode = '42501'; end if;
  if d.status = 'Archived' then raise exception 'an archived document cannot be revised' using errcode = '55000'; end if;
  perform private.check_lock(d);
  if d.row_version <> p_expected then raise exception 'the document was changed by someone else' using errcode = '40001'; end if;
  select coalesce(max(x.version_no), 0) + 1 into n from public.document_versions x where x.document_id = p_doc;
  lbl := private.next_label(p_doc, p_kind);
  fname := coalesce(nullif(btrim(p_file_name), ''), (select x.file_name from public.document_versions x where x.document_id = p_doc and x.version_no = n - 1), 'document');
  mime := coalesce(nullif(btrim(p_mime), ''), (select x.mime from public.document_versions x where x.document_id = p_doc and x.version_no = n - 1), 'text/plain');
  if fname ~ '[/\\]' or char_length(fname) > 200 then raise exception 'invalid file name' using errcode = '22023'; end if;
  if p_has_file then
    if not private.doc_mime_ok(mime) then raise exception 'this file type is not accepted' using errcode = '22023'; end if;
    if p_size <= 0 or p_size > 52428800 then raise exception 'files are limited to 50 MB' using errcode = '22023'; end if;
    path := d.org_id::text || '/' || d.id::text || '/' || v_id::text;
  end if;
  insert into public.document_versions (id, org_id, document_id, version_no, label, kind, state, storage_path, file_name, mime, size_bytes, body_text, note, author_id, stored_at)
  values (v_id, d.org_id, d.id, n, lbl, p_kind, case when p_has_file then 'pending' else 'stored' end, path, fname, mime,
          case when p_has_file then p_size else char_length(coalesce(p_body, '')) end, p_body, left(coalesce(p_note, ''), 1000), auth.uid(),
          case when p_has_file then null else now() end);
  if not p_has_file then
    update public.documents set current_version = n, row_version = documents.row_version + 1, updated_at = now(),
           body_text = coalesce(p_body, documents.body_text),
           status = case when p_kind = 'submitted' and documents.status = 'Draft' then 'In Review' else documents.status end
     where id = d.id returning documents.row_version into rv;
  else
    rv := d.row_version;
  end if;
  perform private.write_audit(d.org_id, 'document.version_added', 'document', d.id::text, jsonb_build_object('version', lbl, 'kind', p_kind, 'pending_upload', p_has_file));
  return query select v_id, n, lbl, path, rv;
end $$;

-- Restoring never rewinds history: it adds a new version that points at the old content.
create or replace function public.restore_document_version(p_doc uuid, p_version_no int, p_expected int)
returns table (version_no int, label text, row_version int)
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents; old public.document_versions; n int; lbl text; rv int;
begin
  d := private.load_doc_for(p_doc, 'documents.edit');
  if d.status = 'Archived' then raise exception 'an archived document cannot be revised' using errcode = '55000'; end if;
  perform private.check_lock(d);
  if d.row_version <> p_expected then raise exception 'the document was changed by someone else' using errcode = '40001'; end if;
  select * into old from public.document_versions where document_id = p_doc and document_versions.version_no = p_version_no and state = 'stored';
  if old.id is null then raise exception 'version not found' using errcode = 'P0002'; end if;
  select max(x.version_no) + 1 into n from public.document_versions x where x.document_id = p_doc;
  lbl := private.next_label(p_doc, 'working');
  insert into public.document_versions (org_id, document_id, version_no, label, kind, state, storage_path, file_name, mime, size_bytes, sha256, body_text, note, author_id, stored_at)
  values (d.org_id, d.id, n, lbl, 'working', 'stored', old.storage_path, old.file_name, old.mime, old.size_bytes, old.sha256, old.body_text,
          'Restored from ' || old.label, auth.uid(), now());
  update public.documents set current_version = n, row_version = documents.row_version + 1, updated_at = now(),
         body_text = coalesce(old.body_text, documents.body_text)
   where id = d.id returning documents.row_version into rv;
  perform private.write_audit(d.org_id, 'document.version_restored', 'document', d.id::text, jsonb_build_object('from', old.label, 'to', lbl));
  return query select n, lbl, rv;
end $$;

create or replace function public.update_document_meta(
  p_doc uuid, p_expected int, p_title text default null, p_category text default null, p_department uuid default null,
  p_security text default null, p_tags text[] default null, p_retention text default null, p_clear_department boolean default false)
returns int language plpgsql security definer set search_path = '' as $$
declare d public.documents; rv int;
begin
  d := private.load_doc_for(p_doc, 'documents.edit');
  if d.status = 'Archived' then raise exception 'an archived document cannot be changed' using errcode = '55000'; end if;
  perform private.check_lock(d);
  if d.row_version <> p_expected then raise exception 'the document was changed by someone else' using errcode = '40001'; end if;
  if p_security is not null and p_security <> d.security then
    if private.sec_rank(p_security) > private.caller_clearance(d.org_id) then raise exception 'you are not cleared for that classification' using errcode = '42501'; end if;
    if d.owner_id <> auth.uid() and not private.has_permission(d.org_id, 'documents.approve') then raise exception 'only the owner or an approver can change the classification' using errcode = '42501'; end if;
  end if;
  if p_department is not null and not exists (select 1 from public.departments x where x.id = p_department and x.org_id = d.org_id and x.active) then
    raise exception 'unknown department' using errcode = '22023'; end if;
  if p_retention is not null and p_retention <> d.retention and d.legal_hold then raise exception 'the document is under legal hold' using errcode = '55000'; end if;
  begin
    update public.documents set
      title = coalesce(nullif(btrim(p_title), ''), title), category = coalesce(p_category, category),
      department_id = case when p_clear_department then null else coalesce(p_department, department_id) end,
      security = coalesce(p_security, security), tags = coalesce(p_tags, tags), retention = coalesce(p_retention, retention),
      row_version = row_version + 1, updated_at = now()
    where id = d.id returning row_version into rv;
  exception when check_violation then raise exception 'invalid document details' using errcode = '22023'; end;
  perform private.write_audit(d.org_id, 'document.updated', 'document', d.id::text, jsonb_build_object('security', coalesce(p_security, d.security)));
  return rv;
end $$;

create or replace function public.lock_document(p_doc uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare d public.documents; exp timestamptz := now() + interval '30 minutes';
begin
  d := private.load_doc_for(p_doc, 'documents.edit');
  perform private.check_lock(d);
  update public.documents set locked_by = auth.uid(), lock_expires_at = exp where id = d.id;
  perform private.write_audit(d.org_id, 'document.locked', 'document', d.id::text, '{}'::jsonb);
  return exp;
end $$;

create or replace function public.unlock_document(p_doc uuid, p_force boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.documents;
begin
  d := private.load_doc_for(p_doc, null);
  if d.locked_by is null then return; end if;
  if d.locked_by <> auth.uid() and (not p_force or not private.has_permission(d.org_id, 'org.manage')) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.documents set locked_by = null, lock_expires_at = null where id = d.id;
  perform private.write_audit(d.org_id, case when d.locked_by <> auth.uid() then 'document.lock_broken' else 'document.unlocked' end, 'document', d.id::text, '{}'::jsonb);
end $$;

create or replace function public.share_document(p_doc uuid, p_user uuid default null, p_department uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare d public.documents; sid uuid;
begin
  d := private.load_doc_for(p_doc, 'documents.share');
  if (p_user is null) = (p_department is null) then raise exception 'share with a person or a department' using errcode = '22023'; end if;
  if p_user is not null then
    if not exists (select 1 from public.memberships m where m.org_id = d.org_id and m.user_id = p_user and m.status = 'active') then
      raise exception 'that person is not an active member of this organisation' using errcode = '22023'; end if;
    if (select r.clearance from public.memberships m join public.roles r on r.id = m.role_id where m.org_id = d.org_id and m.user_id = p_user) < private.sec_rank(d.security) then
      raise exception 'that person is not cleared for % documents', d.security using errcode = '42501'; end if;
  elsif not exists (select 1 from public.departments x where x.id = p_department and x.org_id = d.org_id and x.active) then
    raise exception 'unknown department' using errcode = '22023';
  end if;
  begin
    insert into public.document_shares (org_id, document_id, user_id, department_id, granted_by) values (d.org_id, d.id, p_user, p_department, auth.uid()) returning id into sid;
  exception when unique_violation then raise exception 'already shared' using errcode = '23505'; end;
  perform private.write_audit(d.org_id, 'document.shared', 'document', d.id::text, jsonb_build_object('user', p_user, 'department', p_department));
  return sid;
end $$;

create or replace function public.revoke_document_share(p_share uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.document_shares; d public.documents;
begin
  select * into s from public.document_shares where id = p_share and revoked_at is null;
  if s.id is null then raise exception 'share not found' using errcode = 'P0002'; end if;
  d := private.load_doc_for(s.document_id, 'documents.share');
  update public.document_shares set revoked_at = now(), revoked_by = auth.uid() where id = p_share;
  perform private.write_audit(d.org_id, 'document.share_revoked', 'document', d.id::text, jsonb_build_object('share', p_share));
end $$;

-- Digital minuting. Official minutes and instructions need documents.minute. Forwarding needs
-- documents.route. A response or return needs the officer to be the current holder (or a minuter).
create or replace function public.minute_document(
  p_doc uuid, p_kind text, p_text text, p_to_user uuid default null, p_due date default null, p_urgent boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  d public.documents; mid uuid := gen_random_uuid(); txt text := btrim(coalesce(p_text, '')); minuter boolean;
begin
  d := private.load_doc_for(p_doc, null);
  if p_kind not in ('Minute','Instruction','Response','Returned','Closed') then raise exception 'invalid minute kind' using errcode = '22023'; end if;
  if char_length(txt) not between 1 and 4000 then raise exception 'a minute must be between 1 and 4,000 characters' using errcode = '22023'; end if;
  minuter := private.has_permission(d.org_id, 'documents.minute');
  if p_kind in ('Minute','Instruction','Closed') and not minuter and not (p_kind = 'Closed' and d.owner_id = auth.uid()) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_kind in ('Response','Returned') and not (private.has_permission(d.org_id, 'documents.comment') and (d.route_to = auth.uid() or minuter)) then
    raise exception 'only the officer holding the document can respond or return it' using errcode = '42501'; end if;
  if p_to_user is not null and not (minuter or private.has_permission(d.org_id, 'documents.route')) then raise exception 'not allowed to forward' using errcode = '42501'; end if;
  if p_kind in ('Instruction','Returned') and p_to_user is null then raise exception 'choose the officer this goes to' using errcode = '22023'; end if;
  perform private.check_lock(d);
  if p_to_user is not null then
    if p_to_user = auth.uid() then raise exception 'choose a different officer' using errcode = '22023'; end if;
    if not exists (select 1 from public.memberships m join public.roles r on r.id = m.role_id
                    where m.org_id = d.org_id and m.user_id = p_to_user and m.status = 'active' and r.clearance >= private.sec_rank(d.security)
                      and exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission = 'documents.view')) then
      raise exception 'that officer is not an active member cleared for this document' using errcode = '42501'; end if;
  end if;
  insert into public.document_minutes (id, org_id, document_id, kind, author_id, to_user_id, text, due_date, urgent)
  values (mid, d.org_id, d.id, p_kind, auth.uid(), p_to_user, txt, case when p_kind = 'Instruction' then p_due end, coalesce(p_urgent, false));
  update public.documents set updated_at = now(),
         route_to = case when p_kind = 'Closed' then null when p_to_user is not null then p_to_user else route_to end,
         status = case when p_kind = 'Instruction' and status = 'Draft' then 'In Review' else status end
   where id = d.id;
  perform private.write_audit(d.org_id, 'document.minuted', 'document', d.id::text, jsonb_build_object('kind', p_kind, 'to', p_to_user, 'urgent', coalesce(p_urgent, false)));
  return mid;
end $$;

create or replace function public.comment_document(p_doc uuid, p_text text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare d public.documents; cid uuid;
begin
  d := private.load_doc_for(p_doc, 'documents.comment');
  if char_length(btrim(coalesce(p_text, ''))) not between 1 and 2000 then raise exception 'a comment must be between 1 and 2,000 characters' using errcode = '22023'; end if;
  insert into public.document_comments (org_id, document_id, author_id, text) values (d.org_id, d.id, auth.uid(), btrim(p_text)) returning id into cid;
  perform private.write_audit(d.org_id, 'document.commented', 'document', d.id::text, '{}'::jsonb);
  return cid;
end $$;

create or replace function public.archive_document(p_doc uuid, p_archive boolean default true)
returns int language plpgsql security definer set search_path = '' as $$
declare d public.documents; rv int;
begin
  d := private.load_doc_for(p_doc, 'documents.archive');
  update public.documents set status = case when p_archive then 'Archived' else 'Draft' end,
         retention = case when p_archive then 'Archived' else 'Active' end, route_to = case when p_archive then null else route_to end,
         row_version = row_version + 1, updated_at = now()
   where id = d.id returning row_version into rv;
  perform private.write_audit(d.org_id, case when p_archive then 'document.archived' else 'document.restored' end, 'document', d.id::text, '{}'::jsonb);
  return rv;
end $$;

create or replace function public.set_legal_hold(p_doc uuid, p_hold boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.documents;
begin
  d := private.load_doc_for(p_doc, 'documents.delete');
  update public.documents set legal_hold = p_hold, updated_at = now() where id = d.id;
  perform private.write_audit(d.org_id, case when p_hold then 'document.hold_placed' else 'document.hold_released' end, 'document', d.id::text, '{}'::jsonb);
end $$;

-- Removal hides the record from every list. Versions, minutes and the audit trail are kept.
create or replace function public.delete_document(p_doc uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.documents;
begin
  d := private.load_doc_for(p_doc, 'documents.delete');
  if d.legal_hold then raise exception 'the document is under legal hold' using errcode = '55000'; end if;
  update public.documents set deleted_at = now(), updated_at = now() where id = d.id;
  perform private.write_audit(d.org_id, 'document.deleted', 'document', d.id::text, jsonb_build_object('file_number', d.file_number));
end $$;

-- A download is a deliberate, audited act. The client then asks storage for a signed URL,
-- which applies the same rule again.
create or replace function public.document_download_path(p_version uuid)
returns table (storage_path text, file_name text, mime text, sha256 text)
language plpgsql security definer set search_path = '' as $$
declare v public.document_versions;
begin
  select * into v from public.document_versions where id = p_version and state = 'stored';
  if v.id is null or v.storage_path is null then raise exception 'file not found' using errcode = 'P0002'; end if;
  perform private.load_doc_for(v.document_id, 'documents.download');
  perform private.write_audit(v.org_id, 'document.download', 'document', v.document_id::text, jsonb_build_object('version', v.label));
  return query select v.storage_path, v.file_name, v.mime, v.sha256;
end $$;

-- Search runs as the caller (invoker), so row-level security decides what can be found.
create or replace function public.search_documents(p_org uuid, p_query text, p_limit int default 25, p_offset int default 0)
returns table (id uuid, file_number text, title text, category text, security text, status text, rank real, snippet text, updated_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  with q as (select websearch_to_tsquery('simple', btrim(coalesce(p_query, ''))) as tsq)
  select d.id, d.file_number, d.title, d.category, d.security, d.status, ts_rank(d.search, q.tsq),
         ts_headline('simple', left(d.body_text, 4000), q.tsq, 'MaxWords=25, MinWords=8, ShortWord=2'), d.updated_at
    from public.documents d, q
   where d.org_id = p_org and d.deleted_at is null and char_length(btrim(coalesce(p_query, ''))) >= 2 and d.search @@ q.tsq
   order by ts_rank(d.search, q.tsq) desc, d.updated_at desc
   limit least(greatest(coalesce(p_limit, 25), 1), 100) offset greatest(coalesce(p_offset, 0), 0);
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function
  public.create_document(uuid, text, text, uuid, text, text, text, bigint, boolean, text, text[]),
  public.confirm_document_version(uuid, bigint, text),
  public.add_document_version(uuid, int, text, text, text, text, bigint, boolean, text),
  public.restore_document_version(uuid, int, int),
  public.update_document_meta(uuid, int, text, text, uuid, text, text[], text, boolean),
  public.lock_document(uuid), public.unlock_document(uuid, boolean),
  public.share_document(uuid, uuid, uuid), public.revoke_document_share(uuid),
  public.minute_document(uuid, text, text, uuid, date, boolean), public.comment_document(uuid, text),
  public.archive_document(uuid, boolean), public.set_legal_hold(uuid, boolean), public.delete_document(uuid),
  public.document_download_path(uuid), public.search_documents(uuid, text, int, int)
  from public, anon;
grant execute on function
  public.create_document(uuid, text, text, uuid, text, text, text, bigint, boolean, text, text[]),
  public.confirm_document_version(uuid, bigint, text),
  public.add_document_version(uuid, int, text, text, text, text, bigint, boolean, text),
  public.restore_document_version(uuid, int, int),
  public.update_document_meta(uuid, int, text, text, uuid, text, text[], text, boolean),
  public.lock_document(uuid), public.unlock_document(uuid, boolean),
  public.share_document(uuid, uuid, uuid), public.revoke_document_share(uuid),
  public.minute_document(uuid, text, text, uuid, date, boolean), public.comment_document(uuid, text),
  public.archive_document(uuid, boolean), public.set_legal_hold(uuid, boolean), public.delete_document(uuid),
  public.document_download_path(uuid), public.search_documents(uuid, text, int, int)
  to authenticated;

revoke execute on function
  private.set_role_clearance(), private.sec_rank(text), private.caller_clearance(uuid), private.caller_department(uuid),
  private.next_ref(uuid, text, uuid), private.documents_search_update(), private.record_immutable(), private.version_guard(),
  private.can_view_doc(uuid), private.doc_mime_ok(text), private.org_storage_bytes(uuid), private.load_doc_for(uuid, text),
  private.check_lock(public.documents), private.next_label(uuid, text)
  from public, anon;
-- Used by row-level security and storage policies, which run as the caller.
grant execute on function private.can_view_doc(uuid), private.sec_rank(text), private.caller_clearance(uuid), private.caller_department(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Private storage bucket and policies (Supabase only; skipped where the storage schema is absent)
-- ---------------------------------------------------------------------------
create or replace function private.can_read_object(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.document_versions v
     where v.storage_path = p_name and v.state = 'stored'
       and private.can_view_doc(v.document_id) and private.has_permission(v.org_id, 'documents.download'));
$$;
create or replace function private.can_write_object(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.document_versions v
     where v.storage_path = p_name and v.state = 'pending' and v.author_id = auth.uid()
       and private.is_active_member(v.org_id) and private.has_permission(v.org_id, 'documents.upload'));
$$;
revoke execute on function private.can_read_object(text), private.can_write_object(text) from public, anon;
grant execute on function private.can_read_object(text), private.can_write_object(text) to authenticated;

do $$
begin
  if to_regclass('storage.objects') is not null and to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('org-documents', 'org-documents', false, 52428800)
    on conflict (id) do update set public = false, file_size_limit = 52428800;

    drop policy if exists org_documents_read on storage.objects;
    drop policy if exists org_documents_write on storage.objects;
    create policy org_documents_read on storage.objects for select to authenticated
      using (bucket_id = 'org-documents' and private.can_read_object(name));
    create policy org_documents_write on storage.objects for insert to authenticated
      with check (bucket_id = 'org-documents' and private.can_write_object(name));
    -- no update or delete policy: stored objects are immutable to clients
  end if;
end $$;
