-- Stage 6C: executive decisions register on the server.
-- A decision is recorded by someone who can approve (documents.approve), names an accountable officer and a deadline,
-- and is progressed by that officer. Visible to approvers, administrators, auditors, the decision maker and the responsible officer.
-- Delegation of authority already exists as approval delegations (Phase 5) and access grants; it is not duplicated here.

create or replace function private.can_see_decisions(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_permission(p_org, 'documents.approve') or private.has_permission(p_org, 'org.manage') or private.has_permission(p_org, 'audit.view');
$$;

create table public.exec_decisions (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organisations(id) on delete cascade,
  ref            text not null,
  decided_on     date not null,
  decision       text not null check (char_length(btrim(decision)) between 1 and 2000),
  decided_by     uuid not null references public.profiles(id),
  responsible_id uuid references public.profiles(id),
  deadline       date,
  matter_id      uuid references public.matters(id) on delete set null,
  task_id        uuid references public.tasks(id) on delete set null,
  status         text not null default 'Pending' check (status in ('Pending','In Progress','Completed','Cancelled')),
  outcome_note   text check (char_length(outcome_note) <= 2000),
  row_version    int not null default 1,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (org_id, ref),
  check (deadline is null or deadline >= decided_on)
);
create index exec_decisions_org on public.exec_decisions (org_id, decided_on desc);
create index exec_decisions_responsible on public.exec_decisions (responsible_id) where responsible_id is not null;

alter table public.exec_decisions enable row level security;
revoke all on public.exec_decisions from anon, authenticated;
grant select on public.exec_decisions to authenticated;
create policy exec_decisions_read on public.exec_decisions for select to authenticated
  using (private.is_active_member(org_id) and (private.can_see_decisions(org_id) or responsible_id = auth.uid() or decided_by = auth.uid()));

create or replace function public.record_exec_decision(
  p_org uuid, p_decision text, p_date date default null, p_responsible uuid default null, p_deadline date default null,
  p_matter uuid default null, p_task uuid default null)
returns table (decision_id uuid, decision_ref text)
language plpgsql security definer set search_path = '' as $$
declare did uuid := gen_random_uuid(); ref text; dt date := coalesce(p_date, current_date);
begin
  if not private.is_active_member(p_org) or not private.has_permission(p_org, 'documents.approve') then raise exception 'not allowed' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p_decision, '')), '') is null then raise exception 'state the decision' using errcode = '22023'; end if;
  if p_deadline is not null and p_deadline < dt then raise exception 'the deadline cannot be before the decision date' using errcode = '22023'; end if;
  if p_responsible is not null and not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_responsible and m.status = 'active') then raise exception 'unknown officer' using errcode = '22023'; end if;
  if p_matter is not null and not exists (select 1 from public.matters m where m.id = p_matter and m.org_id = p_org) then raise exception 'unknown matter' using errcode = '22023'; end if;
  if p_task is not null and not exists (select 1 from public.tasks t where t.id = p_task and t.org_id = p_org) then raise exception 'unknown task' using errcode = '22023'; end if;
  ref := 'DEC/' || private.next_ref(p_org, 'decision', null);
  insert into public.exec_decisions (id, org_id, ref, decided_on, decision, decided_by, responsible_id, deadline, matter_id, task_id)
  values (did, p_org, ref, dt, left(btrim(p_decision), 2000), auth.uid(), p_responsible, p_deadline, p_matter, p_task);
  perform private.write_audit(p_org, 'decision.recorded', 'exec_decision', did::text, jsonb_build_object('ref', ref, 'responsible', p_responsible, 'deadline', p_deadline));
  if p_responsible is not null then
    perform private.notify(p_org, p_responsible, 'Tasks', 'A decision needs your action', ref || ': ' || left(btrim(p_decision), 120), jsonb_build_object('name', 'desk-executive', 'decision', did));
  end if;
  return query select did, ref;
end $$;

create or replace function public.set_exec_decision_status(p_id uuid, p_expected int, p_status text, p_note text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare d public.exec_decisions; rv int; is_owner boolean; is_resp boolean;
begin
  select * into d from public.exec_decisions where id = p_id;
  if d.id is null or not private.is_active_member(d.org_id)
     or not (private.can_see_decisions(d.org_id) or d.responsible_id = auth.uid() or d.decided_by = auth.uid()) then
    raise exception 'decision not found' using errcode = 'P0002'; end if;
  if d.row_version <> p_expected then raise exception 'the record was changed by someone else' using errcode = '40001'; end if;
  if p_status not in ('In Progress','Completed','Cancelled') then raise exception 'invalid status' using errcode = '22023'; end if;
  if d.status in ('Completed','Cancelled') then raise exception 'this decision is already closed' using errcode = '55000'; end if;
  is_owner := d.decided_by = auth.uid() or private.has_permission(d.org_id, 'org.manage');
  is_resp := d.responsible_id = auth.uid();
  if p_status = 'Cancelled' then
    if not is_owner then raise exception 'only the decision maker or an administrator can cancel' using errcode = '42501'; end if;
    if p_note is null or char_length(btrim(p_note)) = 0 then raise exception 'give a reason for cancelling' using errcode = '22023'; end if;
  else
    if not (is_owner or is_resp) then raise exception 'not allowed' using errcode = '42501'; end if;
    if p_status = 'Completed' and (p_note is null or char_length(btrim(p_note)) = 0) then raise exception 'say what was done' using errcode = '22023'; end if;
    if p_status = 'In Progress' and d.status <> 'Pending' then raise exception 'that step does not apply' using errcode = '55000'; end if;
  end if;
  update public.exec_decisions set status = p_status, outcome_note = nullif(left(btrim(coalesce(p_note, outcome_note, '')), 2000), ''),
      row_version = row_version + 1, updated_at = now() where id = p_id returning row_version into rv;
  perform private.write_audit(d.org_id, 'decision.' || lower(replace(p_status, ' ', '_')), 'exec_decision', p_id::text, jsonb_build_object('ref', d.ref));
  if p_status in ('Completed','Cancelled') then
    perform private.notify(d.org_id, d.decided_by, 'Tasks', 'Decision ' || lower(p_status), d.ref || ': ' || left(d.decision, 120), jsonb_build_object('name', 'desk-executive', 'decision', d.id));
  end if;
  return rv;
end $$;

revoke execute on function public.record_exec_decision(uuid, text, date, uuid, date, uuid, uuid), public.set_exec_decision_status(uuid, int, text, text) from public, anon;
grant execute on function public.record_exec_decision(uuid, text, date, uuid, date, uuid, uuid), public.set_exec_decision_status(uuid, int, text, text) to authenticated;
revoke execute on function private.can_see_decisions(uuid) from public, anon;
grant execute on function private.can_see_decisions(uuid) to authenticated;
