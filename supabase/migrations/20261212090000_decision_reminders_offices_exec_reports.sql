-- Stage 6D: decision deadline reminders, executive offices, and executive reports.

-- ---------------------------------------------------------------------------
-- 1. Decision deadline reminders (daily, each stage sent once)
-- ---------------------------------------------------------------------------
alter table public.exec_decisions add column remind_stage int not null default 0 check (remind_stage between 0 and 3);

create or replace function private.remind_decisions()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; days int; stage int; ttl text;
begin
  for r in
    select * from public.exec_decisions
     where status in ('Pending','In Progress') and deadline is not null and deadline <= current_date + 2
  loop
    days := r.deadline - current_date;
    stage := case when days < 0 then 3 when days = 0 then 2 else 1 end;
    continue when stage <= r.remind_stage;
    ttl := case stage when 3 then 'A decision is overdue' when 2 then 'A decision is due today' else 'A decision is due soon' end;
    if r.responsible_id is not null then
      perform private.notify(r.org_id, r.responsible_id, 'Deadlines', ttl, r.ref || ': ' || left(r.decision, 120), jsonb_build_object('name', 'desk-executive', 'decision', r.id));
    end if;
    if stage = 3 then
      perform private.notify(r.org_id, r.decided_by, 'Deadlines', ttl, r.ref || ': ' || left(r.decision, 120), jsonb_build_object('name', 'desk-executive', 'decision', r.id));
    end if;
    update public.exec_decisions set remind_stage = stage where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function private.remind_decisions() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    if not exists (select 1 from cron.job where jobname = 'remind-decisions') then
      perform cron.schedule('remind-decisions', '20 7 * * *', 'select private.remind_decisions()');
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Offices and office teams (administered by org.manage, readable by every member)
-- ---------------------------------------------------------------------------
create table public.offices (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  code        text not null check (code ~ '^[A-Za-z0-9-]{1,12}$'),
  name        text not null check (char_length(btrim(name)) between 1 and 160),
  office_type text not null default 'Executive' check (office_type in ('Executive','Administrative','Departmental','Directorate','Unit','Agency','Secretariat','Other')),
  description text check (char_length(description) <= 1000),
  parent_id   uuid references public.offices(id) on delete set null,
  head_user_id uuid references public.profiles(id) on delete set null,
  status      text not null default 'Active' check (status in ('Active','Inactive')),
  row_version int not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index offices_code_unique on public.offices (org_id, upper(code));

create table public.office_members (
  office_id   uuid not null references public.offices(id) on delete cascade,
  org_id      uuid not null references public.organisations(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  office_role text not null default 'Member' check (office_role in ('Head','Chief of Staff','Executive Secretary','Special Assistant','Personal Assistant','Member')),
  added_at    timestamptz not null default now(),
  primary key (office_id, user_id)
);

alter table public.offices enable row level security;
alter table public.office_members enable row level security;
revoke all on public.offices, public.office_members from anon, authenticated;
grant select on public.offices, public.office_members to authenticated;
create policy offices_read on public.offices for select to authenticated using (private.is_active_member(org_id));
create policy office_members_read on public.office_members for select to authenticated using (private.is_active_member(org_id));

create or replace function public.create_office(p_org uuid, p_code text, p_name text, p_type text default 'Executive', p_description text default null, p_parent uuid default null, p_head uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare oid uuid := gen_random_uuid();
begin
  if not private.is_active_member(p_org) or not private.has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p_name, '')), '') is null or nullif(btrim(coalesce(p_code, '')), '') is null then raise exception 'invalid office' using errcode = '22023'; end if;
  if p_parent is not null and not exists (select 1 from public.offices o where o.id = p_parent and o.org_id = p_org) then raise exception 'unknown office' using errcode = '22023'; end if;
  if p_head is not null and not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_head and m.status = 'active') then raise exception 'unknown officer' using errcode = '22023'; end if;
  begin
    insert into public.offices (id, org_id, code, name, office_type, description, parent_id, head_user_id)
    values (oid, p_org, upper(btrim(p_code)), left(btrim(p_name), 160), p_type, nullif(left(btrim(coalesce(p_description, '')), 1000), ''), p_parent, p_head);
  exception when unique_violation then raise exception 'that office code is already used' using errcode = '23505';
            when check_violation then raise exception 'invalid office' using errcode = '22023'; end;
  if p_head is not null then insert into public.office_members (office_id, org_id, user_id, office_role) values (oid, p_org, p_head, 'Head') on conflict do nothing; end if;
  perform private.write_audit(p_org, 'office.created', 'office', oid::text, jsonb_build_object('code', upper(btrim(p_code)), 'name', p_name));
  return oid;
end $$;

create or replace function public.update_office(p_id uuid, p_expected int, p_name text, p_type text, p_description text, p_parent uuid, p_head uuid, p_status text)
returns int language plpgsql security definer set search_path = '' as $$
declare o public.offices; rv int; cur uuid;
begin
  select * into o from public.offices where id = p_id;
  if o.id is null or not private.is_active_member(o.org_id) then raise exception 'office not found' using errcode = 'P0002'; end if;
  if not private.has_permission(o.org_id, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if o.row_version <> p_expected then raise exception 'the record was changed by someone else' using errcode = '40001'; end if;
  if nullif(btrim(coalesce(p_name, '')), '') is null or p_status not in ('Active','Inactive') then raise exception 'invalid office' using errcode = '22023'; end if;
  if p_parent is not null then
    if p_parent = p_id then raise exception 'an office cannot be its own parent' using errcode = '22023'; end if;
    if not exists (select 1 from public.offices x where x.id = p_parent and x.org_id = o.org_id) then raise exception 'unknown office' using errcode = '22023'; end if;
    cur := p_parent;
    for i in 1..20 loop
      select parent_id into cur from public.offices where id = cur;
      exit when cur is null;
      if cur = p_id then raise exception 'an office cannot sit under its own sub-office' using errcode = '22023'; end if;
    end loop;
  end if;
  if p_head is not null and not exists (select 1 from public.memberships m where m.org_id = o.org_id and m.user_id = p_head and m.status = 'active') then raise exception 'unknown officer' using errcode = '22023'; end if;
  begin
    update public.offices set name = left(btrim(p_name), 160), office_type = p_type, description = nullif(left(btrim(coalesce(p_description, '')), 1000), ''),
        parent_id = p_parent, head_user_id = p_head, status = p_status, row_version = row_version + 1, updated_at = now() where id = p_id returning row_version into rv;
  exception when check_violation then raise exception 'invalid office' using errcode = '22023'; end;
  if p_head is not null then
    insert into public.office_members (office_id, org_id, user_id, office_role) values (p_id, o.org_id, p_head, 'Head')
      on conflict (office_id, user_id) do update set office_role = 'Head';
  end if;
  perform private.write_audit(o.org_id, 'office.updated', 'office', p_id::text, jsonb_build_object('name', p_name, 'status', p_status));
  return rv;
end $$;

create or replace function public.set_office_member(p_office uuid, p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.offices;
begin
  select * into o from public.offices where id = p_office;
  if o.id is null or not private.is_active_member(o.org_id) then raise exception 'office not found' using errcode = 'P0002'; end if;
  if not private.has_permission(o.org_id, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.memberships m where m.org_id = o.org_id and m.user_id = p_user and m.status = 'active') then raise exception 'unknown officer' using errcode = '22023'; end if;
  begin
    insert into public.office_members (office_id, org_id, user_id, office_role) values (p_office, o.org_id, p_user, p_role)
      on conflict (office_id, user_id) do update set office_role = excluded.office_role;
  exception when check_violation then raise exception 'invalid office' using errcode = '22023'; end;
  perform private.write_audit(o.org_id, 'office.member_set', 'office', p_office::text, jsonb_build_object('user', p_user, 'role', p_role));
end $$;

create or replace function public.remove_office_member(p_office uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.offices;
begin
  select * into o from public.offices where id = p_office;
  if o.id is null or not private.is_active_member(o.org_id) then raise exception 'office not found' using errcode = 'P0002'; end if;
  if not private.has_permission(o.org_id, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.office_members where office_id = p_office and user_id = p_user;
  if o.head_user_id = p_user then update public.offices set head_user_id = null, row_version = row_version + 1, updated_at = now() where id = p_office; end if;
  perform private.write_audit(o.org_id, 'office.member_removed', 'office', p_office::text, jsonb_build_object('user', p_user));
end $$;

-- ---------------------------------------------------------------------------
-- 3. Executive reports: compiled from the organisation's real records, edited as a draft,
--    approved by someone other than the author, then frozen with a snapshot.
-- ---------------------------------------------------------------------------
create or replace function private.can_read_reports(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_permission(p_org, 'reports.view') or private.has_permission(p_org, 'documents.approve') or private.has_permission(p_org, 'org.manage') or private.has_permission(p_org, 'audit.view');
$$;

create table public.exec_reports (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organisations(id) on delete cascade,
  ref          text not null,
  title        text not null check (char_length(btrim(title)) between 1 and 200),
  period_kind  text not null check (period_kind in ('Monthly','Quarterly','Biannual','Annual','Custom')),
  period_from  date not null,
  period_to    date not null,
  period_label text not null check (char_length(btrim(period_label)) between 1 and 60),
  status       text not null default 'Draft' check (status in ('Draft','Approved','Archived')),
  sections     jsonb not null default '[]'::jsonb check (jsonb_typeof(sections) = 'array' and pg_column_size(sections) < 65536),
  counts       jsonb not null default '{}'::jsonb,
  compiled_at  timestamptz not null default now(),
  created_by   uuid not null references public.profiles(id),
  approved_by  uuid references public.profiles(id),
  approved_at  timestamptz,
  snapshot     jsonb,
  row_version  int not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (org_id, ref),
  check (period_to >= period_from)
);
create index exec_reports_org on public.exec_reports (org_id, period_to desc);

alter table public.exec_reports enable row level security;
revoke all on public.exec_reports from anon, authenticated;
grant select on public.exec_reports to authenticated;
create policy exec_reports_read on public.exec_reports for select to authenticated using (private.is_active_member(org_id) and private.can_read_reports(org_id));

-- An approved report is history: its content and period can never change, only its archive flag.
create or replace function private.freeze_exec_report()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status in ('Approved','Archived') and (new.title, new.sections, new.counts, new.period_from, new.period_to, new.period_label, new.snapshot, new.approved_by, new.approved_at)
       is distinct from (old.title, old.sections, old.counts, old.period_from, old.period_to, old.period_label, old.snapshot, old.approved_by, old.approved_at) then
    raise exception 'an approved report cannot be changed' using errcode = '55000';
  end if;
  return new;
end $$;
create trigger exec_reports_freeze before update on public.exec_reports for each row execute function private.freeze_exec_report();

create or replace function public.compile_exec_report(p_org uuid, p_title text, p_kind text, p_from date, p_to date, p_label text default null)
returns table (report_id uuid, report_ref text)
language plpgsql security definer set search_path = '' as $$
declare rid uuid := gen_random_uuid(); ref text; lbl text; secs jsonb := '[]'::jsonb; cnt jsonb := '{}'::jsonb;
  f timestamptz; t timestamptz;
  c_in int; c_out int; d_new int; k_new int; k_done int; k_over int; a_ok int; a_no int; a_open int; m_held int; dc_new int; dc_done int; dc_over int; l_out int; l_over int; fx_ok int; fx_open int;
begin
  if not private.is_active_member(p_org) or not private.can_read_reports(p_org) or not (private.has_permission(p_org, 'documents.approve') or private.has_permission(p_org, 'org.manage') or private.has_permission(p_org, 'executive.desk')) then
    raise exception 'not allowed' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p_title, '')), '') is null or p_from is null or p_to is null or p_to < p_from or p_kind not in ('Monthly','Quarterly','Biannual','Annual','Custom') then
    raise exception 'invalid report' using errcode = '22023'; end if;
  if p_to - p_from > 800 then raise exception 'invalid report' using errcode = '22023'; end if;
  f := p_from::timestamptz; t := (p_to + 1)::timestamptz;
  lbl := coalesce(nullif(btrim(coalesce(p_label, '')), ''), to_char(p_from, 'DD Mon YYYY') || ' to ' || to_char(p_to, 'DD Mon YYYY'));

  select count(*) filter (where direction = 'incoming'), count(*) filter (where direction = 'outgoing') into c_in, c_out from public.correspondence where org_id = p_org and date_received >= f and date_received < t;
  select count(*) into d_new from public.documents where org_id = p_org and created_at >= f and created_at < t;
  select count(*) into k_new from public.tasks where org_id = p_org and created_at >= f and created_at < t;
  select count(*) into k_done from public.tasks where org_id = p_org and completed_at >= f and completed_at < t;
  select count(*) into k_over from public.tasks where org_id = p_org and not archived and status not in ('Completed','Cancelled') and due_date is not null and due_date < t;
  select count(*) filter (where status = 'Approved'), count(*) filter (where status = 'Rejected'), count(*) filter (where status = 'Pending') into a_ok, a_no, a_open
    from public.approval_requests where org_id = p_org and ((decided_at >= f and decided_at < t) or status = 'Pending');
  select count(*) into m_held from public.meetings where org_id = p_org and status = 'Completed' and meeting_date between p_from and p_to;
  select count(*) filter (where decided_on between p_from and p_to), count(*) filter (where status = 'Completed' and updated_at >= f and updated_at < t),
         count(*) filter (where status in ('Pending','In Progress') and deadline is not null and deadline < p_to + 1) into dc_new, dc_done, dc_over from public.exec_decisions where org_id = p_org;
  select count(*) filter (where status = 'Out'), count(*) filter (where status = 'Out' and expected_return < p_to + 1) into l_out, l_over from public.asset_loans where org_id = p_org;

  cnt := jsonb_build_object('correspondence_in', c_in, 'correspondence_out', c_out, 'documents_created', d_new, 'tasks_created', k_new, 'tasks_completed', k_done, 'tasks_overdue', k_over,
    'approvals_approved', a_ok, 'approvals_rejected', a_no, 'approvals_pending', a_open, 'meetings_held', m_held, 'decisions_recorded', dc_new, 'decisions_completed', dc_done, 'decisions_overdue', dc_over,
    'loans_out', l_out, 'loans_overdue', l_over);
  secs := jsonb_build_array(
    jsonb_build_object('key','highlights','label','Highlights and commentary','body',''),
    jsonb_build_object('key','correspondence','label','Correspondence','body', c_in || ' incoming and ' || c_out || ' outgoing items were registered in the period.'),
    jsonb_build_object('key','documents','label','Documents','body', d_new || ' documents were created in the period.'),
    jsonb_build_object('key','tasks','label','Tasks','body', k_new || ' tasks were created and ' || k_done || ' were completed. ' || k_over || ' open tasks were past their due date at the end of the period.'),
    jsonb_build_object('key','approvals','label','Approvals','body', a_ok || ' approvals were granted and ' || a_no || ' were rejected in the period. ' || a_open || ' requests are still awaiting a decision.'),
    jsonb_build_object('key','meetings','label','Meetings','body', m_held || ' meetings were held and closed with minutes.'),
    jsonb_build_object('key','decisions','label','Executive decisions','body', dc_new || ' decisions were recorded and ' || dc_done || ' were completed. ' || dc_over || ' open decisions were past their deadline at the end of the period.'),
    jsonb_build_object('key','assets','label','Equipment on loan','body', l_out || ' items are currently out on loan, ' || l_over || ' of them past their expected return.'));
  if private.can_view_finance(p_org) then
    select count(*) filter (where status in ('Approved','Paid')), count(*) filter (where status in ('Submitted','Pending Approval')) into fx_ok, fx_open from public.finance_txns where org_id = p_org and txn_date between p_from and p_to;
    cnt := cnt || jsonb_build_object('finance_approved', fx_ok, 'finance_open', fx_open);
    secs := secs || jsonb_build_array(jsonb_build_object('key','finance','label','Finance (counts only)','body', fx_ok || ' transactions were approved or paid and ' || fx_open || ' are awaiting approval. Amounts are held in the finance desk.'));
  end if;
  ref := 'REP/' || private.next_ref(p_org, 'report', null);
  insert into public.exec_reports (id, org_id, ref, title, period_kind, period_from, period_to, period_label, sections, counts, created_by)
  values (rid, p_org, ref, left(btrim(p_title), 200), p_kind, p_from, p_to, left(lbl, 60), secs, cnt, auth.uid());
  perform private.write_audit(p_org, 'report.compiled', 'exec_report', rid::text, jsonb_build_object('ref', ref, 'from', p_from, 'to', p_to));
  return query select rid, ref;
end $$;

create or replace function public.update_exec_report(p_id uuid, p_expected int, p_title text, p_sections jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare r public.exec_reports; rv int;
begin
  select * into r from public.exec_reports where id = p_id;
  if r.id is null or not private.is_active_member(r.org_id) or not private.can_read_reports(r.org_id) then raise exception 'report not found' using errcode = 'P0002'; end if;
  if r.status <> 'Draft' then raise exception 'an approved report cannot be changed' using errcode = '55000'; end if;
  if r.created_by <> auth.uid() and not private.has_permission(r.org_id, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if r.row_version <> p_expected then raise exception 'the record was changed by someone else' using errcode = '40001'; end if;
  if nullif(btrim(coalesce(p_title, '')), '') is null or p_sections is null or jsonb_typeof(p_sections) <> 'array' or jsonb_array_length(p_sections) > 30 then raise exception 'invalid report' using errcode = '22023'; end if;
  update public.exec_reports set title = left(btrim(p_title), 200), sections = p_sections, row_version = row_version + 1, updated_at = now() where id = p_id returning row_version into rv;
  perform private.write_audit(r.org_id, 'report.edited', 'exec_report', p_id::text, jsonb_build_object('ref', r.ref));
  return rv;
end $$;

create or replace function public.approve_exec_report(p_id uuid, p_expected int)
returns int language plpgsql security definer set search_path = '' as $$
declare r public.exec_reports; rv int;
begin
  select * into r from public.exec_reports where id = p_id;
  if r.id is null or not private.is_active_member(r.org_id) or not private.can_read_reports(r.org_id) then raise exception 'report not found' using errcode = 'P0002'; end if;
  if not private.has_permission(r.org_id, 'documents.approve') then raise exception 'not allowed' using errcode = '42501'; end if;
  if r.status <> 'Draft' then raise exception 'this report is not waiting for approval' using errcode = '55000'; end if;
  if r.created_by = auth.uid() then raise exception 'you cannot approve a report you prepared' using errcode = '42501'; end if;
  if r.row_version <> p_expected then raise exception 'the record was changed by someone else' using errcode = '40001'; end if;
  update public.exec_reports set status = 'Approved', approved_by = auth.uid(), approved_at = now(),
      snapshot = jsonb_build_object('compiled_at', r.compiled_at, 'approved_at', now(), 'approved_by', auth.uid(), 'counts', r.counts),
      row_version = row_version + 1, updated_at = now() where id = p_id returning row_version into rv;
  perform private.write_audit(r.org_id, 'report.approved', 'exec_report', p_id::text, jsonb_build_object('ref', r.ref));
  perform private.notify(r.org_id, r.created_by, 'Approvals', 'Your report was approved', r.ref || ': ' || left(r.title, 120), jsonb_build_object('name', 'reports', 'report', r.id));
  return rv;
end $$;

create or replace function public.archive_exec_report(p_id uuid, p_expected int)
returns int language plpgsql security definer set search_path = '' as $$
declare r public.exec_reports; rv int;
begin
  select * into r from public.exec_reports where id = p_id;
  if r.id is null or not private.is_active_member(r.org_id) or not private.can_read_reports(r.org_id) then raise exception 'report not found' using errcode = 'P0002'; end if;
  if not (private.has_permission(r.org_id, 'documents.approve') or private.has_permission(r.org_id, 'org.manage')) then raise exception 'not allowed' using errcode = '42501'; end if;
  if r.status <> 'Approved' then raise exception 'only an approved report can be archived' using errcode = '55000'; end if;
  if r.row_version <> p_expected then raise exception 'the record was changed by someone else' using errcode = '40001'; end if;
  update public.exec_reports set status = 'Archived', row_version = row_version + 1, updated_at = now() where id = p_id returning row_version into rv;
  perform private.write_audit(r.org_id, 'report.archived', 'exec_report', p_id::text, jsonb_build_object('ref', r.ref));
  return rv;
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function
  public.create_office(uuid, text, text, text, text, uuid, uuid), public.update_office(uuid, int, text, text, text, uuid, uuid, text),
  public.set_office_member(uuid, uuid, text), public.remove_office_member(uuid, uuid),
  public.compile_exec_report(uuid, text, text, date, date, text), public.update_exec_report(uuid, int, text, jsonb),
  public.approve_exec_report(uuid, int), public.archive_exec_report(uuid, int) from public, anon;
grant execute on function
  public.create_office(uuid, text, text, text, text, uuid, uuid), public.update_office(uuid, int, text, text, text, uuid, uuid, text),
  public.set_office_member(uuid, uuid, text), public.remove_office_member(uuid, uuid),
  public.compile_exec_report(uuid, text, text, date, date, text), public.update_exec_report(uuid, int, text, jsonb),
  public.approve_exec_report(uuid, int), public.archive_exec_report(uuid, int) to authenticated;
revoke execute on function private.can_read_reports(uuid) from public, anon;
grant execute on function private.can_read_reports(uuid) to authenticated;
revoke execute on function private.freeze_exec_report() from public, anon, authenticated;
