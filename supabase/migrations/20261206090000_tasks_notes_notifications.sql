-- Stage 4A: server-backed tasks, task comments, notes and reminders, and a notification inbox.
-- Additive. Same rules as documents: clients never write these tables, every change is an RPC that
-- checks permission and tenancy and writes an audit row, and row-level security decides what is visible.
--
-- Notes are personal data: a Private note is visible to its author only (administrators included).
-- Reminders here are stored and shown in the app. Pushing them to a phone or email is Stage 8.

-- ---------------------------------------------------------------------------
-- Permission: creating tasks. Everyone who may create documents may create tasks; a read-only auditor may not.
-- ---------------------------------------------------------------------------
insert into public.permissions (key, description, sensitive) values
  ('tasks.create', 'Create tasks for yourself', false)
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission)
select rp.role_id, 'tasks.create' from public.role_permissions rp where rp.permission = 'documents.create'
on conflict do nothing;
-- the owner holds every permission by design
insert into public.role_permissions (role_id, permission)
select r.id, 'tasks.create' from public.roles r where r.key = 'owner'
on conflict do nothing;

-- Roles created later (new organisations) receive it wherever they receive documents.create.
create or replace function private.grant_tasks_create()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.permission = 'documents.create' then
    insert into public.role_permissions (role_id, permission) values (new.role_id, 'tasks.create') on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists role_permissions_tasks_create on public.role_permissions;
create trigger role_permissions_tasks_create after insert on public.role_permissions
  for each row execute function private.grant_tasks_create();

-- ---------------------------------------------------------------------------
-- Notifications (the inbox). Written only by the database, read only by the person it is for.
-- ---------------------------------------------------------------------------
create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organisations(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  category   text not null check (category in ('Meetings','Tasks','Approvals','Correspondence','Deadlines','System')),
  title      text not null check (char_length(title) between 1 and 200),
  body       text not null default '' check (char_length(body) <= 1000),
  link       jsonb,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_unread on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
create policy notifications_read on public.notifications for select to authenticated
  using (user_id = auth.uid() and private.is_active_member(org_id));

create or replace function private.notify(p_org uuid, p_user uuid, p_category text, p_title text, p_body text, p_link jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_user = auth.uid() then return; end if;      -- never notify yourself about your own act
  if not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_user and m.status = 'active') then return; end if;
  insert into public.notifications (org_id, user_id, category, title, body, link) values (p_org, p_user, p_category, left(p_title, 200), left(coalesce(p_body, ''), 1000), p_link);
end $$;

create or replace function public.mark_notifications_read(p_org uuid, p_id uuid default null)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.is_active_member(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.notifications set read_at = now()
   where org_id = p_org and user_id = auth.uid() and read_at is null and (p_id is null or id = p_id);
  get diagnostics n = row_count;
  return n;
end $$;

-- A minute sent to an officer reaches them at once.
create or replace function private.notify_minute()
returns trigger language plpgsql security definer set search_path = '' as $$
declare t text; a text;
begin
  if new.to_user_id is null then return new; end if;
  select d.title into t from public.documents d where d.id = new.document_id;
  select coalesce(p.full_name, p.email) into a from public.profiles p where p.id = new.author_id;
  perform private.notify(new.org_id, new.to_user_id, 'Correspondence',
    case new.kind when 'Returned' then 'Document returned to you' else case when new.urgent then 'Urgent instruction received' else 'Instruction received' end end,
    coalesce(a, 'An officer') || ' on "' || coalesce(t, 'a document') || '": ' || left(new.text, 200),
    jsonb_build_object('name', 'documents', 'id', new.document_id));
  return new;
end $$;
drop trigger if exists document_minutes_notify on public.document_minutes;
create trigger document_minutes_notify after insert on public.document_minutes
  for each row execute function private.notify_minute();

-- ---------------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------------
create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organisations(id) on delete cascade,
  ref           text not null,
  title         text not null check (char_length(btrim(title)) between 1 and 200),
  description   text not null default '' check (char_length(description) <= 4000),
  assignee_id   uuid references public.profiles(id),
  created_by    uuid not null references public.profiles(id),
  department_id uuid references public.departments(id) on delete set null,
  priority      text not null default 'Routine' check (priority in ('Routine','Important','Urgent')),
  due_date      timestamptz,
  status        text not null default 'Not Started' check (status in ('Not Started','In Progress','Pending','Completed','Cancelled')),
  related_type  text check (related_type in ('correspondence','document','meeting','matter')),
  related_id    text check (char_length(related_id) <= 64),
  completed_at  timestamptz,
  archived      boolean not null default false,
  row_version   int not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (org_id, ref)
);
create index tasks_assignee on public.tasks (assignee_id, status) where assignee_id is not null;
create index tasks_org on public.tasks (org_id, updated_at desc);

create table public.task_comments (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organisations(id) on delete cascade,
  task_id    uuid not null references public.tasks(id),
  author_id  uuid not null references public.profiles(id),
  text       text not null check (char_length(btrim(text)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index task_comments_task on public.task_comments (task_id, created_at);
create trigger task_comments_immutable before update or delete on public.task_comments
  for each row execute function private.record_immutable();

-- Visible to the person who made it, the person it is assigned to, anyone who manages tasks, and the department it belongs to.
create or replace function private.can_view_task(p_task uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tasks t
   where t.id = p_task and private.is_active_member(t.org_id)
     and (t.created_by = auth.uid() or t.assignee_id = auth.uid() or private.has_permission(t.org_id, 'tasks.manage')
          or (t.department_id is not null and t.department_id = private.caller_department(t.org_id))));
$$;
alter table public.tasks enable row level security;
alter table public.task_comments enable row level security;
revoke all on public.tasks, public.task_comments from anon, authenticated;
grant select on public.tasks, public.task_comments to authenticated;
create policy tasks_read on public.tasks for select to authenticated using (private.can_view_task(id));
create policy task_comments_read on public.task_comments for select to authenticated using (private.can_view_task(task_id));

-- Assignment and completion reach the people concerned.
create or replace function private.notify_task()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id then
    perform private.notify(new.org_id, new.assignee_id, 'Tasks', 'Task assigned to you', new.title, jsonb_build_object('name', 'tasks', 'id', new.id));
  end if;
  if tg_op = 'UPDATE' and new.status = 'Completed' and old.status <> 'Completed' then
    perform private.notify(new.org_id, new.created_by, 'Tasks', 'Delegated task completed', new.title, jsonb_build_object('name', 'tasks', 'id', new.id));
  end if;
  return new;
end $$;
create trigger tasks_notify after insert or update on public.tasks for each row execute function private.notify_task();

create or replace function public.create_task(
  p_org uuid, p_title text, p_description text default '', p_assignee uuid default null, p_department uuid default null,
  p_priority text default 'Routine', p_due timestamptz default null, p_related_type text default null, p_related_id text default null)
returns table (task_id uuid, ref text)
language plpgsql security definer set search_path = '' as $$
declare t_id uuid := gen_random_uuid(); r text;
begin
  if not private.has_permission(p_org, 'tasks.create') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_assignee is not null and p_assignee <> auth.uid() then
    if not private.has_permission(p_org, 'tasks.manage') then raise exception 'you may only create tasks for yourself' using errcode = '42501'; end if;
    if not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_assignee and m.status = 'active') then
      raise exception 'that person is not an active member of this organisation' using errcode = '22023'; end if;
  end if;
  if p_department is not null and not exists (select 1 from public.departments d where d.id = p_department and d.org_id = p_org and d.active) then
    raise exception 'unknown department' using errcode = '22023'; end if;
  begin
    insert into public.tasks (id, org_id, ref, title, description, assignee_id, created_by, department_id, priority, due_date, related_type, related_id)
    values (t_id, p_org, private.next_ref(p_org, 'tsk', p_department), btrim(p_title), coalesce(p_description, ''), p_assignee, auth.uid(), p_department,
            coalesce(p_priority, 'Routine'), p_due, p_related_type, p_related_id) returning tasks.ref into r;
  exception when check_violation then raise exception 'invalid task details' using errcode = '22023'; end;
  perform private.write_audit(p_org, case when p_assignee is not null then 'task.assigned' else 'task.created' end, 'task', t_id::text, jsonb_build_object('ref', r));
  return query select t_id, r;
end $$;

-- The person it is assigned to may move it along (status). Changing anything else needs to be its creator or a task manager.
create or replace function public.update_task(
  p_task uuid, p_expected int, p_status text default null, p_title text default null, p_description text default null,
  p_assignee uuid default null, p_clear_assignee boolean default false, p_priority text default null,
  p_due timestamptz default null, p_clear_due boolean default false, p_archived boolean default null)
returns int language plpgsql security definer set search_path = '' as $$
declare t public.tasks; rv int; editor boolean;
begin
  select * into t from public.tasks where id = p_task;
  if t.id is null or not private.can_view_task(p_task) then raise exception 'task not found' using errcode = 'P0002'; end if;
  editor := t.created_by = auth.uid() or private.has_permission(t.org_id, 'tasks.manage');
  if not editor and not (t.assignee_id = auth.uid() and p_status is not null and p_title is null and p_description is null and p_assignee is null
                         and not p_clear_assignee and p_priority is null and p_due is null and not p_clear_due and p_archived is null) then
    raise exception 'not allowed' using errcode = '42501'; end if;
  if t.row_version <> p_expected then raise exception 'the task was changed by someone else' using errcode = '40001'; end if;
  if p_assignee is not null and p_assignee <> t.assignee_id then
    if p_assignee <> auth.uid() and not private.has_permission(t.org_id, 'tasks.manage') then raise exception 'you may only assign tasks to yourself' using errcode = '42501'; end if;
    if not exists (select 1 from public.memberships m where m.org_id = t.org_id and m.user_id = p_assignee and m.status = 'active') then
      raise exception 'that person is not an active member of this organisation' using errcode = '22023'; end if;
  end if;
  begin
    update public.tasks set
      status = coalesce(p_status, status), title = coalesce(nullif(btrim(p_title), ''), title), description = coalesce(p_description, description),
      assignee_id = case when p_clear_assignee then null else coalesce(p_assignee, assignee_id) end,
      priority = coalesce(p_priority, priority), due_date = case when p_clear_due then null else coalesce(p_due, due_date) end,
      archived = coalesce(p_archived, archived),
      completed_at = case when coalesce(p_status, status) = 'Completed' then coalesce(completed_at, now()) else null end,
      row_version = row_version + 1, updated_at = now()
    where id = p_task returning row_version into rv;
  exception when check_violation then raise exception 'invalid task details' using errcode = '22023'; end;
  perform private.write_audit(t.org_id, 'task.updated', 'task', p_task::text, jsonb_build_object('status', coalesce(p_status, t.status)));
  return rv;
end $$;

create or replace function public.comment_task(p_task uuid, p_text text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t public.tasks; cid uuid;
begin
  select * into t from public.tasks where id = p_task;
  if t.id is null or not private.can_view_task(p_task) then raise exception 'task not found' using errcode = 'P0002'; end if;
  if not private.has_permission(t.org_id, 'documents.comment') then raise exception 'not allowed' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_text, ''))) not between 1 and 2000 then raise exception 'a comment must be between 1 and 2,000 characters' using errcode = '22023'; end if;
  insert into public.task_comments (org_id, task_id, author_id, text) values (t.org_id, t.id, auth.uid(), btrim(p_text)) returning id into cid;
  perform private.write_audit(t.org_id, 'task.commented', 'task', t.id::text, '{}'::jsonb);
  return cid;
end $$;

-- ---------------------------------------------------------------------------
-- Notes and reminders
-- ---------------------------------------------------------------------------
create table public.notes (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organisations(id) on delete cascade,
  author_id     uuid not null references public.profiles(id),
  title         text not null default '' check (char_length(title) <= 160),
  body          text not null default '' check (char_length(body) <= 8000),
  visibility    text not null default 'Private' check (visibility in ('Private','Department','Organisation')),
  department_id uuid references public.departments(id) on delete set null,
  pinned        boolean not null default false,
  remind_at     timestamptz,
  reminded      boolean not null default false,
  done          boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (title <> '' or body <> ''),
  check (visibility <> 'Department' or department_id is not null)
);
create index notes_author on public.notes (author_id, updated_at desc);
alter table public.notes enable row level security;
revoke all on public.notes from anon, authenticated;
grant select on public.notes to authenticated;
create policy notes_read on public.notes for select to authenticated using (
  private.is_active_member(org_id) and (
    author_id = auth.uid()
    or visibility = 'Organisation'
    or (visibility = 'Department' and department_id is not null and department_id = private.caller_department(org_id))));

create or replace function public.save_note(
  p_org uuid, p_id uuid default null, p_title text default '', p_body text default '', p_visibility text default 'Private',
  p_department uuid default null, p_remind_at timestamptz default null, p_pinned boolean default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare n public.notes; nid uuid;
begin
  if not private.is_active_member(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_visibility = 'Department' and not exists (select 1 from public.departments d where d.id = p_department and d.org_id = p_org) then
    raise exception 'choose the department to share with' using errcode = '22023'; end if;
  begin
    if p_id is null then
      insert into public.notes (org_id, author_id, title, body, visibility, department_id, pinned, remind_at)
      values (p_org, auth.uid(), btrim(coalesce(p_title, '')), btrim(coalesce(p_body, '')), p_visibility,
              case when p_visibility = 'Department' then p_department end, coalesce(p_pinned, false), p_remind_at) returning id into nid;
    else
      select * into n from public.notes where id = p_id and org_id = p_org and author_id = auth.uid();
      if n.id is null then raise exception 'only the author can change a note' using errcode = '42501'; end if;
      update public.notes set title = btrim(coalesce(p_title, '')), body = btrim(coalesce(p_body, '')), visibility = p_visibility,
             department_id = case when p_visibility = 'Department' then p_department end, pinned = coalesce(p_pinned, pinned),
             reminded = case when remind_at is distinct from p_remind_at then false else reminded end,
             done = case when remind_at is distinct from p_remind_at then false else done end,
             remind_at = p_remind_at, updated_at = now()
       where id = p_id returning id into nid;
    end if;
  exception when check_violation then raise exception 'invalid note' using errcode = '22023'; end;
  perform private.write_audit(p_org, case when p_id is null then 'note.created' else 'note.updated' end, 'note', nid::text, jsonb_build_object('visibility', p_visibility));
  return nid;
end $$;

create or replace function public.set_note_flags(p_id uuid, p_pinned boolean default null, p_done boolean default null, p_reminded boolean default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.notes set pinned = coalesce(p_pinned, pinned), done = coalesce(p_done, done), reminded = coalesce(p_reminded, reminded)
   where id = p_id and author_id = auth.uid() and private.is_active_member(org_id);
  if not found then raise exception 'note not found' using errcode = 'P0002'; end if;
end $$;

create or replace function public.delete_note(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare n public.notes;
begin
  select * into n from public.notes where id = p_id and author_id = auth.uid() and private.is_active_member(org_id);
  if n.id is null then raise exception 'note not found' using errcode = 'P0002'; end if;
  delete from public.notes where id = p_id;
  perform private.write_audit(n.org_id, 'note.deleted', 'note', p_id::text, '{}'::jsonb);
end $$;

-- Due reminders become notifications once. The database decides what is due, so a reload never repeats or loses one.
create or replace function public.fire_note_reminders(p_org uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare n int := 0; r record;
begin
  if not private.is_active_member(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  for r in update public.notes set reminded = true
            where org_id = p_org and author_id = auth.uid() and remind_at is not null and remind_at <= now() and not reminded
            returning id, title, body loop
    insert into public.notifications (org_id, user_id, category, title, body, link)
    values (p_org, auth.uid(), 'Deadlines', 'Reminder', left(coalesce(nullif(r.title, ''), r.body), 200), jsonb_build_object('name', 'notes', 'id', r.id));
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function
  public.mark_notifications_read(uuid, uuid), public.fire_note_reminders(uuid),
  public.create_task(uuid, text, text, uuid, uuid, text, timestamptz, text, text),
  public.update_task(uuid, int, text, text, text, uuid, boolean, text, timestamptz, boolean, boolean),
  public.comment_task(uuid, text),
  public.save_note(uuid, uuid, text, text, text, uuid, timestamptz, boolean),
  public.set_note_flags(uuid, boolean, boolean, boolean), public.delete_note(uuid)
  from public, anon;
grant execute on function
  public.mark_notifications_read(uuid, uuid), public.fire_note_reminders(uuid),
  public.create_task(uuid, text, text, uuid, uuid, text, timestamptz, text, text),
  public.update_task(uuid, int, text, text, text, uuid, boolean, text, timestamptz, boolean, boolean),
  public.comment_task(uuid, text),
  public.save_note(uuid, uuid, text, text, text, uuid, timestamptz, boolean),
  public.set_note_flags(uuid, boolean, boolean, boolean), public.delete_note(uuid)
  to authenticated;
revoke execute on function private.notify(uuid, uuid, text, text, text, jsonb), private.notify_minute(), private.notify_task(),
  private.can_view_task(uuid), private.grant_tasks_create() from public, anon;
grant execute on function private.can_view_task(uuid) to authenticated;
