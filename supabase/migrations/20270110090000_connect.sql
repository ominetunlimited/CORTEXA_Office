-- CORTEXA Connect, first release: collaboration between any number of organisations and individuals.
--
-- Design rules
--  * A workspace holds participants. Each participant is an ORGANISATION or an INDIVIDUAL; there is no upper limit and
--    no requirement that there be two organisations.
--  * No existing tenant table is opened to anyone outside its organisation. Everything shared is a copy placed here.
--  * The connect tables have no direct client access at all (row-level security on, no policy, grants revoked). Every
--    read and write goes through a function that checks which participant ("seat") the caller is acting as.
--  * A decision recorded here never changes any organisation's internal approval status.
--  * Submitted versions, reviews, comments and history are append-only.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.connect_counters (
  org_id uuid not null references public.organisations(id) on delete cascade,
  year   int  not null,
  last   int  not null default 0,
  primary key (org_id, year)
);

create table public.connect_workspaces (
  id           uuid primary key default gen_random_uuid(),
  owner_org_id uuid not null references public.organisations(id) on delete cascade,
  ref          text not null,
  title        text not null check (char_length(btrim(title)) between 3 and 200),
  purpose      text not null default '' check (char_length(purpose) <= 2000),
  status       text not null default 'open' check (status in ('open', 'completed', 'archived')),
  created_by   uuid not null references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (owner_org_id, ref)
);

create table public.connect_participants (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.connect_workspaces(id) on delete cascade,
  kind          text not null check (kind in ('organisation', 'individual')),
  org_id        uuid references public.organisations(id) on delete cascade,
  user_id       uuid references public.profiles(id),
  display_name  text not null check (char_length(btrim(display_name)) between 1 and 200),
  invited_email text not null default '',
  role          text not null default 'participant' check (role in ('lead', 'participant', 'observer')),
  status        text not null default 'invited' check (status in ('invited', 'active', 'declined', 'removed')),
  invited_by    uuid not null references public.profiles(id),
  invited_at    timestamptz not null default now(),
  responded_at  timestamptz,
  expires_at    timestamptz,
  removed_at    timestamptz
);
create index connect_participants_ws on public.connect_participants (workspace_id);
create index connect_participants_email on public.connect_participants (invited_email) where status = 'invited';
create unique index connect_one_org on public.connect_participants (workspace_id, org_id) where status = 'active' and kind = 'organisation';
create unique index connect_one_person on public.connect_participants (workspace_id, user_id) where status = 'active' and kind = 'individual';
create unique index connect_one_invite on public.connect_participants (workspace_id, invited_email) where status = 'invited';

-- The people who act for a participant. For an individual this is only ever that individual.
create table public.connect_representatives (
  participant_id uuid not null references public.connect_participants(id) on delete cascade,
  user_id        uuid not null references public.profiles(id),
  added_by       uuid not null references public.profiles(id),
  added_at       timestamptz not null default now(),
  removed_at     timestamptz,
  primary key (participant_id, user_id)
);
create index connect_reps_user on public.connect_representatives (user_id) where removed_at is null;

create table public.connect_items (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.connect_workspaces(id) on delete cascade,
  participant_id uuid not null references public.connect_participants(id),
  title          text not null check (char_length(btrim(title)) between 1 and 300),
  created_at     timestamptz not null default now()
);
create index connect_items_ws on public.connect_items (workspace_id);

create table public.connect_versions (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.connect_workspaces(id) on delete cascade,
  item_id        uuid not null references public.connect_items(id) on delete cascade,
  participant_id uuid not null references public.connect_participants(id),
  version_no     int,
  state          text not null default 'pending' check (state in ('pending', 'stored')),
  storage_path   text not null unique,
  file_name      text not null check (char_length(file_name) between 1 and 200),
  mime           text not null,
  size_bytes     bigint not null check (size_bytes > 0),
  sha256         text,
  note           text not null default '' check (char_length(note) <= 2000),
  billed_org     uuid not null references public.organisations(id),
  -- which internal document it was copied from. Never returned to other participants.
  source_document_id uuid references public.documents(id) on delete set null,
  author_id      uuid not null references public.profiles(id),
  created_at     timestamptz not null default now(),
  stored_at      timestamptz,
  unique (item_id, version_no)
);
create index connect_versions_item on public.connect_versions (item_id);
create index connect_versions_billed on public.connect_versions (billed_org) where state = 'stored';

create table public.connect_reviews (
  id             bigint generated always as identity primary key,
  workspace_id   uuid not null references public.connect_workspaces(id) on delete cascade,
  version_id     uuid not null references public.connect_versions(id) on delete cascade,
  participant_id uuid not null references public.connect_participants(id),
  decision       text not null check (decision in ('accepted', 'changes_requested', 'rejected')),
  reason         text not null default '' check (char_length(reason) <= 2000),
  author_id      uuid not null references public.profiles(id),
  created_at     timestamptz not null default now()
);

create table public.connect_entries (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.connect_workspaces(id) on delete cascade,
  item_id        uuid references public.connect_items(id) on delete cascade,
  version_id     uuid references public.connect_versions(id) on delete cascade,
  parent_id      uuid references public.connect_entries(id) on delete cascade,
  participant_id uuid not null references public.connect_participants(id),
  author_id      uuid not null references public.profiles(id),
  kind           text not null check (kind in ('comment', 'observation', 'minute', 'correction', 'clarification')),
  body           text not null check (char_length(btrim(body)) between 1 and 5000),
  locator        text not null default '' check (char_length(locator) <= 200),
  -- everyone: all participants.  own: only the author's side.  named: the author's side and the ones listed.
  visibility     text not null default 'everyone' check (visibility in ('everyone', 'own', 'named')),
  visible_to     uuid[] not null default '{}',
  created_at     timestamptz not null default now()
);
create index connect_entries_ws on public.connect_entries (workspace_id, created_at);

create table public.connect_actions (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.connect_workspaces(id) on delete cascade,
  item_id        uuid references public.connect_items(id) on delete set null,
  raised_by      uuid not null references public.connect_participants(id),
  responsible    uuid not null references public.connect_participants(id),
  assignee       uuid references public.profiles(id),
  description    text not null check (char_length(btrim(description)) between 3 and 2000),
  priority       text not null default 'Normal' check (priority in ('Low', 'Normal', 'High', 'Urgent')),
  due_date       date,
  status         text not null default 'open' check (status in
                   ('open', 'acknowledged', 'in_progress', 'awaiting_response', 'resolved', 'rejected', 'reopened')),
  created_by     uuid not null references public.profiles(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index connect_actions_ws on public.connect_actions (workspace_id);

create table public.connect_action_log (
  id             bigint generated always as identity primary key,
  action_id      uuid not null references public.connect_actions(id) on delete cascade,
  participant_id uuid not null references public.connect_participants(id),
  author_id      uuid not null references public.profiles(id),
  status         text not null,
  note           text not null default '' check (char_length(note) <= 2000),
  created_at     timestamptz not null default now()
);

-- The shared timeline. Only things every participant may see are ever written here.
create table public.connect_events (
  id             bigint generated always as identity primary key,
  workspace_id   uuid not null references public.connect_workspaces(id) on delete cascade,
  participant_id uuid references public.connect_participants(id),
  author_id      uuid not null references public.profiles(id),
  action         text not null,
  detail         text not null default '',
  created_at     timestamptz not null default now()
);
create index connect_events_ws on public.connect_events (workspace_id, id desc);

do $$
declare t text;
begin
  foreach t in array array['connect_counters','connect_workspaces','connect_participants','connect_representatives','connect_items',
                           'connect_versions','connect_reviews','connect_entries','connect_actions','connect_action_log','connect_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Reviews, comments and history cannot be edited. (Deletion happens only if a whole workspace is removed with its owner.)
create or replace function private.connect_immutable() returns trigger language plpgsql set search_path = '' as $$
begin raise exception '% is append-only', tg_table_name using errcode = '42501'; end $$;
create trigger connect_reviews_immutable before update on public.connect_reviews for each row execute function private.connect_immutable();
create trigger connect_entries_immutable before update on public.connect_entries for each row execute function private.connect_immutable();
create trigger connect_action_log_immutable before update on public.connect_action_log for each row execute function private.connect_immutable();
create trigger connect_events_immutable before update on public.connect_events for each row execute function private.connect_immutable();

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function private.verified_email() returns text language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null
$$;

create or replace function private.account_ok() returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.account_status <> 'active')
$$;

-- May the caller act as this participant right now? Named representatives, plus (for an organisation) its owners and
-- administrators, so that an organisation is never locked out when the person who joined moves on.
create or replace function private.holds_seat(p_seat uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.account_ok() and exists (
    select 1 from public.connect_participants p
     where p.id = p_seat and p.status = 'active' and (p.expires_at is null or p.expires_at > now())
       and (p.kind = 'individual' or private.is_active_member(p.org_id))
       and (exists (select 1 from public.connect_representatives r where r.participant_id = p.id and r.user_id = auth.uid() and r.removed_at is null)
            or (p.kind = 'organisation' and private.has_permission(p.org_id, 'org.manage'))))
$$;

-- The seat, or an error that does not reveal whether the workspace exists.
create or replace function private.seat(p_seat uuid, p_write boolean default false) returns public.connect_participants
language plpgsql security definer set search_path = '' as $$
declare p public.connect_participants;
begin
  if not private.holds_seat(p_seat) then raise exception 'workspace not found' using errcode = 'P0002'; end if;
  select * into p from public.connect_participants where id = p_seat;
  if p_write then
    if p.role = 'observer' then raise exception 'observers can read but not change anything' using errcode = '42501'; end if;
    if (select status from public.connect_workspaces where id = p.workspace_id) <> 'open' then
      raise exception 'this workspace is closed' using errcode = '22023'; end if;
  end if;
  return p;
end $$;

-- Running the workspace (inviting, removing, closing) is for the lead organisation's authorised officers.
create or replace function private.lead_seat(p_seat uuid) returns public.connect_participants
language plpgsql security definer set search_path = '' as $$
declare p public.connect_participants;
begin
  p := private.seat(p_seat);
  if p.role <> 'lead' or not private.has_permission(p.org_id, 'documents.share') then
    raise exception 'only the lead organisation''s authorised officers can do this' using errcode = '42501'; end if;
  return p;
end $$;

create or replace function private.connect_log(p_ws uuid, p_seat uuid, p_action text, p_detail text default '')
returns void language sql security definer set search_path = '' as $$
  insert into public.connect_events (workspace_id, participant_id, author_id, action, detail)
  values (p_ws, p_seat, auth.uid(), p_action, left(coalesce(p_detail, ''), 300));
  update public.connect_workspaces set updated_at = now() where id = p_ws;
$$;

create or replace function private.connect_audit(p public.connect_participants, p_action text, p_entity_id text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p.org_id is not null then
    perform private.write_audit(p.org_id, p_action, 'connect', p_entity_id,
      jsonb_build_object('ref', (select ref from public.connect_workspaces where id = p.workspace_id)));
  end if;
end $$;

-- In-app notice to the other organisations' representatives. Carries the reference only, never the content.
create or replace function private.connect_notify(p_ws uuid, p_except uuid, p_title text, p_only uuid[] default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r record; ref text;
begin
  select w.ref into ref from public.connect_workspaces w where w.id = p_ws;
  for r in
    select p.org_id, rep.user_id from public.connect_participants p
      join public.connect_representatives rep on rep.participant_id = p.id and rep.removed_at is null
     where p.workspace_id = p_ws and p.status = 'active' and p.kind = 'organisation' and p.id is distinct from p_except
       and (p_only is null or p.id = any(p_only)) and (p.expires_at is null or p.expires_at > now())
  loop
    perform private.notify(r.org_id, r.user_id, 'System', p_title, 'CORTEXA Connect ' || ref, jsonb_build_object('name', 'connect'));
  end loop;
end $$;

-- Connect files count against the storage of the organisation that submitted them (an individual's against the lead).
create or replace function private.org_storage_bytes(p_org uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select (select coalesce(sum(x.size_bytes), 0) from (
      select distinct on (v.storage_path) v.size_bytes
        from public.document_versions v where v.org_id = p_org and v.state = 'stored' and v.storage_path is not null
        order by v.storage_path, v.version_no) x)::bigint
    + (select coalesce(sum(c.size_bytes), 0) from public.connect_versions c where c.billed_org = p_org and c.state = 'stored')::bigint;
$$;

-- ---------------------------------------------------------------------------
-- Workspaces and participants
-- ---------------------------------------------------------------------------
create or replace function public.connect_create(p_org uuid, p_title text, p_purpose text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare w uuid := gen_random_uuid(); s uuid := gen_random_uuid(); n int; yr int := extract(year from now())::int; nm text; pre text; r text;
begin
  if not private.account_ok() or not private.has_permission(p_org, 'documents.share') then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.require_feature(p_org, 'collaboration.external');
  if char_length(btrim(coalesce(p_title, ''))) not between 3 and 200 then raise exception 'give the workspace a title of at least three characters' using errcode = '22023'; end if;
  insert into public.connect_counters as c (org_id, year, last) values (p_org, yr, 1)
    on conflict (org_id, year) do update set last = c.last + 1 returning c.last into n;
  select o.name, coalesce(nullif(btrim(o.ref_prefix), ''), 'ORG') into nm, pre from public.organisations o where o.id = p_org;
  r := pre || '/CXN/' || yr || '/' || lpad(n::text, 4, '0');
  insert into public.connect_workspaces (id, owner_org_id, ref, title, purpose, created_by)
  values (w, p_org, r, btrim(p_title), coalesce(btrim(p_purpose), ''), auth.uid());
  insert into public.connect_participants (id, workspace_id, kind, org_id, display_name, role, status, invited_by, responded_at)
  values (s, w, 'organisation', p_org, nm, 'lead', 'active', auth.uid(), now());
  insert into public.connect_representatives (participant_id, user_id, added_by) values (s, auth.uid(), auth.uid());
  perform private.connect_log(w, s, 'workspace.created');
  perform private.write_audit(p_org, 'connect.workspace_created', 'connect', w::text, jsonb_build_object('ref', r));
  return s;
end $$;

-- Invite any organisation (through a person there) or any individual, by email address.
create or replace function public.connect_invite(p_seat uuid, p_kind text, p_email text, p_name text, p_role text default 'participant', p_expires timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.connect_participants; em text := lower(btrim(coalesce(p_email, ''))); nm text := btrim(coalesce(p_name, '')); id_ uuid := gen_random_uuid(); r record;
begin
  p := private.lead_seat(p_seat);
  perform private.seat(p_seat, true);
  if p_kind not in ('organisation', 'individual') then raise exception 'choose an organisation or an individual' using errcode = '22023'; end if;
  if p_role not in ('participant', 'observer') then raise exception 'choose participant or observer' using errcode = '22023'; end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'enter a valid email address' using errcode = '22023'; end if;
  if nm = '' then raise exception 'enter the name of the person or organisation' using errcode = '22023'; end if;
  if p_expires is not null and p_expires <= now() then raise exception 'the end of access must be in the future' using errcode = '22023'; end if;
  if (select count(*) from public.connect_participants x where x.workspace_id = p.workspace_id and x.status in ('invited', 'active')) >= 100 then
    raise exception 'a workspace is limited to 100 participants' using errcode = '22023'; end if;
  begin
    insert into public.connect_participants (id, workspace_id, kind, display_name, invited_email, role, invited_by, expires_at)
    values (id_, p.workspace_id, p_kind, left(nm, 200), em, p_role, auth.uid(), p_expires);
  exception when unique_violation then raise exception 'that address already has an invitation waiting' using errcode = '23505'; end;
  perform private.connect_log(p.workspace_id, p.id, 'participant.invited', left(nm, 200));
  perform private.connect_audit(p, 'connect.invited', id_::text);
  for r in select m.org_id, m.user_id from public.memberships m join public.profiles pr on pr.id = m.user_id
            where lower(pr.email) = em and m.status = 'active' loop
    perform private.notify(r.org_id, r.user_id, 'System', 'You have a CORTEXA Connect invitation', 'From ' || p.display_name, jsonb_build_object('name', 'connect'));
  end loop;
  return id_;
end $$;

-- The person invited answers. For an organisation invitation they name which of their organisations is joining.
create or replace function public.connect_respond(p_participant uuid, p_accept boolean, p_org uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.connect_participants; em text := private.verified_email(); nm text;
begin
  if em is null or not private.account_ok() then raise exception 'confirm your email address first' using errcode = '42501'; end if;
  select * into p from public.connect_participants where id = p_participant for update;
  if p.id is null or p.status <> 'invited' or p.invited_email <> em then raise exception 'invitation not found' using errcode = 'P0002'; end if;
  if p.expires_at is not null and p.expires_at <= now() then raise exception 'this invitation has expired' using errcode = '22023'; end if;
  if (select status from public.connect_workspaces where id = p.workspace_id) <> 'open' then raise exception 'this workspace is closed' using errcode = '22023'; end if;
  if not p_accept then
    update public.connect_participants set status = 'declined', responded_at = now() where id = p.id;
    perform private.connect_log(p.workspace_id, p.id, 'participant.declined', p.display_name);
    return p.id;
  end if;
  begin
    if p.kind = 'organisation' then
      if p_org is null or not private.has_permission(p_org, 'documents.share') then
        raise exception 'choose an organisation in which you are authorised to collaborate externally' using errcode = '42501'; end if;
      select o.name into nm from public.organisations o where o.id = p_org;
      update public.connect_participants set status = 'active', org_id = p_org, display_name = nm, responded_at = now() where id = p.id;
    else
      select coalesce(nullif(btrim(pr.full_name), ''), p.display_name) into nm from public.profiles pr where pr.id = auth.uid();
      update public.connect_participants set status = 'active', user_id = auth.uid(), display_name = coalesce(nm, p.display_name), responded_at = now() where id = p.id;
    end if;
  exception when unique_violation then raise exception 'you have already joined this workspace that way' using errcode = '23505'; end;
  insert into public.connect_representatives (participant_id, user_id, added_by) values (p.id, auth.uid(), auth.uid());
  select * into p from public.connect_participants where id = p.id;
  perform private.connect_log(p.workspace_id, p.id, 'participant.joined', p.display_name);
  perform private.connect_audit(p, 'connect.joined', p.id::text);
  perform private.connect_notify(p.workspace_id, p.id, p.display_name || ' joined a Connect workspace');
  return p.id;
end $$;

-- The lead removes a participant or withdraws an invitation; anyone but the lead may leave.
create or replace function public.connect_remove(p_seat uuid, p_participant uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare me public.connect_participants; t public.connect_participants;
begin
  me := private.seat(p_seat);
  select * into t from public.connect_participants where id = p_participant and workspace_id = me.workspace_id and status in ('invited', 'active');
  if t.id is null then raise exception 'participant not found' using errcode = 'P0002'; end if;
  if t.role = 'lead' then raise exception 'the lead organisation cannot be removed' using errcode = '22023'; end if;
  if t.id = me.id then
    if me.kind = 'organisation' and not private.has_permission(me.org_id, 'documents.share') then raise exception 'not allowed' using errcode = '42501'; end if;
  else
    perform private.lead_seat(p_seat);
  end if;
  update public.connect_participants set status = 'removed', removed_at = now() where id = t.id;
  perform private.connect_log(me.workspace_id, me.id, case when t.id = me.id then 'participant.left' else 'participant.removed' end, t.display_name);
  perform private.connect_audit(me, 'connect.access_removed', t.id::text);
end $$;

create or replace function public.connect_set_representative(p_seat uuid, p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare me public.connect_participants; nm text;
begin
  me := private.seat(p_seat);
  if me.kind <> 'organisation' or not private.has_permission(me.org_id, 'documents.share') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_on then
    if not exists (select 1 from public.memberships m where m.org_id = me.org_id and m.user_id = p_user and m.status = 'active') then
      raise exception 'choose an active member of your organisation' using errcode = '22023'; end if;
    insert into public.connect_representatives (participant_id, user_id, added_by) values (me.id, p_user, auth.uid())
      on conflict (participant_id, user_id) do update set removed_at = null, added_by = auth.uid(), added_at = now();
  else
    if (select count(*) from public.connect_representatives r where r.participant_id = me.id and r.removed_at is null and r.user_id <> p_user) = 0 then
      raise exception 'at least one representative must remain' using errcode = '22023'; end if;
    update public.connect_representatives set removed_at = now() where participant_id = me.id and user_id = p_user and removed_at is null;
    if not found then raise exception 'not a representative' using errcode = 'P0002'; end if;
  end if;
  select full_name into nm from public.profiles where id = p_user;
  perform private.write_audit(me.org_id, case when p_on then 'connect.representative_added' else 'connect.representative_removed' end,
    'connect', me.workspace_id::text, jsonb_build_object('user', p_user, 'name', nm));
end $$;

create or replace function public.connect_set_status(p_seat uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare me public.connect_participants;
begin
  me := private.lead_seat(p_seat);
  if p_status not in ('open', 'completed', 'archived') then raise exception 'unknown status' using errcode = '22023'; end if;
  update public.connect_workspaces set status = p_status where id = me.workspace_id;
  perform private.connect_log(me.workspace_id, me.id, 'workspace.' || p_status);
  perform private.connect_audit(me, 'connect.workspace_' || p_status, me.workspace_id::text);
  perform private.connect_notify(me.workspace_id, me.id, 'A Connect workspace was marked ' || p_status);
end $$;

-- ---------------------------------------------------------------------------
-- Documents, versions and reviews
-- ---------------------------------------------------------------------------
create or replace function public.connect_new_version(
  p_seat uuid, p_item uuid, p_title text, p_file_name text, p_mime text, p_size bigint, p_note text default '', p_source_document uuid default null)
returns table (item_id uuid, version_id uuid, storage_path text)
language plpgsql security definer set search_path = '' as $$
declare me public.connect_participants; it uuid := p_item; v uuid := gen_random_uuid(); path text; billed uuid; d public.documents;
  fname text := btrim(coalesce(p_file_name, ''));
begin
  me := private.seat(p_seat, true);
  if me.kind = 'organisation' and not private.has_permission(me.org_id, 'documents.share') then
    raise exception 'only officers authorised to share documents externally can submit for your organisation' using errcode = '42501'; end if;
  if fname = '' or fname ~ '[/\\]' or char_length(fname) > 200 then raise exception 'invalid file name' using errcode = '22023'; end if;
  -- editor working files cannot be opened by the people receiving them
  if not private.doc_mime_ok(p_mime) or p_mime like 'application/vnd.cortexa.%' then raise exception 'this file type is not accepted' using errcode = '22023'; end if;
  if coalesce(p_size, 0) <= 0 or p_size > 52428800 then raise exception 'files are limited to 50 MB' using errcode = '22023'; end if;
  if p_source_document is not null then
    select * into d from public.documents where id = p_source_document and deleted_at is null;
    if d.id is null or me.org_id is distinct from d.org_id or not private.can_view_doc(d.id) or not private.has_permission(d.org_id, 'documents.download') then
      raise exception 'that document is not available to you' using errcode = '42501'; end if;
    if d.security = 'Highly Confidential' then raise exception 'highly confidential documents cannot be shared outside the organisation' using errcode = '42501'; end if;
  end if;
  if it is null then
    if char_length(btrim(coalesce(p_title, ''))) not between 1 and 300 then raise exception 'give the document a title' using errcode = '22023'; end if;
    it := gen_random_uuid();
    insert into public.connect_items (id, workspace_id, participant_id, title) values (it, me.workspace_id, me.id, btrim(p_title));
  elsif not exists (select 1 from public.connect_items i where i.id = it and i.workspace_id = me.workspace_id and i.participant_id = me.id) then
    raise exception 'only the participant who submitted a document can revise it' using errcode = '42501';
  end if;
  billed := coalesce(me.org_id, (select owner_org_id from public.connect_workspaces where id = me.workspace_id));
  path := 'connect/' || me.workspace_id || '/' || v;
  insert into public.connect_versions (id, workspace_id, item_id, participant_id, storage_path, file_name, mime, size_bytes, note, billed_org, source_document_id, author_id)
  values (v, me.workspace_id, it, me.id, path, fname, p_mime, p_size, left(coalesce(p_note, ''), 2000), billed, d.id, auth.uid());
  return query select it, v, path;
end $$;

create or replace function public.connect_confirm_version(p_version uuid, p_size bigint, p_sha256 text)
returns int language plpgsql security definer set search_path = '' as $$
declare v public.connect_versions; me public.connect_participants; found_size bigint; lim bigint; n int; t text;
begin
  select * into v from public.connect_versions where id = p_version and author_id = auth.uid() and state = 'pending';
  if v.id is null then raise exception 'version not found' using errcode = 'P0002'; end if;
  me := private.seat(v.participant_id, true);
  if p_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'invalid checksum' using errcode = '22023'; end if;
  if to_regclass('storage.objects') is not null then
    execute 'select coalesce((metadata->>''size'')::bigint, -1) from storage.objects where bucket_id = ''connect-files'' and name = $1' into found_size using v.storage_path;
    if found_size is null then raise exception 'the file has not been uploaded' using errcode = '22023'; end if;
    if found_size <> p_size or v.size_bytes <> p_size then raise exception 'the uploaded file does not match' using errcode = '22023'; end if;
  end if;
  select e.limit_value into lim from private.entitlement(v.billed_org, 'storage.gb') e where e.enabled;
  if lim is not null and private.org_storage_bytes(v.billed_org) + p_size > lim * 1073741824 then raise exception 'storage limit reached' using errcode = '53400'; end if;
  select i.title into t from public.connect_items i where i.id = v.item_id for update;
  select coalesce(max(x.version_no), 0) + 1 into n from public.connect_versions x where x.item_id = v.item_id;
  update public.connect_versions set state = 'stored', version_no = n, sha256 = p_sha256, stored_at = now() where id = v.id;
  perform private.connect_log(v.workspace_id, me.id, case when n = 1 then 'document.submitted' else 'document.revised' end, t || ' (version ' || n || ')');
  perform private.connect_audit(me, 'connect.version_submitted', v.id::text);
  perform private.connect_notify(v.workspace_id, me.id, case when n = 1 then 'A document was submitted in Connect' else 'A revised document was submitted in Connect' end);
  return n;
end $$;

-- A participant's decision on somebody else's version. It changes nothing inside anyone's own organisation.
create or replace function public.connect_review(p_seat uuid, p_version uuid, p_decision text, p_reason text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare me public.connect_participants; v public.connect_versions; why text := btrim(coalesce(p_reason, '')); t text;
begin
  me := private.seat(p_seat, true);
  if me.kind = 'organisation' and not private.has_permission(me.org_id, 'documents.approve') then
    raise exception 'only an approving officer can decide for your organisation' using errcode = '42501'; end if;
  select * into v from public.connect_versions where id = p_version and workspace_id = me.workspace_id and state = 'stored';
  if v.id is null then raise exception 'version not found' using errcode = 'P0002'; end if;
  if v.participant_id = me.id then raise exception 'you cannot review your own submission' using errcode = '42501'; end if;
  if p_decision not in ('accepted', 'changes_requested', 'rejected') then raise exception 'unknown decision' using errcode = '22023'; end if;
  if p_decision <> 'accepted' and why = '' then raise exception 'give a reason' using errcode = '22023'; end if;
  insert into public.connect_reviews (workspace_id, version_id, participant_id, decision, reason, author_id)
  values (me.workspace_id, v.id, me.id, p_decision, left(why, 2000), auth.uid());
  select title into t from public.connect_items where id = v.item_id;
  perform private.connect_log(me.workspace_id, me.id, 'review.' || p_decision, t || ' (version ' || v.version_no || ')');
  perform private.connect_audit(me, 'connect.review_' || p_decision, v.id::text);
  perform private.connect_notify(me.workspace_id, me.id, 'A review was recorded in Connect', array[v.participant_id]);
end $$;

-- ---------------------------------------------------------------------------
-- Comments, observations and minutes
-- ---------------------------------------------------------------------------
create or replace function private.connect_entry_visible(e public.connect_entries, p_seat uuid)
returns boolean language sql immutable set search_path = '' as $$
  select e.visibility = 'everyone' or e.participant_id = p_seat or (e.visibility = 'named' and p_seat = any(e.visible_to))
$$;

create or replace function public.connect_post(
  p_seat uuid, p_kind text, p_body text, p_item uuid default null, p_version uuid default null, p_locator text default '',
  p_parent uuid default null, p_visibility text default 'everyone', p_visible_to uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare me public.connect_participants; parent public.connect_entries; id_ uuid := gen_random_uuid(); vis text := coalesce(p_visibility, 'everyone');
  named uuid[] := coalesce(p_visible_to, '{}'); it uuid := p_item; ver uuid := p_version; par uuid := null;
begin
  me := private.seat(p_seat, true);
  if p_kind not in ('comment', 'observation', 'minute', 'correction', 'clarification') then raise exception 'unknown kind' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 5000 then raise exception 'write something, up to 5,000 characters' using errcode = '22023'; end if;
  if p_parent is not null then
    select * into parent from public.connect_entries e where e.id = p_parent and e.workspace_id = me.workspace_id;
    if parent.id is null or not private.connect_entry_visible(parent, me.id) then raise exception 'that comment is not available' using errcode = 'P0002'; end if;
    -- a reply is seen by exactly who saw the comment it answers, and hangs from the first comment of the thread
    par := coalesce(parent.parent_id, parent.id); vis := parent.visibility; it := parent.item_id; ver := parent.version_id;
    named := case when vis = 'named' then (select array_agg(distinct x) from unnest(parent.visible_to || parent.participant_id) x where x <> me.id) else '{}' end;
  else
    if ver is not null then
      select v.item_id into it from public.connect_versions v where v.id = ver and v.workspace_id = me.workspace_id and v.state = 'stored';
      if it is null then raise exception 'version not found' using errcode = 'P0002'; end if;
    elsif it is not null and not exists (select 1 from public.connect_items i where i.id = it and i.workspace_id = me.workspace_id) then
      raise exception 'document not found' using errcode = 'P0002';
    end if;
  end if;
  if vis not in ('everyone', 'own', 'named') then raise exception 'unknown visibility' using errcode = '22023'; end if;
  if vis <> 'named' then named := '{}';
  else
    select coalesce(array_agg(distinct x), '{}') into named from unnest(named) x where x <> me.id;
    if cardinality(named) = 0 or exists (select 1 from unnest(named) x where not exists (
         select 1 from public.connect_participants p where p.id = x and p.workspace_id = me.workspace_id and p.status = 'active')) then
      raise exception 'choose who can see this' using errcode = '22023'; end if;
  end if;
  insert into public.connect_entries (id, workspace_id, item_id, version_id, parent_id, participant_id, author_id, kind, body, locator, visibility, visible_to)
  values (id_, me.workspace_id, it, ver, par, me.id, auth.uid(), p_kind, btrim(p_body), left(coalesce(btrim(p_locator), ''), 200), vis, named);
  if vis = 'everyone' then
    perform private.connect_log(me.workspace_id, me.id, 'entry.' || p_kind);
    perform private.connect_notify(me.workspace_id, me.id, 'A new ' || p_kind || ' in Connect');
  elsif vis = 'named' then
    perform private.connect_notify(me.workspace_id, me.id, 'A new ' || p_kind || ' in Connect', named);
  end if;
  return id_;
end $$;

-- ---------------------------------------------------------------------------
-- Shared action tracker
-- ---------------------------------------------------------------------------
create or replace function public.connect_add_action(
  p_seat uuid, p_description text, p_responsible uuid, p_due date default null, p_priority text default 'Normal', p_item uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me public.connect_participants; id_ uuid := gen_random_uuid();
begin
  me := private.seat(p_seat, true);
  if char_length(btrim(coalesce(p_description, ''))) not between 3 and 2000 then raise exception 'describe the action' using errcode = '22023'; end if;
  if coalesce(p_priority, 'Normal') not in ('Low', 'Normal', 'High', 'Urgent') then raise exception 'unknown priority' using errcode = '22023'; end if;
  if not exists (select 1 from public.connect_participants p where p.id = p_responsible and p.workspace_id = me.workspace_id and p.status = 'active' and p.role <> 'observer') then
    raise exception 'choose a participant to be responsible' using errcode = '22023'; end if;
  if p_item is not null and not exists (select 1 from public.connect_items i where i.id = p_item and i.workspace_id = me.workspace_id) then
    raise exception 'document not found' using errcode = 'P0002'; end if;
  insert into public.connect_actions (id, workspace_id, item_id, raised_by, responsible, description, priority, due_date, created_by)
  values (id_, me.workspace_id, p_item, me.id, p_responsible, btrim(p_description), coalesce(p_priority, 'Normal'), p_due, auth.uid());
  insert into public.connect_action_log (action_id, participant_id, author_id, status) values (id_, me.id, auth.uid(), 'open');
  perform private.connect_log(me.workspace_id, me.id, 'action.raised', left(btrim(p_description), 200));
  perform private.connect_notify(me.workspace_id, me.id, 'An action was raised for your organisation in Connect', array[p_responsible]);
  return id_;
end $$;

-- The responsible side reports progress; only the side that raised the action can close, reject or reopen it.
create or replace function public.connect_update_action(p_seat uuid, p_action uuid, p_status text, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare me public.connect_participants; a public.connect_actions; why text := btrim(coalesce(p_note, '')); ok boolean := false;
begin
  me := private.seat(p_seat, true);
  select * into a from public.connect_actions where id = p_action and workspace_id = me.workspace_id for update;
  if a.id is null then raise exception 'action not found' using errcode = 'P0002'; end if;
  if me.id = a.responsible then
    ok := (p_status = 'acknowledged' and a.status in ('open', 'reopened'))
       or (p_status = 'in_progress' and a.status in ('open', 'reopened', 'acknowledged', 'rejected'))
       or (p_status = 'awaiting_response' and a.status in ('open', 'reopened', 'acknowledged', 'in_progress', 'rejected'));
  end if;
  if not ok and me.id = a.raised_by then
    ok := (p_status = 'resolved' and a.status <> 'resolved')
       or (p_status = 'rejected' and a.status = 'awaiting_response')
       or (p_status = 'reopened' and a.status = 'resolved');
  end if;
  if not ok then raise exception 'that change is not open to you' using errcode = '42501'; end if;
  if p_status in ('rejected', 'reopened') and why = '' then raise exception 'give a reason' using errcode = '22023'; end if;
  update public.connect_actions set status = p_status, updated_at = now() where id = a.id;
  insert into public.connect_action_log (action_id, participant_id, author_id, status, note) values (a.id, me.id, auth.uid(), p_status, left(why, 2000));
  perform private.connect_log(me.workspace_id, me.id, 'action.' || p_status, left(a.description, 200));
  perform private.connect_notify(me.workspace_id, me.id, 'A shared action was updated in Connect', array[a.raised_by, a.responsible]);
end $$;

create or replace function public.connect_assign_action(p_seat uuid, p_action uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare me public.connect_participants;
begin
  me := private.seat(p_seat, true);
  if p_user is not null and not exists (select 1 from public.connect_representatives r where r.participant_id = me.id and r.user_id = p_user and r.removed_at is null) then
    raise exception 'assign one of your representatives' using errcode = '22023'; end if;
  update public.connect_actions set assignee = p_user, updated_at = now() where id = p_action and workspace_id = me.workspace_id and responsible = me.id;
  if not found then raise exception 'only the responsible participant can assign this' using errcode = '42501'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- Reading
-- ---------------------------------------------------------------------------
-- The caller's workspaces and invitations, for one organisation (plus anything they joined as an individual).
create or replace function public.connect_home(p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare em text := private.verified_email(); can boolean := false; locked boolean := false;
begin
  if not private.account_ok() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_org is not null and private.has_permission(p_org, 'documents.share') then
    locked := not coalesce((select e.enabled from private.entitlement(p_org, 'collaboration.external') e), false);
    can := not locked;
  end if;
  return jsonb_build_object(
    'can_create', can,
    'needs_plan', locked,
    'can_accept_for_org', p_org is not null and private.has_permission(p_org, 'documents.share'),
    'workspaces', coalesce((
      select jsonb_agg(jsonb_build_object('seat', p.id, 'ref', w.ref, 'title', w.title, 'status', w.status, 'role', p.role,
          'as', p.display_name, 'kind', p.kind, 'updated_at', w.updated_at,
          'participants', (select count(*) from public.connect_participants x where x.workspace_id = w.id and x.status = 'active'))
        order by w.updated_at desc)
        from public.connect_participants p join public.connect_workspaces w on w.id = p.workspace_id
       where p.status = 'active' and ((p.kind = 'organisation' and p.org_id = p_org) or (p.kind = 'individual' and p.user_id = auth.uid()))
         and private.holds_seat(p.id)), '[]'::jsonb),
    'invitations', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'role', p.role, 'title', w.title, 'ref', w.ref, 'purpose', w.purpose,
          'from', (select l.display_name from public.connect_participants l where l.workspace_id = w.id and l.role = 'lead'),
          'expires_at', p.expires_at) order by p.invited_at desc)
        from public.connect_participants p join public.connect_workspaces w on w.id = p.workspace_id
       where p.status = 'invited' and p.invited_email = em and w.status = 'open' and (p.expires_at is null or p.expires_at > now())), '[]'::jsonb));
end $$;

-- One workspace, as seen from one seat. Everything another side kept to itself is left out here, on the server.
create or replace function public.connect_workspace(p_seat uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me public.connect_participants; w public.connect_workspaces; runs boolean; org_officer boolean; approver boolean;
begin
  me := private.seat(p_seat);
  select * into w from public.connect_workspaces where id = me.workspace_id;
  org_officer := me.kind = 'individual' or private.has_permission(me.org_id, 'documents.share');
  approver := me.kind = 'individual' or private.has_permission(me.org_id, 'documents.approve');
  runs := me.role = 'lead' and org_officer;
  return jsonb_build_object(
    'workspace', jsonb_build_object('id', w.id, 'ref', w.ref, 'title', w.title, 'purpose', w.purpose, 'status', w.status, 'created_at', w.created_at),
    'me', jsonb_build_object('seat', me.id, 'name', me.display_name, 'role', me.role, 'kind', me.kind, 'user', auth.uid(),
      'can_manage', runs,
      'can_write', me.role <> 'observer' and w.status = 'open',
      'can_submit', me.role <> 'observer' and w.status = 'open' and org_officer,
      'can_review', me.role <> 'observer' and w.status = 'open' and approver,
      'can_represent', me.kind = 'organisation' and org_officer),
    'participants', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'kind', p.kind, 'role', p.role, 'status', p.status,
        'email', case when runs then p.invited_email end, 'expires_at', p.expires_at,
        'expired', p.expires_at is not null and p.expires_at <= now()) order by p.invited_at)
      from public.connect_participants p where p.workspace_id = w.id and (p.status in ('active', 'removed') or runs)), '[]'::jsonb),
    'representatives', coalesce((select jsonb_agg(jsonb_build_object('user', r.user_id, 'name', coalesce(pr.full_name, pr.email)) order by r.added_at)
      from public.connect_representatives r join public.profiles pr on pr.id = r.user_id where r.participant_id = me.id and r.removed_at is null), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'participant', i.participant_id,
        'versions', (select jsonb_agg(jsonb_build_object('id', v.id, 'no', v.version_no, 'file_name', v.file_name, 'mime', v.mime, 'size', v.size_bytes,
              'path', v.storage_path, 'sha256', v.sha256, 'note', v.note, 'at', v.stored_at, 'by', coalesce(pr.full_name, 'Former officer'),
              'reviews', coalesce((select jsonb_agg(jsonb_build_object('participant', rv.participant_id, 'decision', rv.decision, 'reason', rv.reason,
                    'at', rv.created_at, 'by', coalesce(rp.full_name, 'Former officer')) order by rv.id)
                from public.connect_reviews rv left join public.profiles rp on rp.id = rv.author_id where rv.version_id = v.id), '[]'::jsonb))
              order by v.version_no desc)
            from public.connect_versions v left join public.profiles pr on pr.id = v.author_id where v.item_id = i.id and v.state = 'stored')) order by i.created_at)
      from public.connect_items i where i.workspace_id = w.id
        and exists (select 1 from public.connect_versions v where v.item_id = i.id and v.state = 'stored')), '[]'::jsonb),
    'entries', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'item', e.item_id, 'version_no', v.version_no, 'parent', e.parent_id,
        'participant', e.participant_id, 'by', coalesce(pr.full_name, 'Former officer'), 'kind', e.kind, 'body', e.body, 'locator', e.locator,
        'visibility', e.visibility, 'visible_to', case when e.participant_id = me.id then to_jsonb(e.visible_to) else '[]'::jsonb end, 'at', e.created_at) order by e.created_at, e.id)
      from public.connect_entries e left join public.profiles pr on pr.id = e.author_id left join public.connect_versions v on v.id = e.version_id
     where e.workspace_id = w.id and private.connect_entry_visible(e, me.id)), '[]'::jsonb),
    'actions', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'item', a.item_id, 'raised_by', a.raised_by, 'responsible', a.responsible,
        'description', a.description, 'priority', a.priority, 'due_date', a.due_date, 'status', a.status,
        'overdue', a.due_date is not null and a.due_date < current_date and a.status <> 'resolved',
        'assignee', case when a.responsible = me.id then a.assignee end,
        'log', (select jsonb_agg(jsonb_build_object('participant', l.participant_id, 'status', l.status, 'note', l.note, 'at', l.created_at,
              'by', coalesce(pr.full_name, 'Former officer')) order by l.id)
            from public.connect_action_log l left join public.profiles pr on pr.id = l.author_id where l.action_id = a.id)) order by a.created_at)
      from public.connect_actions a where a.workspace_id = w.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(x.j order by x.id desc) from (
        select ev.id, jsonb_build_object('participant', ev.participant_id, 'action', ev.action, 'detail', ev.detail, 'at', ev.created_at,
          'by', coalesce(pr.full_name, 'Former officer')) as j
          from public.connect_events ev left join public.profiles pr on pr.id = ev.author_id
         where ev.workspace_id = w.id order by ev.id desc limit 100) x), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------
-- Function access
-- ---------------------------------------------------------------------------
revoke execute on function private.connect_immutable(), private.verified_email(), private.account_ok(), private.holds_seat(uuid),
  private.seat(uuid, boolean), private.lead_seat(uuid), private.connect_log(uuid, uuid, text, text),
  private.connect_audit(public.connect_participants, text, text), private.connect_notify(uuid, uuid, text, uuid[]),
  private.org_storage_bytes(uuid), private.connect_entry_visible(public.connect_entries, uuid) from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'connect_create(uuid,text,text)', 'connect_invite(uuid,text,text,text,text,timestamptz)', 'connect_respond(uuid,boolean,uuid)',
    'connect_remove(uuid,uuid)', 'connect_set_representative(uuid,uuid,boolean)', 'connect_set_status(uuid,text)',
    'connect_new_version(uuid,uuid,text,text,text,bigint,text,uuid)', 'connect_confirm_version(uuid,bigint,text)',
    'connect_review(uuid,uuid,text,text)', 'connect_post(uuid,text,text,uuid,uuid,text,uuid,text,uuid[])',
    'connect_add_action(uuid,text,uuid,date,text,uuid)', 'connect_update_action(uuid,uuid,text,text)',
    'connect_assign_action(uuid,uuid,uuid)', 'connect_home(uuid)', 'connect_workspace(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Private file storage for Connect (Supabase only; skipped where the storage schema is absent)
-- ---------------------------------------------------------------------------
create or replace function private.connect_can_read(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.connect_versions v
      join public.connect_participants p on p.workspace_id = v.workspace_id
     where v.storage_path = p_name and v.state = 'stored' and private.holds_seat(p.id))
$$;
create or replace function private.connect_can_write(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.connect_versions v
     where v.storage_path = p_name and v.state = 'pending' and v.author_id = auth.uid() and private.holds_seat(v.participant_id))
$$;
revoke execute on function private.connect_can_read(text), private.connect_can_write(text) from public, anon;
grant execute on function private.connect_can_read(text), private.connect_can_write(text) to authenticated;

do $$
begin
  if to_regclass('storage.objects') is not null and to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('connect-files', 'connect-files', false, 52428800)
    on conflict (id) do update set public = false, file_size_limit = 52428800;
    drop policy if exists connect_files_read on storage.objects;
    drop policy if exists connect_files_write on storage.objects;
    create policy connect_files_read on storage.objects for select to authenticated
      using (bucket_id = 'connect-files' and private.connect_can_read(name));
    create policy connect_files_write on storage.objects for insert to authenticated
      with check (bucket_id = 'connect-files' and private.connect_can_write(name));
    -- no update or delete policy: submitted files cannot be changed by anyone
  end if;
end $$;
