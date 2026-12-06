-- Stage 4B: server-backed correspondence register (incoming and outgoing).
-- Additive. Same pattern as documents and tasks: clients never write the tables, every change is a
-- permission-checked RPC that writes an audit row, and row-level security decides what can be read.
--
-- Who can read an item: the officer who registered it, the officer it is assigned or routed to, and
-- otherwise only members whose clearance covers its security level AND who run the registry, hold the
-- executive desk, or belong to the item's department.
-- Incoming and outgoing items share one numbering sequence per department and year, so a reference is never ambiguous.
-- Attachments to registered correspondence and the executive-office inbox are not part of this stage.

-- Secretaries run the mail in most offices (and in the product's role matrix), so the system Secretary role
-- also holds registry.manage. Existing roles are backfilled; roles created later receive it through the trigger.
insert into public.role_permissions (role_id, permission)
select r.id, 'registry.manage' from public.roles r where r.key = 'secretary' and r.is_system
on conflict do nothing;
create or replace function private.grant_secretary_registry()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.permission = 'documents.route' and exists (select 1 from public.roles r where r.id = new.role_id and r.key = 'secretary' and r.is_system) then
    insert into public.role_permissions (role_id, permission) values (new.role_id, 'registry.manage') on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists role_permissions_secretary_registry on public.role_permissions;
create trigger role_permissions_secretary_registry after insert on public.role_permissions
  for each row execute function private.grant_secretary_registry();
revoke execute on function private.grant_secretary_registry() from public, anon;

create table public.correspondence (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organisations(id) on delete cascade,
  ref               text not null,
  direction         text not null check (direction in ('incoming','outgoing')),
  external_ref      text check (char_length(external_ref) <= 120),
  date_received     timestamptz not null default now(),
  date_of_letter    timestamptz,
  sender            text check (char_length(sender) <= 200),
  sender_org        text check (char_length(sender_org) <= 200),
  recipient         text not null default 'The Secretariat' check (char_length(recipient) between 1 and 200),
  recipient_org     text check (char_length(recipient_org) <= 200),
  subject           text not null check (char_length(btrim(subject)) between 1 and 300),
  type              text not null check (type in ('Letter','Invitation','Memo','Circular','Complaint','Request','Proposal','Application','Report','Contract','Notice','Government Communication','Other')),
  department_id     uuid references public.departments(id) on delete set null,
  assigned_to       uuid references public.profiles(id),
  route_to          uuid references public.profiles(id),
  priority          text not null default 'Routine' check (priority in ('Routine','Important','Urgent')),
  security          text not null default 'Internal' check (security in ('Public','Internal','Confidential','Highly Confidential')),
  response_required boolean not null default false,
  response_deadline timestamptz,
  response_status   text check (response_status in ('Accepted','Declined','Delegated','Pending','Rescheduled')),
  status            text not null default 'Registered' check (status in ('Draft','Received','Registered','Pending Review','Assigned','In Progress','Awaiting Response','Responded','Closed','Archived')),
  notes             text not null default '' check (char_length(notes) <= 4000),
  matter_id         text check (char_length(matter_id) <= 64),
  dispatch_method   text check (dispatch_method in ('Email','Physical Delivery','Courier','Postal Service','Hand Delivery','Other')),
  dispatch_date     timestamptz,
  delivery_status   text check (delivery_status in ('Draft','Approved','Dispatched','Delivered','Returned')),
  author_id         uuid references public.profiles(id),
  related_id        uuid references public.correspondence(id),
  created_by        uuid not null references public.profiles(id),
  archived          boolean not null default false,
  row_version       int not null default 1,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (org_id, ref)
);
create index correspondence_org on public.correspondence (org_id, date_received desc);
create index correspondence_assigned on public.correspondence (assigned_to) where assigned_to is not null;
create index correspondence_route on public.correspondence (route_to) where route_to is not null;

create table public.correspondence_comments (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organisations(id) on delete cascade,
  corr_id    uuid not null references public.correspondence(id),
  author_id  uuid not null references public.profiles(id),
  text       text not null check (char_length(btrim(text)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index correspondence_comments_corr on public.correspondence_comments (corr_id, created_at);
create trigger correspondence_comments_immutable before update or delete on public.correspondence_comments
  for each row execute function private.record_immutable();

create or replace function private.can_view_corr(p_corr uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.correspondence c
     where c.id = p_corr and private.is_active_member(c.org_id)
       and (
         c.created_by = auth.uid() or c.assigned_to = auth.uid() or c.route_to = auth.uid()
         or (
           private.caller_clearance(c.org_id) >= private.sec_rank(c.security)
           and (
             private.has_permission(c.org_id, 'registry.manage')
             or private.role_has_permission(c.org_id, 'executive.desk')
             or (c.department_id is not null and c.department_id = private.caller_department(c.org_id))
           )
         )
       )
  );
$$;
alter table public.correspondence enable row level security;
alter table public.correspondence_comments enable row level security;
revoke all on public.correspondence, public.correspondence_comments from anon, authenticated;
grant select on public.correspondence, public.correspondence_comments to authenticated;
create policy correspondence_read on public.correspondence for select to authenticated using (private.can_view_corr(id));
create policy correspondence_comments_read on public.correspondence_comments for select to authenticated using (private.can_view_corr(corr_id));

-- Assigning or routing an item tells the officer at once.
create or replace function private.notify_corr()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) and new.assigned_to is not null then
    perform private.notify(new.org_id, new.assigned_to, 'Correspondence', 'Correspondence assigned to you', new.ref || ' ' || new.subject, jsonb_build_object('name', 'correspondence', 'id', new.id));
  end if;
  if (tg_op = 'INSERT' or new.route_to is distinct from old.route_to) and new.route_to is not null and new.route_to is distinct from new.assigned_to then
    perform private.notify(new.org_id, new.route_to, 'Correspondence', 'Correspondence routed to you', new.ref || ' ' || new.subject, jsonb_build_object('name', 'correspondence', 'id', new.id));
  end if;
  return new;
end $$;
create trigger correspondence_notify after insert or update on public.correspondence
  for each row execute function private.notify_corr();

create or replace function public.register_correspondence(
  p_org uuid, p_direction text, p_subject text, p_type text,
  p_external_ref text default null, p_date_of_letter timestamptz default null,
  p_sender text default null, p_sender_org text default null, p_recipient text default null, p_recipient_org text default null,
  p_department uuid default null, p_assigned_to uuid default null, p_route_to uuid default null,
  p_priority text default 'Routine', p_security text default 'Internal',
  p_response_required boolean default false, p_response_deadline timestamptz default null, p_response_status text default null,
  p_dispatch_method text default null, p_matter_id text default null, p_notes text default '')
returns table (correspondence_id uuid, ref text)
language plpgsql security definer set search_path = '' as $$
declare c_id uuid := gen_random_uuid(); r text; incoming boolean := p_direction = 'incoming'; st text;
begin
  if not private.has_permission(p_org, 'registry.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_direction not in ('incoming','outgoing') then raise exception 'invalid direction' using errcode = '22023'; end if;
  if private.sec_rank(coalesce(p_security, 'Internal')) > private.caller_clearance(p_org) then
    raise exception 'you are not cleared to register at that security level' using errcode = '42501'; end if;
  if p_department is not null and not exists (select 1 from public.departments d where d.id = p_department and d.org_id = p_org and d.active) then
    raise exception 'unknown department' using errcode = '22023'; end if;
  if (p_assigned_to is not null and not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_assigned_to and m.status = 'active'))
     or (p_route_to is not null and not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_route_to and m.status = 'active')) then
    raise exception 'that person is not an active member of this organisation' using errcode = '22023'; end if;
  st := case when not incoming then 'Draft' when p_assigned_to is not null then 'Assigned' else 'Registered' end;
  begin
    insert into public.correspondence (id, org_id, ref, direction, external_ref, date_of_letter, sender, sender_org, recipient, recipient_org, subject, type, department_id,
      assigned_to, route_to, priority, security, response_required, response_deadline, response_status, status, notes, matter_id, dispatch_method, delivery_status, author_id, created_by)
    values (c_id, p_org, private.next_ref(p_org, 'corr', p_department), p_direction, nullif(btrim(p_external_ref), ''), p_date_of_letter,
      nullif(btrim(p_sender), ''), nullif(btrim(p_sender_org), ''), coalesce(nullif(btrim(p_recipient), ''), case when incoming then 'The Secretariat' else 'The Recipient' end),
      nullif(btrim(p_recipient_org), ''), btrim(p_subject), p_type, p_department, p_assigned_to, p_route_to, coalesce(p_priority, 'Routine'), coalesce(p_security, 'Internal'),
      coalesce(p_response_required, false) or p_response_deadline is not null, p_response_deadline,
      case when p_type = 'Invitation' then coalesce(p_response_status, 'Pending') end, st, coalesce(p_notes, ''), p_matter_id,
      case when incoming then null else p_dispatch_method end, case when incoming then null else 'Draft' end, auth.uid(), auth.uid())
    returning correspondence.ref into r;
  exception when check_violation then raise exception 'invalid correspondence details' using errcode = '22023'; end;
  perform private.write_audit(p_org, case when incoming then 'correspondence.registered' else 'correspondence.created' end, 'correspondence', c_id::text, jsonb_build_object('ref', r));
  return query select c_id, r;
end $$;

create or replace function public.update_correspondence(
  p_id uuid, p_expected int, p_status text default null,
  p_assigned_to uuid default null, p_clear_assignee boolean default false, p_route_to uuid default null, p_clear_route boolean default false,
  p_response_required boolean default null, p_response_deadline timestamptz default null, p_clear_deadline boolean default false,
  p_response_status text default null, p_delivery_status text default null, p_dispatch_method text default null,
  p_matter_id text default null, p_clear_matter boolean default false, p_notes text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare c public.correspondence; rv int; registrar boolean; only_progress boolean;
begin
  select * into c from public.correspondence where id = p_id;
  if c.id is null or not private.can_view_corr(p_id) then raise exception 'correspondence not found' using errcode = 'P0002'; end if;
  registrar := private.has_permission(c.org_id, 'registry.manage');
  -- the officer it is assigned to may move it along and answer an invitation, nothing more
  only_progress := coalesce(c.assigned_to = auth.uid(), false) and p_assigned_to is null and not p_clear_assignee and p_route_to is null and not p_clear_route
    and p_response_required is null and p_response_deadline is null and not p_clear_deadline and p_delivery_status is null and p_dispatch_method is null
    and p_matter_id is null and not p_clear_matter and p_notes is null;
  if not registrar and not only_progress then raise exception 'not allowed' using errcode = '42501'; end if;
  if c.row_version <> p_expected then raise exception 'the item was changed by someone else' using errcode = '40001'; end if;
  if c.status = 'Archived' then raise exception 'an archived item cannot be changed' using errcode = '55000'; end if;
  if (p_assigned_to is not null and not exists (select 1 from public.memberships m where m.org_id = c.org_id and m.user_id = p_assigned_to and m.status = 'active'))
     or (p_route_to is not null and not exists (select 1 from public.memberships m where m.org_id = c.org_id and m.user_id = p_route_to and m.status = 'active')) then
    raise exception 'that person is not an active member of this organisation' using errcode = '22023'; end if;
  begin
    update public.correspondence set
      status = coalesce(p_status, status),
      assigned_to = case when p_clear_assignee then null else coalesce(p_assigned_to, assigned_to) end,
      route_to = case when p_clear_route then null else coalesce(p_route_to, route_to) end,
      response_required = coalesce(p_response_required, response_required or p_response_deadline is not null),
      response_deadline = case when p_clear_deadline then null else coalesce(p_response_deadline, response_deadline) end,
      response_status = coalesce(p_response_status, response_status),
      delivery_status = coalesce(p_delivery_status, delivery_status),
      dispatch_date = case when p_delivery_status = 'Dispatched' and dispatch_date is null then now() else dispatch_date end,
      dispatch_method = coalesce(p_dispatch_method, dispatch_method),
      matter_id = case when p_clear_matter then null else coalesce(p_matter_id, matter_id) end,
      notes = coalesce(p_notes, notes),
      archived = (coalesce(p_status, status) = 'Archived'),
      row_version = row_version + 1, updated_at = now()
    where id = p_id returning row_version into rv;
  exception when check_violation then raise exception 'invalid correspondence details' using errcode = '22023'; end;
  perform private.write_audit(c.org_id, 'correspondence.updated', 'correspondence', p_id::text, jsonb_build_object('status', coalesce(p_status, c.status)));
  return rv;
end $$;

-- Dispatching a reply creates the outgoing record, linked to the original, and marks the original Responded.
create or replace function public.respond_correspondence(
  p_id uuid, p_subject text, p_recipient text, p_recipient_org text default null, p_method text default 'Email', p_notes text default '')
returns table (correspondence_id uuid, ref text)
language plpgsql security definer set search_path = '' as $$
declare src public.correspondence; c_id uuid := gen_random_uuid(); r text;
begin
  select * into src from public.correspondence where id = p_id;
  if src.id is null or not private.can_view_corr(p_id) then raise exception 'correspondence not found' using errcode = 'P0002'; end if;
  if not private.has_permission(src.org_id, 'registry.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if src.status = 'Archived' then raise exception 'an archived item cannot be changed' using errcode = '55000'; end if;
  begin
    insert into public.correspondence (id, org_id, ref, direction, date_of_letter, recipient, recipient_org, subject, type, department_id, priority, security, status, notes,
      matter_id, dispatch_method, dispatch_date, delivery_status, author_id, related_id, created_by)
    values (c_id, src.org_id, private.next_ref(src.org_id, 'corr', src.department_id), 'outgoing', now(), coalesce(nullif(btrim(p_recipient), ''), 'The Recipient'), nullif(btrim(p_recipient_org), ''),
      btrim(p_subject), case when src.type = 'Invitation' then 'Letter' else src.type end, src.department_id, src.priority, src.security, 'Responded', coalesce(p_notes, ''),
      src.matter_id, p_method, now(), 'Dispatched', auth.uid(), src.id, auth.uid())
    returning correspondence.ref into r;
  exception when check_violation then raise exception 'invalid correspondence details' using errcode = '22023'; end;
  update public.correspondence set status = 'Responded', row_version = row_version + 1, updated_at = now() where id = src.id;
  perform private.write_audit(src.org_id, 'correspondence.responded', 'correspondence', c_id::text, jsonb_build_object('ref', r, 'in_reply_to', src.ref));
  return query select c_id, r;
end $$;

create or replace function public.archive_correspondence(p_id uuid, p_archive boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.correspondence;
begin
  select * into c from public.correspondence where id = p_id;
  if c.id is null or not private.can_view_corr(p_id) then raise exception 'correspondence not found' using errcode = 'P0002'; end if;
  if not private.has_permission(c.org_id, 'registry.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.correspondence set archived = p_archive, status = case when p_archive then 'Archived' else 'Closed' end, row_version = row_version + 1, updated_at = now() where id = p_id;
  perform private.write_audit(c.org_id, case when p_archive then 'correspondence.archived' else 'correspondence.restored' end, 'correspondence', p_id::text, '{}'::jsonb);
end $$;

create or replace function public.comment_correspondence(p_id uuid, p_text text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.correspondence; cid uuid;
begin
  select * into c from public.correspondence where id = p_id;
  if c.id is null or not private.can_view_corr(p_id) then raise exception 'correspondence not found' using errcode = 'P0002'; end if;
  if not private.has_permission(c.org_id, 'documents.comment') then raise exception 'not allowed' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_text, ''))) not between 1 and 2000 then raise exception 'a comment must be between 1 and 2,000 characters' using errcode = '22023'; end if;
  insert into public.correspondence_comments (org_id, corr_id, author_id, text) values (c.org_id, c.id, auth.uid(), btrim(p_text)) returning id into cid;
  perform private.write_audit(c.org_id, 'correspondence.commented', 'correspondence', c.id::text, '{}'::jsonb);
  return cid;
end $$;

revoke execute on function
  public.register_correspondence(uuid, text, text, text, text, timestamptz, text, text, text, text, uuid, uuid, uuid, text, text, boolean, timestamptz, text, text, text, text),
  public.update_correspondence(uuid, int, text, uuid, boolean, uuid, boolean, boolean, timestamptz, boolean, text, text, text, text, boolean, text),
  public.respond_correspondence(uuid, text, text, text, text, text),
  public.archive_correspondence(uuid, boolean), public.comment_correspondence(uuid, text)
  from public, anon;
grant execute on function
  public.register_correspondence(uuid, text, text, text, text, timestamptz, text, text, text, text, uuid, uuid, uuid, text, text, boolean, timestamptz, text, text, text, text),
  public.update_correspondence(uuid, int, text, uuid, boolean, uuid, boolean, boolean, timestamptz, boolean, text, text, text, text, boolean, text),
  public.respond_correspondence(uuid, text, text, text, text, text),
  public.archive_correspondence(uuid, boolean), public.comment_correspondence(uuid, text)
  to authenticated;
revoke execute on function private.notify_corr(), private.can_view_corr(uuid) from public, anon;
grant execute on function private.can_view_corr(uuid) to authenticated;
