-- Stage 4C: server-backed approvals, time-limited approval delegation, and deadlines.
-- Additive. Same pattern as the earlier stages: clients never write these tables, every change is a
-- permission-checked RPC that writes an audit row, and row-level security decides what can be read.
--
-- How an approval works
--   A request names an ordered chain of ROLES (for example executive). Each step can be decided by an
--   active member who holds that role AND the documents.approve permission, or by someone to whom such a
--   member has delegated that authority for a limited time. Nobody decides their own request. Approving the
--   last step makes the document Approved; rejecting or asking for changes returns it to Draft.
--   The Approved and Circulated document statuses are only ever set here, never by clients.
-- What is deliberately NOT here
--   There is no administrator override: an administrator cannot approve on behalf of a role they do not hold.
--   A delegate cannot delegate again, and a delegation only ever carries the delegator's own role.

create table public.approval_requests (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references public.organisations(id) on delete cascade,
  ref                 text not null,
  document_id         uuid not null references public.documents(id),
  document_version    int not null default 0,
  title               text not null check (char_length(title) between 1 and 300),
  requested_by        uuid not null references public.profiles(id),
  status              text not null default 'Pending' check (status in ('Pending','Approved','Rejected','Changes Requested','Cancelled')),
  current_step        int not null default 0,
  due_at              timestamptz,
  overdue_notified_at timestamptz,
  decided_at          timestamptz,
  row_version         int not null default 1,
  created_at          timestamptz not null default now(),
  unique (org_id, ref)
);
create index approval_requests_org on public.approval_requests (org_id, created_at desc);
create index approval_requests_doc on public.approval_requests (document_id);
create unique index approval_requests_one_pending on public.approval_requests (document_id) where status = 'Pending';

create table public.approval_steps (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organisations(id) on delete cascade,
  request_id   uuid not null references public.approval_requests(id) on delete cascade,
  step_no      int not null,
  role_key     text not null,
  state        text not null default 'Pending' check (state in ('Pending','Approved','Rejected','Changes Requested')),
  decided_by   uuid references public.profiles(id),
  on_behalf_of uuid references public.profiles(id),
  decided_at   timestamptz,
  comment      text check (char_length(comment) <= 2000),
  unique (request_id, step_no)
);

create table public.approval_delegations (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organisations(id) on delete cascade,
  delegator_id uuid not null references public.profiles(id),
  delegate_id  uuid not null references public.profiles(id),
  role_key     text not null,
  starts_at    timestamptz not null default now(),
  expires_at   timestamptz not null,
  reason       text not null default '' check (char_length(reason) <= 500),
  revoked_at   timestamptz,
  revoked_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  check (expires_at > starts_at and expires_at <= starts_at + interval '90 days'),
  check (delegator_id <> delegate_id)
);
create index approval_delegations_delegate on public.approval_delegations (delegate_id) where revoked_at is null;

-- ---------------------------------------------------------------------------
-- Authority: who may decide a step
-- ---------------------------------------------------------------------------
-- Returns the person whose authority p_user would be using: p_user for their own role, the delegator for a
-- live delegation, or null when they have no authority for the role.
create or replace function private.step_authority(p_org uuid, p_role_key text, p_user uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select m.user_id from public.memberships m join public.roles r on r.id = m.role_id
      where m.org_id = p_org and m.user_id = p_user and m.status = 'active' and r.key = p_role_key
        and exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission = 'documents.approve')),
    (select d.delegator_id from public.approval_delegations d
       join public.memberships m on m.org_id = d.org_id and m.user_id = d.delegator_id and m.status = 'active'
       join public.roles r on r.id = m.role_id and r.key = d.role_key
      where d.org_id = p_org and d.delegate_id = p_user and d.role_key = p_role_key
        and d.revoked_at is null and now() >= d.starts_at and now() < d.expires_at
        and exists (select 1 from public.memberships dm where dm.org_id = p_org and dm.user_id = p_user and dm.status = 'active')
        and exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission = 'documents.approve')
      order by d.expires_at desc limit 1));
$$;

create or replace function private.can_view_approval(p_req uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.approval_requests a
     where a.id = p_req and private.is_active_member(a.org_id)
       and (a.requested_by = auth.uid()
            or private.role_has_permission(a.org_id, 'audit.view')
            or exists (select 1 from public.approval_steps s where s.request_id = a.id and private.step_authority(a.org_id, s.role_key, auth.uid()) is not null)));
$$;

alter table public.approval_requests enable row level security;
alter table public.approval_steps enable row level security;
alter table public.approval_delegations enable row level security;
revoke all on public.approval_requests, public.approval_steps, public.approval_delegations from anon, authenticated;
grant select on public.approval_requests, public.approval_steps, public.approval_delegations to authenticated;
create policy approval_requests_read on public.approval_requests for select to authenticated using (private.can_view_approval(id));
create policy approval_steps_read on public.approval_steps for select to authenticated using (private.can_view_approval(request_id));
create policy approval_delegations_read on public.approval_delegations for select to authenticated using (
  private.is_active_member(org_id) and (delegator_id = auth.uid() or delegate_id = auth.uid() or private.role_has_permission(org_id, 'users.manage')));

-- Tell everyone who can decide a step that it is waiting for them.
create or replace function private.notify_step_holders(p_org uuid, p_role_key text, p_title text, p_body text, p_link jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  for u in
    select m.user_id from public.memberships m join public.roles r on r.id = m.role_id
     where m.org_id = p_org and m.status = 'active' and r.key = p_role_key
       and exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission = 'documents.approve')
    union
    select d.delegate_id from public.approval_delegations d
     where d.org_id = p_org and d.role_key = p_role_key and d.revoked_at is null and now() >= d.starts_at and now() < d.expires_at
  loop
    perform private.notify(p_org, u, 'Approvals', p_title, p_body, p_link);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Request, decide, cancel
-- ---------------------------------------------------------------------------
create or replace function public.request_approval(p_doc uuid, p_chain text[] default null, p_due timestamptz default null)
returns table (request_id uuid, ref text)
language plpgsql security definer set search_path = '' as $$
declare d public.documents; chain text[]; k text; i int := 0; rid uuid := gen_random_uuid(); r text; seen text[] := '{}';
begin
  select * into d from public.documents where id = p_doc and deleted_at is null;
  if d.id is null or not private.can_view_doc(p_doc) then raise exception 'document not found' using errcode = 'P0002'; end if;
  if not (d.owner_id = auth.uid() or d.created_by = auth.uid() or private.has_permission(d.org_id, 'documents.route')) then
    raise exception 'not allowed' using errcode = '42501'; end if;
  if d.status <> 'Draft' then raise exception 'only a draft can be sent for approval' using errcode = '55000'; end if;
  if p_due is not null and p_due <= now() then raise exception 'the deadline must be in the future' using errcode = '22023'; end if;
  chain := p_chain;
  if chain is null or cardinality(chain) = 0 then
    -- default: the executive if there is one who can approve, otherwise the owner
    chain := array[(select r2.key from public.roles r2
                     where r2.org_id = d.org_id and r2.key in ('executive','owner','admin')
                       and exists (select 1 from public.role_permissions rp where rp.role_id = r2.id and rp.permission = 'documents.approve')
                       and exists (select 1 from public.memberships m where m.role_id = r2.id and m.status = 'active')
                     order by case r2.key when 'executive' then 1 when 'owner' then 2 else 3 end limit 1)];
    if chain[1] is null then raise exception 'nobody in this organisation can approve documents yet' using errcode = '22023'; end if;
  end if;
  if cardinality(chain) > 5 then raise exception 'an approval chain has at most five steps' using errcode = '22023'; end if;
  foreach k in array chain loop
    if k = any (seen) then raise exception 'a role can appear only once in a chain' using errcode = '22023'; end if;
    seen := seen || k;
    if not exists (select 1 from public.roles r2 join public.role_permissions rp on rp.role_id = r2.id and rp.permission = 'documents.approve'
                    where r2.org_id = d.org_id and r2.key = k)
       or not exists (select 1 from public.memberships m join public.roles r2 on r2.id = m.role_id where m.org_id = d.org_id and r2.key = k and m.status = 'active') then
      raise exception 'nobody holding that role can approve documents' using errcode = '22023'; end if;
  end loop;
  insert into public.approval_requests (id, org_id, ref, document_id, document_version, title, requested_by, due_at, row_version)
  values (rid, d.org_id, private.next_ref(d.org_id, 'apr', d.department_id), d.id, d.current_version, left(d.title, 300), auth.uid(), p_due, 1)
  returning approval_requests.ref into r;
  foreach k in array chain loop
    insert into public.approval_steps (org_id, request_id, step_no, role_key) values (d.org_id, rid, i, k);
    i := i + 1;
  end loop;
  update public.documents set status = 'In Review', row_version = row_version + 1, updated_at = now() where id = d.id;
  perform private.write_audit(d.org_id, 'approval.requested', 'approval', rid::text, jsonb_build_object('ref', r, 'document', d.id, 'chain', chain));
  perform private.notify_step_holders(d.org_id, chain[1], 'Approval waiting for you', d.title, jsonb_build_object('name', 'approvals', 'id', rid));
  return query select rid, r;
end $$;

create or replace function public.decide_approval(p_request uuid, p_expected int, p_decision text, p_comment text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare a public.approval_requests; s public.approval_steps; auth_user uuid; nxt public.approval_steps; rv int; final boolean;
begin
  select * into a from public.approval_requests where id = p_request;
  if a.id is null or not private.can_view_approval(p_request) then raise exception 'approval not found' using errcode = 'P0002'; end if;
  if p_decision not in ('Approved','Rejected','Changes Requested') then raise exception 'invalid decision' using errcode = '22023'; end if;
  if a.status <> 'Pending' then raise exception 'this approval has already been decided' using errcode = '55000'; end if;
  if a.row_version <> p_expected then raise exception 'the approval was changed by someone else' using errcode = '40001'; end if;
  select * into s from public.approval_steps where request_id = a.id and step_no = a.current_step;
  auth_user := private.step_authority(a.org_id, s.role_key, auth.uid());
  if auth_user is null then raise exception 'this step is not yours to decide' using errcode = '42501'; end if;
  if a.requested_by = auth.uid() or a.requested_by = auth_user then raise exception 'you cannot decide your own request' using errcode = '42501'; end if;
  if p_decision <> 'Approved' and char_length(btrim(coalesce(p_comment, ''))) = 0 then
    raise exception 'say why when you reject or ask for changes' using errcode = '22023'; end if;
  update public.approval_steps set state = p_decision, decided_by = auth.uid(), decided_at = now(), comment = nullif(btrim(p_comment), ''),
         on_behalf_of = case when auth_user <> auth.uid() then auth_user end
   where id = s.id;
  select * into nxt from public.approval_steps where request_id = a.id and step_no = a.current_step + 1;
  final := p_decision <> 'Approved' or nxt.id is null;
  update public.approval_requests set
      status = case when final then p_decision else 'Pending' end,
      current_step = case when final then current_step else current_step + 1 end,
      decided_at = case when final then now() end, row_version = row_version + 1
   where id = a.id returning row_version into rv;
  if final then
    update public.documents set status = case when p_decision = 'Approved' then 'Approved' else 'Draft' end, row_version = row_version + 1, updated_at = now() where id = a.document_id;
  else
    perform private.notify_step_holders(a.org_id, nxt.role_key, 'Approval waiting for you', a.title, jsonb_build_object('name', 'approvals', 'id', a.id));
  end if;
  perform private.notify(a.org_id, a.requested_by, 'Approvals',
    case when not final then 'Approval progressed' when p_decision = 'Approved' then 'Approval granted' when p_decision = 'Rejected' then 'Approval rejected' else 'Changes requested' end,
    a.title, jsonb_build_object('name', 'approvals', 'id', a.id));
  perform private.write_audit(a.org_id, 'approval.' || lower(replace(p_decision, ' ', '_')), 'approval', a.id::text,
    jsonb_build_object('step', a.current_step, 'role', s.role_key, 'on_behalf_of', case when auth_user <> auth.uid() then auth_user end, 'final', final));
  return rv;
end $$;

create or replace function public.cancel_approval(p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.approval_requests;
begin
  select * into a from public.approval_requests where id = p_request;
  if a.id is null or not private.can_view_approval(p_request) then raise exception 'approval not found' using errcode = 'P0002'; end if;
  if not (a.requested_by = auth.uid() or private.has_permission(a.org_id, 'org.manage')) then raise exception 'not allowed' using errcode = '42501'; end if;
  if a.status <> 'Pending' then raise exception 'this approval has already been decided' using errcode = '55000'; end if;
  update public.approval_requests set status = 'Cancelled', decided_at = now(), row_version = row_version + 1 where id = a.id;
  update public.documents set status = 'Draft', row_version = row_version + 1, updated_at = now() where id = a.document_id and status = 'In Review';
  perform private.write_audit(a.org_id, 'approval.cancelled', 'approval', a.id::text, '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- Delegation of approval authority
-- ---------------------------------------------------------------------------
create or replace function public.create_approval_delegation(p_org uuid, p_delegate uuid, p_days int, p_reason text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare rk text; did uuid;
begin
  if not private.is_active_member(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  select r.key into rk from public.memberships m join public.roles r on r.id = m.role_id
   where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active'
     and exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission = 'documents.approve');
  if rk is null then raise exception 'only someone who can approve documents can delegate that authority' using errcode = '42501'; end if;
  if p_delegate = auth.uid() then raise exception 'you cannot delegate to yourself' using errcode = '22023'; end if;
  if not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_delegate and m.status = 'active') then
    raise exception 'that person is not an active member of this organisation' using errcode = '22023'; end if;
  if p_days is null or p_days < 1 or p_days > 90 then raise exception 'a delegation lasts between 1 and 90 days' using errcode = '22023'; end if;
  insert into public.approval_delegations (org_id, delegator_id, delegate_id, role_key, expires_at, reason)
  values (p_org, auth.uid(), p_delegate, rk, now() + make_interval(days => p_days), coalesce(left(btrim(p_reason), 500), '')) returning id into did;
  perform private.write_audit(p_org, 'approval.delegated', 'delegation', did::text, jsonb_build_object('delegate', p_delegate, 'role', rk, 'days', p_days));
  perform private.notify(p_org, p_delegate, 'Approvals', 'You have been given approval authority', 'For ' || p_days || ' day' || case when p_days = 1 then '' else 's' end || ', in the ' || rk || ' role.', jsonb_build_object('name', 'approvals'));
  return did;
end $$;

create or replace function public.revoke_approval_delegation(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.approval_delegations;
begin
  select * into d from public.approval_delegations where id = p_id;
  if d.id is null or not private.is_active_member(d.org_id) then raise exception 'delegation not found' using errcode = 'P0002'; end if;
  if not (d.delegator_id = auth.uid() or private.has_permission(d.org_id, 'users.manage')) then raise exception 'not allowed' using errcode = '42501'; end if;
  if d.revoked_at is not null then return; end if;
  update public.approval_delegations set revoked_at = now(), revoked_by = auth.uid() where id = p_id;
  perform private.write_audit(d.org_id, 'approval.delegation_revoked', 'delegation', p_id::text, '{}'::jsonb);
  perform private.notify(d.org_id, d.delegate_id, 'Approvals', 'An approval delegation was withdrawn', 'Your temporary approval authority has ended.', jsonb_build_object('name', 'approvals'));
end $$;

-- ---------------------------------------------------------------------------
-- Deadlines: an overdue approval reminds whoever must decide it, and the requester, once.
-- ---------------------------------------------------------------------------
create or replace function private.notify_overdue_approvals()
returns int language plpgsql security definer set search_path = '' as $$
declare a record; n int := 0; rk text;
begin
  for a in select * from public.approval_requests where status = 'Pending' and due_at is not null and due_at <= now() and overdue_notified_at is null loop
    select s.role_key into rk from public.approval_steps s where s.request_id = a.id and s.step_no = a.current_step;
    perform private.notify_step_holders(a.org_id, rk, 'Approval overdue', a.title, jsonb_build_object('name', 'approvals', 'id', a.id));
    perform private.notify(a.org_id, a.requested_by, 'Deadlines', 'Your approval request is overdue', a.title, jsonb_build_object('name', 'approvals', 'id', a.id));
    update public.approval_requests set overdue_notified_at = now() where id = a.id;
    n := n + 1;
  end loop;
  return n;
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    if not exists (select 1 from cron.job where jobname = 'notify-overdue-approvals') then
      perform cron.schedule('notify-overdue-approvals', '41 * * * *', 'select private.notify_overdue_approvals()');
    end if;
  end if;
end $$;

-- Which approval roles the caller can act for right now: their own, and any covered by a live delegation.
-- Read-only, for the interface to show "waiting for you". The decision itself is always re-checked in decide_approval.
create or replace function public.my_approval_roles(p_org uuid)
returns table (role_key text, on_behalf_of uuid) language sql stable security definer set search_path = '' as $$
  select distinct on (r.key) r.key, private.step_authority(p_org, r.key, auth.uid()) from (
    select ro.key from public.roles ro where ro.org_id = p_org
  ) r
  where private.is_active_member(p_org) and private.step_authority(p_org, r.key, auth.uid()) is not null
  order by r.key, private.step_authority(p_org, r.key, auth.uid()) <> auth.uid();
$$;


-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function
  public.request_approval(uuid, text[], timestamptz), public.decide_approval(uuid, int, text, text), public.cancel_approval(uuid),
  public.create_approval_delegation(uuid, uuid, int, text), public.revoke_approval_delegation(uuid), public.my_approval_roles(uuid)
  from public, anon;
grant execute on function
  public.request_approval(uuid, text[], timestamptz), public.decide_approval(uuid, int, text, text), public.cancel_approval(uuid),
  public.create_approval_delegation(uuid, uuid, int, text), public.revoke_approval_delegation(uuid), public.my_approval_roles(uuid)
  to authenticated;
revoke execute on function private.step_authority(uuid, text, uuid), private.can_view_approval(uuid),
  private.notify_step_holders(uuid, text, text, text, jsonb), private.notify_overdue_approvals() from public, anon;
grant execute on function private.step_authority(uuid, text, uuid), private.can_view_approval(uuid) to authenticated;
