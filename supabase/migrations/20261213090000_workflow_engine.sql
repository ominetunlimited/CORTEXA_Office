-- Stage 7A: the workflow engine (routing pipelines).
-- Additive. Same pattern as every earlier stage: clients never write these tables; every change is a
-- permission-checked RPC that writes an audit row; row-level security decides what can be read.
--
-- How it works
--   A DEFINITION is an ordered list of steps that an organisation designs once (for example "Outgoing letter":
--   drafting review, Registry check, Executive sign-off, Notify the sender). Each step names WHO acts:
--   a role, an office (any member of that office), or one named officer, and may carry a deadline in days.
--   Starting a definition on a document creates an INSTANCE with a frozen copy of the steps (TASKS), so
--   editing the definition later never changes work already in flight.
--   Step kinds: Review and Action (complete or return), Sign-off (complete, reject or return; the person who
--   started the pipeline can never sign off), Notify (informs people and passes on automatically).
-- What is deliberately NOT here
--   A Sign-off in a pipeline is a routing decision. It does NOT set a document to Approved: the formal
--   Approved status is still only ever granted through the approvals engine (Stage 4C).
--   There is no administrator override and no visual designer yet (steps are edited as a list).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.workflow_definitions (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  description text check (char_length(description) <= 1000),
  status      text not null default 'Draft' check (status in ('Draft','Active','Retired')),
  row_version int not null default 1,
  created_by  uuid not null references public.profiles(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index workflow_definitions_name on public.workflow_definitions (org_id, lower(btrim(name)));

create table public.workflow_def_steps (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organisations(id) on delete cascade,
  definition_id      uuid not null references public.workflow_definitions(id) on delete cascade,
  step_no            int not null check (step_no between 1 and 12),
  name               text not null check (char_length(btrim(name)) between 1 and 120),
  kind               text not null check (kind in ('Review','Action','Sign-off','Notify')),
  assignee_kind      text not null check (assignee_kind in ('role','office','user')),
  assignee_role      text check (assignee_role ~ '^[a-z][a-z0-9_]{1,40}$'),
  assignee_office_id uuid references public.offices(id) on delete restrict,
  assignee_user_id   uuid references public.profiles(id),
  sla_days           int check (sla_days between 1 and 60),
  unique (definition_id, step_no),
  check ((assignee_kind = 'role' and assignee_role is not null and assignee_office_id is null and assignee_user_id is null)
      or (assignee_kind = 'office' and assignee_office_id is not null and assignee_role is null and assignee_user_id is null)
      or (assignee_kind = 'user' and assignee_user_id is not null and assignee_role is null and assignee_office_id is null))
);

create table public.workflow_instances (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organisations(id) on delete cascade,
  ref             text not null,
  definition_id   uuid references public.workflow_definitions(id) on delete set null,
  definition_name text not null,
  document_id     uuid not null references public.documents(id),
  title           text not null,
  started_by      uuid not null references public.profiles(id),
  status          text not null default 'Running' check (status in ('Running','Completed','Rejected','Returned','Cancelled')),
  current_step    int not null default 1,
  due_at          timestamptz,
  row_version     int not null default 1,
  started_at      timestamptz not null default now(),
  completed_at    timestamptz,
  unique (org_id, ref)
);
create index workflow_instances_org on public.workflow_instances (org_id, started_at desc);
create index workflow_instances_doc on public.workflow_instances (document_id);
create unique index workflow_instances_one_running on public.workflow_instances (document_id) where status = 'Running';

create table public.workflow_tasks (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organisations(id) on delete cascade,
  instance_id        uuid not null references public.workflow_instances(id) on delete cascade,
  step_no            int not null,
  name               text not null,
  kind               text not null check (kind in ('Review','Action','Sign-off','Notify')),
  assignee_kind      text not null check (assignee_kind in ('role','office','user')),
  assignee_role      text,
  assignee_office_id uuid references public.offices(id) on delete restrict,
  assignee_user_id   uuid references public.profiles(id),
  sla_days           int,
  state              text not null default 'Waiting' check (state in ('Waiting','Pending','Completed','Rejected','Returned','Skipped')),
  due_at             timestamptz,
  decided_by         uuid references public.profiles(id),
  decided_at         timestamptz,
  comment            text check (char_length(comment) <= 2000),
  overdue_notified_at timestamptz,
  unique (instance_id, step_no)
);
create index workflow_tasks_pending on public.workflow_tasks (org_id, state) where state = 'Pending';

create table public.workflow_events (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  instance_id uuid not null references public.workflow_instances(id) on delete cascade,
  step_no     int,
  actor_id    uuid references public.profiles(id),
  action      text not null,
  comment     text,
  at          timestamptz not null default now()
);
create index workflow_events_instance on public.workflow_events (instance_id, at);

-- ---------------------------------------------------------------------------
-- Who may act on a task, and who may see an instance
-- ---------------------------------------------------------------------------
create or replace function private.wf_user_fits(p_org uuid, p_kind text, p_role text, p_office uuid, p_user uuid, p_who uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_who is not null
     and exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_who and m.status = 'active')
     and case p_kind
           when 'user' then p_user = p_who
           when 'role' then exists (select 1 from public.memberships m join public.roles r on r.id = m.role_id
                                     where m.org_id = p_org and m.user_id = p_who and m.status = 'active' and r.key = p_role)
           when 'office' then exists (select 1 from public.office_members om where om.office_id = p_office and om.user_id = p_who)
                           or exists (select 1 from public.offices o where o.id = p_office and o.head_user_id = p_who)
           else false end;
$$;

create or replace function private.wf_task_fits(p_task uuid, p_who uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workflow_tasks t
                  where t.id = p_task and private.wf_user_fits(t.org_id, t.assignee_kind, t.assignee_role, t.assignee_office_id, t.assignee_user_id, p_who));
$$;

create or replace function private.can_view_workflow(p_instance uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workflow_instances i
     where i.id = p_instance and private.is_active_member(i.org_id)
       and (i.started_by = auth.uid()
            or private.role_has_permission(i.org_id, 'org.manage')
            or private.role_has_permission(i.org_id, 'audit.view')
            or exists (select 1 from public.workflow_tasks t where t.instance_id = i.id
                        and (t.decided_by = auth.uid() or (t.state <> 'Skipped' and private.wf_task_fits(t.id, auth.uid()))))));
$$;

-- People who act on a pipeline step need to be able to open the document. This only ever ADDS the
-- people the pipeline names for a live step (or who already acted); security clearance still applies.
create or replace function private.wf_can_see_doc(p_doc uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workflow_instances i join public.workflow_tasks t on t.instance_id = i.id
     where i.document_id = p_doc and i.org_id = (select d.org_id from public.documents d where d.id = p_doc)
       and (t.decided_by = auth.uid()
            or (i.status = 'Running' and t.state in ('Pending','Completed') and private.wf_task_fits(t.id, auth.uid()))));
$$;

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
             or private.wf_can_see_doc(d.id)
           )
         )
       )
  );
$$;

alter table public.workflow_definitions enable row level security;
alter table public.workflow_def_steps enable row level security;
alter table public.workflow_instances enable row level security;
alter table public.workflow_tasks enable row level security;
alter table public.workflow_events enable row level security;
revoke all on public.workflow_definitions, public.workflow_def_steps, public.workflow_instances, public.workflow_tasks, public.workflow_events from anon, authenticated;
grant select on public.workflow_definitions, public.workflow_def_steps, public.workflow_instances, public.workflow_tasks, public.workflow_events to authenticated;
create policy wf_def_read on public.workflow_definitions for select to authenticated using (private.is_active_member(org_id));
create policy wf_defstep_read on public.workflow_def_steps for select to authenticated using (private.is_active_member(org_id));
create policy wf_inst_read on public.workflow_instances for select to authenticated using (private.can_view_workflow(id));
create policy wf_task_read on public.workflow_tasks for select to authenticated using (private.can_view_workflow(instance_id));
create policy wf_event_read on public.workflow_events for select to authenticated using (private.can_view_workflow(instance_id));
revoke execute on function private.wf_user_fits(uuid, text, text, uuid, uuid, uuid), private.wf_task_fits(uuid, uuid), private.wf_can_see_doc(uuid) from public, anon;
grant execute on function private.wf_user_fits(uuid, text, text, uuid, uuid, uuid), private.wf_task_fits(uuid, uuid), private.wf_can_see_doc(uuid), private.can_view_workflow(uuid) to authenticated;
revoke execute on function private.can_view_workflow(uuid) from public, anon;

-- ---------------------------------------------------------------------------
-- Notify everyone a step is waiting for
-- ---------------------------------------------------------------------------
create or replace function private.wf_notify_task(p_task uuid, p_title text, p_body text)
returns int language plpgsql security definer set search_path = '' as $$
declare t public.workflow_tasks; u uuid; n int := 0;
begin
  select * into t from public.workflow_tasks where id = p_task;
  for u in
    select m.user_id from public.memberships m
     where m.org_id = t.org_id and m.status = 'active'
       and private.wf_user_fits(t.org_id, t.assignee_kind, t.assignee_role, t.assignee_office_id, t.assignee_user_id, m.user_id)
  loop
    perform private.notify(t.org_id, u, case when t.kind = 'Sign-off' then 'Approvals' else 'Correspondence' end, p_title, p_body,
                           jsonb_build_object('name', 'workflows', 'id', t.instance_id));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function private.wf_notify_task(uuid, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Definitions
-- ---------------------------------------------------------------------------
-- p_steps: [{name, kind, assignee_kind, role | office_id | user_id, sla_days}] in order.
create or replace function public.save_workflow_definition(p_org uuid, p_id uuid, p_expected int, p_name text, p_description text, p_steps jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare d public.workflow_definitions; did uuid; s jsonb; i int := 0; kind text; ak text; rl text; ofc uuid; usr uuid; sla int;
begin
  if not private.is_active_member(p_org) or not private.has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p_name, '')), '') is null then raise exception 'give the pipeline a name' using errcode = '22023'; end if;
  if jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) not between 1 and 12 then raise exception 'a pipeline needs between 1 and 12 steps' using errcode = '22023'; end if;
  if p_id is null then
    did := gen_random_uuid();
    begin
      insert into public.workflow_definitions (id, org_id, name, description, created_by) values (did, p_org, left(btrim(p_name), 120), nullif(left(btrim(coalesce(p_description, '')), 1000), ''), auth.uid());
    exception when unique_violation then raise exception 'a pipeline with that name already exists' using errcode = '23505'; end;
  else
    select * into d from public.workflow_definitions where id = p_id and org_id = p_org;
    if d.id is null then raise exception 'pipeline not found' using errcode = 'P0002'; end if;
    if d.row_version <> p_expected then raise exception 'the pipeline was changed by someone else' using errcode = '40001'; end if;
    if d.status = 'Retired' then raise exception 'a retired pipeline cannot be edited' using errcode = '55000'; end if;
    did := p_id;
    begin
      update public.workflow_definitions set name = left(btrim(p_name), 120), description = nullif(left(btrim(coalesce(p_description, '')), 1000), ''), row_version = row_version + 1, updated_at = now() where id = did;
    exception when unique_violation then raise exception 'a pipeline with that name already exists' using errcode = '23505'; end;
    delete from public.workflow_def_steps where definition_id = did;
  end if;
  for s in select * from jsonb_array_elements(p_steps) loop
    i := i + 1;
    kind := s->>'kind'; ak := s->>'assignee_kind'; rl := nullif(s->>'role', ''); sla := nullif(s->>'sla_days', '')::int;
    ofc := nullif(s->>'office_id', '')::uuid; usr := nullif(s->>'user_id', '')::uuid;
    if nullif(btrim(coalesce(s->>'name', '')), '') is null then raise exception 'step % needs a name', i using errcode = '22023'; end if;
    if ak = 'role' and not exists (select 1 from public.roles r where r.org_id = p_org and r.key = rl) then raise exception 'step %: unknown role', i using errcode = '22023'; end if;
    if ak = 'office' and not exists (select 1 from public.offices o where o.id = ofc and o.org_id = p_org and o.status = 'Active') then raise exception 'step %: unknown or inactive office', i using errcode = '22023'; end if;
    if ak = 'user' and not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = usr and m.status = 'active') then raise exception 'step %: unknown officer', i using errcode = '22023'; end if;
    begin
      insert into public.workflow_def_steps (org_id, definition_id, step_no, name, kind, assignee_kind, assignee_role, assignee_office_id, assignee_user_id, sla_days)
      values (p_org, did, i, left(btrim(s->>'name'), 120), kind, ak,
              case when ak = 'role' then rl end, case when ak = 'office' then ofc end, case when ak = 'user' then usr end, sla);
    exception when check_violation or invalid_text_representation then raise exception 'step % is not valid', i using errcode = '22023'; end;
  end loop;
  perform private.write_audit(p_org, case when p_id is null then 'workflow.defined' else 'workflow.updated' end, 'workflow_definition', did::text, jsonb_build_object('name', p_name, 'steps', i));
  return did;
end $$;

create or replace function public.set_workflow_status(p_id uuid, p_expected int, p_status text)
returns int language plpgsql security definer set search_path = '' as $$
declare d public.workflow_definitions; rv int; n int;
begin
  select * into d from public.workflow_definitions where id = p_id;
  if d.id is null or not private.is_active_member(d.org_id) then raise exception 'pipeline not found' using errcode = 'P0002'; end if;
  if not private.has_permission(d.org_id, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if d.row_version <> p_expected then raise exception 'the pipeline was changed by someone else' using errcode = '40001'; end if;
  if p_status not in ('Draft','Active','Retired') then raise exception 'invalid status' using errcode = '22023'; end if;
  if d.status = 'Retired' then raise exception 'a retired pipeline cannot be reopened' using errcode = '55000'; end if;
  if p_status = 'Active' then
    select count(*) into n from public.workflow_def_steps where definition_id = d.id;
    if n = 0 then raise exception 'add at least one step first' using errcode = '22023'; end if;
    if exists (select 1 from public.workflow_def_steps s where s.definition_id = d.id and not exists (
         select 1 from public.memberships m where m.org_id = d.org_id and m.status = 'active'
            and private.wf_user_fits(d.org_id, s.assignee_kind, s.assignee_role, s.assignee_office_id, s.assignee_user_id, m.user_id))) then
      raise exception 'a step has nobody who can act on it yet' using errcode = '22023'; end if;
  end if;
  update public.workflow_definitions set status = p_status, row_version = row_version + 1, updated_at = now() where id = d.id returning row_version into rv;
  perform private.write_audit(d.org_id, 'workflow.' || lower(p_status), 'workflow_definition', d.id::text, jsonb_build_object('name', d.name));
  return rv;
end $$;

-- ---------------------------------------------------------------------------
-- Instances
-- ---------------------------------------------------------------------------
-- Moves a running instance forward from the step after p_from, passing through Notify steps automatically.
create or replace function private.wf_advance(p_instance uuid, p_from int)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.workflow_instances; t public.workflow_tasks; nxt int := p_from + 1;
begin
  select * into i from public.workflow_instances where id = p_instance;
  loop
    select * into t from public.workflow_tasks where instance_id = p_instance and step_no = nxt;
    if t.id is null then
      update public.workflow_instances set status = 'Completed', completed_at = now(), current_step = p_from, row_version = row_version + 1 where id = p_instance;
      insert into public.workflow_events (org_id, instance_id, step_no, actor_id, action) values (i.org_id, p_instance, null, auth.uid(), 'Completed');
      perform private.notify(i.org_id, i.started_by, 'Correspondence', 'Pipeline completed', i.ref || ': ' || i.title, jsonb_build_object('name', 'workflows', 'id', p_instance));
      return;
    end if;
    if t.kind = 'Notify' then
      update public.workflow_tasks set state = 'Completed', decided_at = now(), comment = 'Notified' where id = t.id;
      perform private.wf_notify_task(t.id, t.name, i.ref || ': ' || i.title);
      insert into public.workflow_events (org_id, instance_id, step_no, actor_id, action, comment) values (i.org_id, p_instance, nxt, auth.uid(), 'Notified', t.name);
      nxt := nxt + 1;
    else
      update public.workflow_tasks set state = 'Pending', due_at = case when t.sla_days is not null then now() + make_interval(days => t.sla_days) end, overdue_notified_at = null where id = t.id;
      update public.workflow_instances set current_step = nxt, row_version = row_version + 1 where id = p_instance;
      perform private.wf_notify_task(t.id, t.kind || ' waiting for you: ' || t.name, i.ref || ': ' || i.title);
      return;
    end if;
  end loop;
end $$;
revoke execute on function private.wf_advance(uuid, int) from public, anon, authenticated;

create or replace function public.start_workflow(p_definition uuid, p_doc uuid, p_due timestamptz default null)
returns table (instance_id uuid, ref text)
language plpgsql security definer set search_path = '' as $$
declare d public.workflow_definitions; doc public.documents; iid uuid := gen_random_uuid(); r text; s public.workflow_def_steps; t uuid; nothing boolean;
begin
  select * into d from public.workflow_definitions where id = p_definition;
  if d.id is null or not private.is_active_member(d.org_id) then raise exception 'pipeline not found' using errcode = 'P0002'; end if;
  select * into doc from public.documents where id = p_doc and org_id = d.org_id and deleted_at is null;
  if doc.id is null or not private.can_view_doc(p_doc) then raise exception 'document not found' using errcode = 'P0002'; end if;
  if not (doc.owner_id = auth.uid() or doc.created_by = auth.uid() or private.has_permission(d.org_id, 'documents.route')) then raise exception 'not allowed' using errcode = '42501'; end if;
  if d.status <> 'Active' then raise exception 'this pipeline is not active' using errcode = '55000'; end if;
  if p_due is not null and p_due <= now() then raise exception 'the deadline must be in the future' using errcode = '22023'; end if;
  if exists (select 1 from public.workflow_instances x where x.document_id = p_doc and x.status = 'Running') then raise exception 'this document is already in a running pipeline' using errcode = '55000'; end if;
  -- every actionable step must have somebody who can act on it today
  for s in select * from public.workflow_def_steps where definition_id = d.id order by step_no loop
    if not exists (select 1 from public.memberships m where m.org_id = d.org_id and m.status = 'active'
                    and private.wf_user_fits(d.org_id, s.assignee_kind, s.assignee_role, s.assignee_office_id, s.assignee_user_id, m.user_id)
                    and (s.kind <> 'Sign-off' or m.user_id <> auth.uid())) then
      raise exception 'step % (%) has nobody who can act on it', s.step_no, s.name using errcode = '22023';
    end if;
  end loop;
  r := private.next_ref(d.org_id, 'workflow', doc.department_id);
  insert into public.workflow_instances (id, org_id, ref, definition_id, definition_name, document_id, title, started_by, due_at)
  values (iid, d.org_id, r, d.id, d.name, doc.id, doc.title, auth.uid(), p_due);
  insert into public.workflow_tasks (org_id, instance_id, step_no, name, kind, assignee_kind, assignee_role, assignee_office_id, assignee_user_id, sla_days)
  select org_id, iid, step_no, name, kind, assignee_kind, assignee_role, assignee_office_id, assignee_user_id, sla_days
    from public.workflow_def_steps where definition_id = d.id order by step_no;
  insert into public.workflow_events (org_id, instance_id, actor_id, action, comment) values (d.org_id, iid, auth.uid(), 'Started', d.name);
  perform private.wf_advance(iid, 0);
  perform private.write_audit(d.org_id, 'workflow.started', 'workflow_instance', iid::text, jsonb_build_object('ref', r, 'pipeline', d.name, 'document', doc.file_number));
  return query select iid, r;
end $$;

create or replace function public.act_workflow_task(p_task uuid, p_expected int, p_outcome text, p_comment text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare t public.workflow_tasks; i public.workflow_instances; prev public.workflow_tasks; rv int; c text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  select * into t from public.workflow_tasks where id = p_task;
  if t.id is null then raise exception 'task not found' using errcode = 'P0002'; end if;
  select * into i from public.workflow_instances where id = t.instance_id;
  if not private.can_view_workflow(i.id) then raise exception 'task not found' using errcode = 'P0002'; end if;
  if p_outcome not in ('Complete','Reject','Return') then raise exception 'invalid outcome' using errcode = '22023'; end if;
  if i.status <> 'Running' or t.state <> 'Pending' then raise exception 'this step is no longer waiting' using errcode = '55000'; end if;
  if i.row_version <> p_expected then raise exception 'the pipeline was changed by someone else' using errcode = '40001'; end if;
  if not private.wf_task_fits(t.id, auth.uid()) then raise exception 'this step is not yours to act on' using errcode = '42501'; end if;
  if t.kind = 'Sign-off' and i.started_by = auth.uid() then raise exception 'you cannot sign off your own pipeline' using errcode = '42501'; end if;
  if p_outcome = 'Reject' and t.kind <> 'Sign-off' then raise exception 'only a sign-off can reject' using errcode = '22023'; end if;
  if p_outcome in ('Reject','Return') and c is null then raise exception 'say why when you reject or return' using errcode = '22023'; end if;

  if p_outcome = 'Complete' then
    update public.workflow_tasks set state = 'Completed', decided_by = auth.uid(), decided_at = now(), comment = c where id = t.id;
    insert into public.workflow_events (org_id, instance_id, step_no, actor_id, action, comment) values (i.org_id, i.id, t.step_no, auth.uid(), case when t.kind = 'Sign-off' then 'Signed off' else 'Completed' end, c);
    perform private.wf_advance(i.id, t.step_no);
  elsif p_outcome = 'Reject' then
    update public.workflow_tasks set state = 'Rejected', decided_by = auth.uid(), decided_at = now(), comment = c where id = t.id;
    update public.workflow_tasks set state = 'Skipped' where instance_id = i.id and state = 'Waiting';
    update public.workflow_instances set status = 'Rejected', completed_at = now(), row_version = row_version + 1 where id = i.id;
    insert into public.workflow_events (org_id, instance_id, step_no, actor_id, action, comment) values (i.org_id, i.id, t.step_no, auth.uid(), 'Rejected', c);
    perform private.notify(i.org_id, i.started_by, 'Approvals', 'Pipeline rejected', i.ref || ': ' || coalesce(c, i.title), jsonb_build_object('name', 'workflows', 'id', i.id));
  else
    -- Return: the previous actionable step is reopened; from the first step the whole pipeline goes back to its starter.
    select * into prev from public.workflow_tasks where instance_id = i.id and step_no < t.step_no and kind <> 'Notify' order by step_no desc limit 1;
    insert into public.workflow_events (org_id, instance_id, step_no, actor_id, action, comment) values (i.org_id, i.id, t.step_no, auth.uid(), 'Returned', c);
    if prev.id is null then
      update public.workflow_tasks set state = 'Returned', decided_by = auth.uid(), decided_at = now(), comment = c where id = t.id;
      update public.workflow_tasks set state = 'Skipped' where instance_id = i.id and state = 'Waiting';
      update public.workflow_instances set status = 'Returned', completed_at = now(), row_version = row_version + 1 where id = i.id;
      perform private.notify(i.org_id, i.started_by, 'Correspondence', 'Pipeline returned to you', i.ref || ': ' || c, jsonb_build_object('name', 'workflows', 'id', i.id));
    else
      update public.workflow_tasks set state = 'Waiting', decided_by = null, decided_at = null, comment = null where instance_id = i.id and step_no > prev.step_no and state in ('Pending','Completed');
      update public.workflow_tasks set state = 'Pending', decided_by = null, decided_at = null, comment = null,
             due_at = case when sla_days is not null then now() + make_interval(days => sla_days) end, overdue_notified_at = null where id = prev.id;
      update public.workflow_instances set current_step = prev.step_no, row_version = row_version + 1 where id = i.id;
      perform private.wf_notify_task(prev.id, 'Returned to you: ' || prev.name, i.ref || ': ' || c);
    end if;
  end if;
  select row_version into rv from public.workflow_instances where id = i.id;
  perform private.write_audit(i.org_id, 'workflow.' || lower(p_outcome), 'workflow_instance', i.id::text, jsonb_build_object('ref', i.ref, 'step', t.step_no, 'kind', t.kind));
  return rv;
end $$;

create or replace function public.cancel_workflow(p_instance uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.workflow_instances;
begin
  select * into i from public.workflow_instances where id = p_instance;
  if i.id is null or not private.can_view_workflow(p_instance) then raise exception 'pipeline not found' using errcode = 'P0002'; end if;
  if not (i.started_by = auth.uid() or private.has_permission(i.org_id, 'org.manage')) then raise exception 'not allowed' using errcode = '42501'; end if;
  if i.status <> 'Running' then raise exception 'this pipeline has already finished' using errcode = '55000'; end if;
  update public.workflow_tasks set state = 'Skipped' where instance_id = i.id and state in ('Waiting','Pending');
  update public.workflow_instances set status = 'Cancelled', completed_at = now(), row_version = row_version + 1 where id = i.id;
  insert into public.workflow_events (org_id, instance_id, actor_id, action) values (i.org_id, i.id, auth.uid(), 'Cancelled');
  perform private.write_audit(i.org_id, 'workflow.cancelled', 'workflow_instance', i.id::text, jsonb_build_object('ref', i.ref));
end $$;

-- What is waiting for me (own, office and role steps), for the inbox.
create or replace function public.my_workflow_tasks(p_org uuid)
returns table (task_id uuid, instance_id uuid, ref text, title text, step_no int, step_name text, kind text, due_at timestamptz, started_by uuid, document_id uuid, pipeline text, row_version int)
language sql stable security definer set search_path = '' as $$
  select t.id, i.id, i.ref, i.title, t.step_no, t.name, t.kind, t.due_at, i.started_by, i.document_id, i.definition_name, i.row_version
    from public.workflow_tasks t join public.workflow_instances i on i.id = t.instance_id
   where t.org_id = p_org and private.is_active_member(p_org) and i.status = 'Running' and t.state = 'Pending'
     and private.wf_task_fits(t.id, auth.uid()) and not (t.kind = 'Sign-off' and i.started_by = auth.uid())
   order by t.due_at nulls last, i.started_at;
$$;

-- ---------------------------------------------------------------------------
-- Overdue reminders (daily; each task nudged once)
-- ---------------------------------------------------------------------------
create or replace function private.remind_workflow_tasks()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in
    select t.id, t.name, i.ref, i.title, i.started_by, i.org_id from public.workflow_tasks t join public.workflow_instances i on i.id = t.instance_id
     where i.status = 'Running' and t.state = 'Pending' and t.due_at is not null and t.due_at < now() and t.overdue_notified_at is null
  loop
    perform private.wf_notify_task(r.id, 'Pipeline step overdue: ' || r.name, r.ref || ': ' || r.title);
    perform private.notify(r.org_id, r.started_by, 'Deadlines', 'A step in your pipeline is overdue', r.ref || ': ' || r.name, jsonb_build_object('name', 'workflows'));
    update public.workflow_tasks set overdue_notified_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function private.remind_workflow_tasks() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    if not exists (select 1 from cron.job where jobname = 'remind-workflow-tasks') then
      perform cron.schedule('remind-workflow-tasks', '35 7 * * *', 'select private.remind_workflow_tasks()');
    end if;
  end if;
end $$;

-- Only signed-in people may call the pipeline RPCs.
revoke execute on function public.save_workflow_definition(uuid, uuid, int, text, text, jsonb), public.set_workflow_status(uuid, int, text),
  public.start_workflow(uuid, uuid, timestamptz), public.act_workflow_task(uuid, int, text, text), public.cancel_workflow(uuid), public.my_workflow_tasks(uuid) from public, anon;
grant execute on function public.save_workflow_definition(uuid, uuid, int, text, text, jsonb), public.set_workflow_status(uuid, int, text),
  public.start_workflow(uuid, uuid, timestamptz), public.act_workflow_task(uuid, int, text, text), public.cancel_workflow(uuid), public.my_workflow_tasks(uuid) to authenticated;
