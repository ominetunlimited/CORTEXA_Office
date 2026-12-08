-- Stage 5B: matters (case files that gather related records) and meetings, on the server.
-- Additive. Same pattern as every earlier stage: clients never write these tables, each change is a
-- permission-checked RPC that writes an audit row, and row-level security decides what can be read.
--
-- Matters: a matter is a file that ties together correspondence, documents, meetings and tasks about one subject.
--   Readable by its owner; otherwise by members with documents.view whose clearance covers its security level and who
--   hold the registry, the executive desk or audit view, belong to its department, or when it is Public or Internal.
--   Its history (matter_events) is append-only.
-- Meetings: readable by the organiser, the participants, and holders of audit.view. Participants are people in the
--   organisation. Meeting times are kept as the wall-clock date and times the organiser entered (in the organisation's
--   own timezone), exactly as the interface shows them.
-- Not here yet: individual RSVPs per participant (the response recorded is the office's response to an invitation),
--   recurring meetings, room booking, and meeting reminders by email or push (Stage 8).

create table public.matters (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organisations(id) on delete cascade,
  file_number  text not null,
  title        text not null check (char_length(btrim(title)) between 1 and 300),
  description  text not null default '' check (char_length(description) <= 4000),
  category     text not null default 'General' check (char_length(category) between 1 and 80),
  department_id uuid references public.departments(id) on delete set null,
  owner_id     uuid not null references public.profiles(id),
  status       text not null default 'Active' check (status in ('Active','Closed','Archived')),
  security     text not null default 'Internal' check (security in ('Public','Internal','Confidential','Highly Confidential')),
  retention    text not null default 'Active' check (retention in ('Active','Closed','Archived','Scheduled for Destruction')),
  archived     boolean not null default false,
  row_version  int not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (org_id, file_number)
);
create index matters_org on public.matters (org_id, updated_at desc);

create table public.matter_events (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organisations(id) on delete cascade,
  matter_id  uuid not null references public.matters(id) on delete cascade,
  kind       text not null default 'note' check (kind in ('correspondence','document','meeting','task','approval','note')),
  text       text not null check (char_length(text) between 1 and 500),
  actor_id   uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index matter_events_matter on public.matter_events (matter_id, created_at);
create trigger matter_events_immutable before update or delete on public.matter_events
  for each row execute function private.record_immutable();

create table public.meetings (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organisations(id) on delete cascade,
  ref             text not null,
  title           text not null check (char_length(btrim(title)) between 1 and 300),
  meeting_date    date not null,
  start_time      time not null,
  end_time        time not null,
  venue           text not null default '' check (char_length(venue) <= 300),
  virtual_link    text check (char_length(virtual_link) <= 500),
  organiser_id    uuid not null references public.profiles(id),
  description     text not null default '' check (char_length(description) <= 4000),
  agenda          jsonb not null default '[]'::jsonb check (jsonb_typeof(agenda) = 'array' and jsonb_array_length(agenda) <= 50),
  external_orgs   text[] not null default '{}' check (cardinality(external_orgs) <= 30),
  status          text not null default 'Scheduled' check (status in ('Scheduled','Confirmed','Rescheduled','Cancelled','Completed')),
  is_invitation   boolean not null default false,
  response        text not null default 'Accepted' check (response in ('Accepted','Declined','Delegated','Pending','Rescheduled')),
  related_corr_id uuid references public.correspondence(id) on delete set null,
  matter_id       uuid references public.matters(id) on delete set null,
  minutes_doc_id  uuid references public.documents(id) on delete set null,
  archived        boolean not null default false,
  row_version     int not null default 1,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (org_id, ref),
  check (end_time >= start_time)
);
create index meetings_org on public.meetings (org_id, meeting_date);

create table public.meeting_participants (
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  org_id     uuid not null references public.organisations(id) on delete cascade,
  user_id    uuid not null references public.profiles(id),
  primary key (meeting_id, user_id)
);
create index meeting_participants_user on public.meeting_participants (user_id);

-- documents can belong to a matter
alter table public.documents add column matter_id uuid references public.matters(id) on delete set null;

-- ---------------------------------------------------------------------------
-- Who can read what
-- ---------------------------------------------------------------------------
create or replace function private.can_view_matter(p_matter uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.matters m
     where m.id = p_matter and private.is_active_member(m.org_id)
       and (
         m.owner_id = auth.uid()
         or (
           private.has_permission(m.org_id, 'documents.view')
           and private.caller_clearance(m.org_id) >= private.sec_rank(m.security)
           and (
             private.sec_rank(m.security) <= 1
             or private.has_permission(m.org_id, 'registry.manage')
             or private.role_has_permission(m.org_id, 'executive.desk')
             or private.role_has_permission(m.org_id, 'audit.view')
             or (m.department_id is not null and m.department_id = private.caller_department(m.org_id))
           )
         )
       ));
$$;

create or replace function private.can_view_meeting(p_meeting uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.meetings g
     where g.id = p_meeting and private.is_active_member(g.org_id)
       and (g.organiser_id = auth.uid()
            or exists (select 1 from public.meeting_participants p where p.meeting_id = g.id and p.user_id = auth.uid())
            or private.role_has_permission(g.org_id, 'audit.view')));
$$;

alter table public.matters enable row level security;
alter table public.matter_events enable row level security;
alter table public.meetings enable row level security;
alter table public.meeting_participants enable row level security;
revoke all on public.matters, public.matter_events, public.meetings, public.meeting_participants from anon, authenticated;
grant select on public.matters, public.matter_events, public.meetings, public.meeting_participants to authenticated;
create policy matters_read on public.matters for select to authenticated using (private.can_view_matter(id));
create policy matter_events_read on public.matter_events for select to authenticated using (private.can_view_matter(matter_id));
create policy meetings_read on public.meetings for select to authenticated using (private.can_view_meeting(id));
create policy meeting_participants_read on public.meeting_participants for select to authenticated using (private.can_view_meeting(meeting_id));

create or replace function private.matter_event(p_org uuid, p_matter uuid, p_kind text, p_text text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_matter is null then return; end if;
  insert into public.matter_events (org_id, matter_id, kind, text, actor_id) values (p_org, p_matter, p_kind, left(p_text, 500), auth.uid());
  update public.matters set updated_at = now() where id = p_matter;
end $$;

-- ---------------------------------------------------------------------------
-- Matters
-- ---------------------------------------------------------------------------
create or replace function public.create_matter(p_org uuid, p_title text, p_description text default '', p_category text default 'General',
                                                p_department uuid default null, p_security text default 'Internal')
returns table (matter_id uuid, file_number text)
language plpgsql security definer set search_path = '' as $$
declare mid uuid := gen_random_uuid(); fn text;
begin
  if not private.has_permission(p_org, 'documents.create') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_title is null or char_length(btrim(p_title)) = 0 then raise exception 'invalid matter' using errcode = '22023'; end if;
  if p_security not in ('Public','Internal','Confidential','Highly Confidential') then raise exception 'invalid matter' using errcode = '22023'; end if;
  if private.sec_rank(p_security) > private.caller_clearance(p_org) then raise exception 'you are not cleared for that security level' using errcode = '42501'; end if;
  if p_department is not null and not exists (select 1 from public.departments d where d.id = p_department and d.org_id = p_org) then
    raise exception 'unknown department' using errcode = '22023'; end if;
  fn := private.next_ref(p_org, 'matter', p_department);
  insert into public.matters (id, org_id, file_number, title, description, category, department_id, owner_id, security)
  values (mid, p_org, fn, btrim(p_title), coalesce(left(p_description, 4000), ''), coalesce(nullif(btrim(p_category), ''), 'General'), p_department, auth.uid(), p_security);
  perform private.matter_event(p_org, mid, 'note', 'Matter opened');
  perform private.write_audit(p_org, 'matter.created', 'matter', mid::text, jsonb_build_object('file_number', fn));
  return query select mid, fn;
end $$;

create or replace function public.update_matter(p_id uuid, p_expected int, p_status text default null, p_title text default null,
                                                p_description text default null, p_category text default null, p_security text default null,
                                                p_owner uuid default null)
returns int language plpgsql security definer set search_path = '' as $$
declare m public.matters; rv int;
begin
  select * into m from public.matters where id = p_id;
  if m.id is null or not private.can_view_matter(p_id) then raise exception 'matter not found' using errcode = 'P0002'; end if;
  if not (m.owner_id = auth.uid() or private.has_permission(m.org_id, 'registry.manage') or private.has_permission(m.org_id, 'org.manage')) then
    raise exception 'not allowed' using errcode = '42501'; end if;
  if m.row_version <> p_expected then raise exception 'the matter was changed by someone else' using errcode = '40001'; end if;
  if p_status is not null and p_status not in ('Active','Closed','Archived') then raise exception 'invalid matter' using errcode = '22023'; end if;
  if p_security is not null then
    if p_security not in ('Public','Internal','Confidential','Highly Confidential') then raise exception 'invalid matter' using errcode = '22023'; end if;
    if private.sec_rank(p_security) > private.caller_clearance(m.org_id) then raise exception 'you are not cleared for that security level' using errcode = '42501'; end if;
  end if;
  if p_owner is not null and not exists (select 1 from public.memberships x where x.org_id = m.org_id and x.user_id = p_owner and x.status = 'active') then
    raise exception 'that person is not an active member of this organisation' using errcode = '22023'; end if;
  update public.matters set
      status = coalesce(p_status, status), title = coalesce(nullif(btrim(p_title), ''), title), description = coalesce(left(p_description, 4000), description),
      category = coalesce(nullif(btrim(p_category), ''), category), security = coalesce(p_security, security), owner_id = coalesce(p_owner, owner_id),
      archived = case when p_status = 'Archived' then true when p_status is not null then false else archived end,
      retention = case p_status when 'Closed' then 'Closed' when 'Archived' then 'Archived' when 'Active' then 'Active' else retention end,
      row_version = row_version + 1, updated_at = now()
   where id = p_id returning row_version into rv;
  if p_status is not null and p_status <> m.status then perform private.matter_event(m.org_id, p_id, 'note', 'Matter ' || lower(p_status)); end if;
  if p_owner is not null and p_owner <> m.owner_id then
    perform private.matter_event(m.org_id, p_id, 'note', 'Ownership transferred');
    perform private.notify(m.org_id, p_owner, 'System', 'A matter was assigned to you', m.title, jsonb_build_object('name', 'matter', 'id', p_id));
  end if;
  perform private.write_audit(m.org_id, 'matter.updated', 'matter', p_id::text, jsonb_build_object('status', p_status, 'owner_changed', p_owner is not null and p_owner <> m.owner_id));
  return rv;
end $$;

-- Tie a record to a matter. The caller must be able to see both, and hold documents.create.
create or replace function public.link_to_matter(p_type text, p_record uuid, p_matter uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.matters; label text; ttl text;
begin
  select * into m from public.matters where id = p_matter;
  if m.id is null or not private.can_view_matter(p_matter) then raise exception 'matter not found' using errcode = 'P0002'; end if;
  if m.status <> 'Active' then raise exception 'only an active matter can take new records' using errcode = '55000'; end if;
  if not private.has_permission(m.org_id, 'documents.create') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_type = 'document' then
    if not private.can_view_doc(p_record) then raise exception 'record not found' using errcode = 'P0002'; end if;
    update public.documents set matter_id = p_matter, updated_at = now() where id = p_record and org_id = m.org_id returning title into ttl;
    label := 'Document';
  elsif p_type = 'correspondence' then
    if not private.can_view_corr(p_record) then raise exception 'record not found' using errcode = 'P0002'; end if;
    update public.correspondence set matter_id = p_matter::text, updated_at = now() where id = p_record and org_id = m.org_id returning subject into ttl;
    label := 'Correspondence';
  elsif p_type = 'meeting' then
    if not private.can_view_meeting(p_record) then raise exception 'record not found' using errcode = 'P0002'; end if;
    update public.meetings set matter_id = p_matter, updated_at = now() where id = p_record and org_id = m.org_id returning title into ttl;
    label := 'Meeting';
  elsif p_type = 'task' then
    if not private.can_view_task(p_record) then raise exception 'record not found' using errcode = 'P0002'; end if;
    update public.tasks set related_type = 'matter', related_id = p_matter::text, updated_at = now() where id = p_record and org_id = m.org_id returning title into ttl;
    label := 'Task';
  else
    raise exception 'invalid matter' using errcode = '22023';
  end if;
  if ttl is null then raise exception 'record not found' using errcode = 'P0002'; end if;
  perform private.matter_event(m.org_id, p_matter, p_type, label || ' linked: ' || ttl);
  perform private.write_audit(m.org_id, 'matter.linked', 'matter', p_matter::text, jsonb_build_object('type', p_type, 'record', p_record));
end $$;


-- A note in the matter's history (the history itself stays append-only).
create or replace function public.add_matter_note(p_matter uuid, p_text text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.matters;
begin
  select * into m from public.matters where id = p_matter;
  if m.id is null or not private.can_view_matter(p_matter) then raise exception 'matter not found' using errcode = 'P0002'; end if;
  if not private.has_permission(m.org_id, 'documents.create') then raise exception 'not allowed' using errcode = '42501'; end if;
  if m.status <> 'Active' then raise exception 'only an active matter can take new records' using errcode = '55000'; end if;
  if p_text is null or char_length(btrim(p_text)) = 0 then raise exception 'invalid matter' using errcode = '22023'; end if;
  perform private.matter_event(m.org_id, p_matter, 'note', btrim(p_text));
  perform private.write_audit(m.org_id, 'matter.noted', 'matter', p_matter::text, '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- Meetings
-- ---------------------------------------------------------------------------
create or replace function private.check_participants(p_org uuid, p_users uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_users is not null and cardinality(p_users) > 200 then raise exception 'too many participants' using errcode = '22023'; end if;
  if p_users is not null and exists (
       select 1 from unnest(p_users) u where not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = u and m.status = 'active')) then
    raise exception 'that person is not an active member of this organisation' using errcode = '22023'; end if;
end $$;

create or replace function public.create_meeting(
  p_org uuid, p_title text, p_date date, p_start time, p_end time, p_venue text default '', p_virtual_link text default null,
  p_description text default '', p_agenda jsonb default '[]'::jsonb, p_participants uuid[] default '{}', p_external_orgs text[] default '{}',
  p_is_invitation boolean default false, p_related_corr uuid default null, p_matter uuid default null)
returns table (meeting_id uuid, ref text)
language plpgsql security definer set search_path = '' as $$
declare gid uuid := gen_random_uuid(); r text; u uuid;
begin
  if not private.has_permission(p_org, 'documents.create') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_title is null or char_length(btrim(p_title)) = 0 or p_date is null or p_start is null or p_end is null or p_end < p_start then
    raise exception 'invalid meeting' using errcode = '22023'; end if;
  if p_agenda is null or jsonb_typeof(p_agenda) <> 'array' then raise exception 'invalid meeting' using errcode = '22023'; end if;
  perform private.check_participants(p_org, p_participants);
  if p_matter is not null and not (private.can_view_matter(p_matter) and exists (select 1 from public.matters x where x.id = p_matter and x.org_id = p_org and x.status = 'Active')) then
    raise exception 'matter not found' using errcode = 'P0002'; end if;
  if p_related_corr is not null and not (private.can_view_corr(p_related_corr) and exists (select 1 from public.correspondence c where c.id = p_related_corr and c.org_id = p_org)) then
    raise exception 'record not found' using errcode = 'P0002'; end if;
  r := private.next_ref(p_org, 'mtg', null);
  insert into public.meetings (id, org_id, ref, title, meeting_date, start_time, end_time, venue, virtual_link, organiser_id, description, agenda, external_orgs,
                               is_invitation, response, related_corr_id, matter_id)
  values (gid, p_org, r, btrim(p_title), p_date, p_start, p_end, coalesce(left(p_venue, 300), ''), nullif(left(btrim(coalesce(p_virtual_link, '')), 500), ''), auth.uid(),
          coalesce(left(p_description, 4000), ''), p_agenda, coalesce(p_external_orgs, '{}'), coalesce(p_is_invitation, false),
          case when coalesce(p_is_invitation, false) then 'Pending' else 'Accepted' end, p_related_corr, p_matter);
  if p_participants is not null then
    insert into public.meeting_participants (meeting_id, org_id, user_id)
    select gid, p_org, x from (select distinct unnest(p_participants) x) s where x <> auth.uid();
    for u in select mp.user_id from public.meeting_participants mp where mp.meeting_id = gid loop
      perform private.notify(p_org, u, 'Meetings', 'Meeting invitation', btrim(p_title) || ' on ' || p_date::text || ' at ' || to_char(p_start, 'HH24:MI'), jsonb_build_object('name', 'meeting', 'id', gid));
    end loop;
  end if;
  perform private.matter_event(p_org, p_matter, 'meeting', 'Meeting scheduled: ' || btrim(p_title));
  perform private.write_audit(p_org, 'meeting.created', 'meeting', gid::text, jsonb_build_object('ref', r));
  return query select gid, r;
end $$;

create or replace function public.update_meeting(
  p_id uuid, p_expected int, p_status text default null, p_title text default null, p_date date default null, p_start time default null, p_end time default null,
  p_venue text default null, p_virtual_link text default null, p_description text default null, p_agenda jsonb default null, p_participants uuid[] default null,
  p_archived boolean default null)
returns int language plpgsql security definer set search_path = '' as $$
declare g public.meetings; rv int; nd date; ns time; ne time; moved boolean; u uuid;
begin
  select * into g from public.meetings where id = p_id;
  if g.id is null or not private.can_view_meeting(p_id) then raise exception 'meeting not found' using errcode = 'P0002'; end if;
  if not (g.organiser_id = auth.uid() or private.has_permission(g.org_id, 'registry.manage') or private.has_permission(g.org_id, 'org.manage')) then
    raise exception 'only the organiser can change a meeting' using errcode = '42501'; end if;
  if g.row_version <> p_expected then raise exception 'the meeting was changed by someone else' using errcode = '40001'; end if;
  if g.status = 'Completed' and (p_status is not null and p_status <> 'Completed') then raise exception 'a completed meeting cannot be reopened' using errcode = '55000'; end if;
  if p_status is not null and p_status not in ('Scheduled','Confirmed','Rescheduled','Cancelled') then raise exception 'invalid meeting' using errcode = '22023'; end if;
  if p_agenda is not null and (jsonb_typeof(p_agenda) <> 'array' or jsonb_array_length(p_agenda) > 50) then raise exception 'invalid meeting' using errcode = '22023'; end if;
  perform private.check_participants(g.org_id, p_participants);
  nd := coalesce(p_date, g.meeting_date); ns := coalesce(p_start, g.start_time); ne := coalesce(p_end, g.end_time);
  if ne < ns then raise exception 'invalid meeting' using errcode = '22023'; end if;
  moved := nd <> g.meeting_date or ns <> g.start_time or ne <> g.end_time;
  update public.meetings set
      status = coalesce(p_status, case when moved and status in ('Scheduled','Confirmed') then 'Rescheduled' else status end),
      title = coalesce(nullif(btrim(p_title), ''), title), meeting_date = nd, start_time = ns, end_time = ne,
      venue = coalesce(left(p_venue, 300), venue), virtual_link = case when p_virtual_link is null then virtual_link else nullif(left(btrim(p_virtual_link), 500), '') end,
      description = coalesce(left(p_description, 4000), description), agenda = coalesce(p_agenda, agenda),
      archived = coalesce(p_archived, archived), row_version = row_version + 1, updated_at = now()
   where id = p_id returning row_version into rv;
  if p_participants is not null then
    delete from public.meeting_participants mp where mp.meeting_id = p_id and mp.user_id <> all (p_participants);
    insert into public.meeting_participants (meeting_id, org_id, user_id)
    select p_id, g.org_id, x from (select distinct unnest(p_participants) x) s where x <> g.organiser_id
    on conflict (meeting_id, user_id) do nothing;
  end if;
  if moved or p_status in ('Rescheduled','Cancelled') then
    for u in select mp.user_id from public.meeting_participants mp where mp.meeting_id = p_id loop
      perform private.notify(g.org_id, u, 'Meetings', case when p_status = 'Cancelled' then 'Meeting cancelled' else 'Meeting rescheduled' end, g.title,
                             jsonb_build_object('name', 'meeting', 'id', p_id));
    end loop;
  end if;
  perform private.matter_event(g.org_id, g.matter_id, 'meeting', case when p_status = 'Cancelled' then 'Meeting cancelled: ' when moved then 'Meeting rescheduled: ' else 'Meeting updated: ' end || g.title);
  perform private.write_audit(g.org_id, 'meeting.updated', 'meeting', p_id::text, jsonb_build_object('status', p_status, 'moved', moved));
  return rv;
end $$;

-- The office's response to an invitation. Accepting confirms a scheduled meeting; declining cancels it.
create or replace function public.respond_meeting(p_id uuid, p_response text)
returns void language plpgsql security definer set search_path = '' as $$
declare g public.meetings;
begin
  select * into g from public.meetings where id = p_id;
  if g.id is null or not private.can_view_meeting(p_id) then raise exception 'meeting not found' using errcode = 'P0002'; end if;
  if p_response not in ('Accepted','Declined','Delegated','Pending','Rescheduled') then raise exception 'invalid meeting' using errcode = '22023'; end if;
  if not (g.organiser_id = auth.uid() or private.has_permission(g.org_id, 'registry.manage') or private.has_permission(g.org_id, 'org.manage')) then
    raise exception 'only the organiser can respond to this invitation' using errcode = '42501'; end if;
  if g.status in ('Completed','Cancelled') then raise exception 'this meeting is already closed' using errcode = '55000'; end if;
  update public.meetings set response = p_response,
      status = case when p_response = 'Accepted' and status = 'Scheduled' then 'Confirmed' when p_response = 'Declined' then 'Cancelled' else status end,
      row_version = row_version + 1, updated_at = now()
   where id = p_id;
  perform private.notify(g.org_id, g.organiser_id, 'Meetings', 'Invitation ' || lower(p_response), g.title, jsonb_build_object('name', 'meeting', 'id', p_id));
  perform private.matter_event(g.org_id, g.matter_id, 'meeting', 'Invitation ' || lower(p_response) || ': ' || g.title);
  perform private.write_audit(g.org_id, 'meeting.responded', 'meeting', p_id::text, jsonb_build_object('response', p_response));
end $$;

-- Complete a meeting and file its minutes as a draft Minutes document linked to the meeting (and its matter).
create or replace function public.complete_meeting(p_id uuid, p_minutes_title text, p_minutes_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare g public.meetings; did uuid;
begin
  select * into g from public.meetings where id = p_id;
  if g.id is null or not private.can_view_meeting(p_id) then raise exception 'meeting not found' using errcode = 'P0002'; end if;
  if not (g.organiser_id = auth.uid() or private.has_permission(g.org_id, 'registry.manage') or private.has_permission(g.org_id, 'org.manage')) then
    raise exception 'only the organiser can complete a meeting' using errcode = '42501'; end if;
  if g.status in ('Completed','Cancelled') then raise exception 'this meeting is already closed' using errcode = '55000'; end if;
  if p_minutes_title is null or char_length(btrim(p_minutes_title)) = 0 then raise exception 'invalid meeting' using errcode = '22023'; end if;
  select d.document_id into did from public.create_document(g.org_id, p_minutes_title, 'Minutes', null, 'Internal', null, null, 0, false, p_minutes_body, '{}') d;
  update public.documents set matter_id = g.matter_id where id = did;
  update public.meetings set status = 'Completed', minutes_doc_id = did, row_version = row_version + 1, updated_at = now() where id = p_id;
  perform private.matter_event(g.org_id, g.matter_id, 'meeting', 'Meeting completed, minutes filed: ' || g.title);
  perform private.write_audit(g.org_id, 'meeting.completed', 'meeting', p_id::text, jsonb_build_object('minutes', did));
  return did;
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function
  public.create_matter(uuid, text, text, text, uuid, text), public.update_matter(uuid, int, text, text, text, text, text, uuid),
  public.link_to_matter(text, uuid, uuid), public.add_matter_note(uuid, text),
  public.create_meeting(uuid, text, date, time, time, text, text, text, jsonb, uuid[], text[], boolean, uuid, uuid),
  public.update_meeting(uuid, int, text, text, date, time, time, text, text, text, jsonb, uuid[], boolean),
  public.respond_meeting(uuid, text), public.complete_meeting(uuid, text, text)
  from public, anon;
grant execute on function
  public.create_matter(uuid, text, text, text, uuid, text), public.update_matter(uuid, int, text, text, text, text, text, uuid),
  public.link_to_matter(text, uuid, uuid), public.add_matter_note(uuid, text),
  public.create_meeting(uuid, text, date, time, time, text, text, text, jsonb, uuid[], text[], boolean, uuid, uuid),
  public.update_meeting(uuid, int, text, text, date, time, time, text, text, text, jsonb, uuid[], boolean),
  public.respond_meeting(uuid, text), public.complete_meeting(uuid, text, text)
  to authenticated;
revoke execute on function private.can_view_matter(uuid), private.can_view_meeting(uuid), private.matter_event(uuid, uuid, text, text),
  private.check_participants(uuid, uuid[]) from public, anon;
grant execute on function private.can_view_matter(uuid), private.can_view_meeting(uuid) to authenticated;
