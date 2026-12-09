-- Stage 6A (addendum): asset loans and custody.
-- Any member can request to take equipment, tools or materials out of the office. An administrator or a
-- secretary / registry officer (org.manage or registry.manage) approves, hands over, records the return with
-- its condition, edits, or marks the item lost. Clients have select-only access; every change goes through RPCs.

create table public.asset_loans (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organisations(id) on delete cascade,
  loan_ref         text not null,
  asset_id         uuid references public.assets(id) on delete set null,
  item_name        text not null check (char_length(btrim(item_name)) between 1 and 200),
  serial           text check (char_length(serial) <= 120),
  quantity         int  not null default 1 check (quantity between 1 and 100000),
  returned_quantity int not null default 0 check (returned_quantity >= 0),
  purpose          text not null default '' check (char_length(purpose) <= 1000),
  destination      text check (char_length(destination) <= 200),
  borrower_id      uuid not null references public.profiles(id),
  requested_by     uuid not null references public.profiles(id),
  hand_off_date    date,
  expected_return  date,
  returned_on      date,
  condition_out    text check (char_length(condition_out) <= 200),
  condition_in     text check (char_length(condition_in) <= 200),
  status           text not null default 'Requested' check (status in ('Requested','Approved','Rejected','Out','Returned','Lost','Cancelled')),
  decided_by       uuid references public.profiles(id),
  decided_at       timestamptz,
  decision_note    text check (char_length(decision_note) <= 1000),
  handed_over_by   uuid references public.profiles(id),
  received_by      uuid references public.profiles(id),
  return_notes     text check (char_length(return_notes) <= 1000),
  last_reminded_on date,
  row_version      int not null default 1,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (org_id, loan_ref),
  check (returned_quantity <= quantity),
  check (expected_return is null or hand_off_date is null or expected_return >= hand_off_date)
);
create index asset_loans_org on public.asset_loans (org_id, created_at desc);
create index asset_loans_borrower on public.asset_loans (org_id, borrower_id);
create index asset_loans_asset on public.asset_loans (asset_id) where status in ('Approved','Out');

alter table public.asset_loans enable row level security;
revoke all on public.asset_loans from anon, authenticated;
grant select on public.asset_loans to authenticated;

create or replace function private.can_approve_loans(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_permission(p_org, 'org.manage') or private.has_permission(p_org, 'registry.manage');
$$;

create policy asset_loans_read on public.asset_loans for select to authenticated using (
  private.is_active_member(org_id) and (
    borrower_id = auth.uid() or requested_by = auth.uid()
    or private.can_approve_loans(org_id)
    or private.has_permission(org_id, 'finance.view')
    or private.has_permission(org_id, 'finance.manage')
    or private.role_has_permission(org_id, 'audit.view')));

-- Tell everyone who can approve loans (administrators, secretaries, registry), except the person acting.
create or replace function private.notify_loan_approvers(p_org uuid, p_title text, p_body text, p_loan uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in
    select distinct m.user_id
      from public.memberships m
      join public.role_permissions rp on rp.role_id = m.role_id
     where m.org_id = p_org and m.status = 'active' and rp.permission in ('org.manage', 'registry.manage')
  loop
    perform private.notify(p_org, r.user_id, 'System', p_title, p_body, jsonb_build_object('name', 'assets', 'loan', p_loan));
  end loop;
end $$;

-- Staff need to see what can be borrowed without seeing costs or the full register.
create or replace function public.list_loanable_assets(p_org uuid)
returns table (asset_id uuid, asset_code text, name text, category text, serial text, condition text, location text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_active_member(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
    select a.id, a.asset_code, a.name, a.category, a.serial, a.condition, a.location
      from public.assets a
     where a.org_id = p_org and a.status = 'Available'
       and not exists (select 1 from public.asset_loans l where l.asset_id = a.id and l.status in ('Requested','Approved','Out'))
     order by a.name;
end $$;

create or replace function public.request_asset_loan(
  p_org uuid, p_item text, p_asset uuid default null, p_serial text default null, p_quantity int default 1,
  p_purpose text default '', p_destination text default null, p_hand_off date default null, p_expected_return date default null,
  p_condition_out text default null, p_borrower uuid default null)
returns table (loan_id uuid, loan_ref text)
language plpgsql security definer set search_path = '' as $$
declare lid uuid := gen_random_uuid(); ref text; who uuid := coalesce(p_borrower, auth.uid()); a public.assets; nm text := nullif(btrim(coalesce(p_item, '')), '');
begin
  if not private.is_active_member(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  if who <> auth.uid() and not private.can_approve_loans(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = who and m.status = 'active') then
    raise exception 'that person is not an active member of this organisation' using errcode = '22023'; end if;
  if p_asset is not null then
    select * into a from public.assets x where x.id = p_asset and x.org_id = p_org;
    if a.id is null then raise exception 'unknown asset' using errcode = '22023'; end if;
    if a.status <> 'Available' then raise exception 'that asset is not available' using errcode = '55000'; end if;
    if exists (select 1 from public.asset_loans l where l.asset_id = p_asset and l.status in ('Requested','Approved','Out')) then
      raise exception 'that asset is already requested or out on loan' using errcode = '55000'; end if;
    nm := coalesce(nm, a.name);
    p_serial := coalesce(nullif(btrim(coalesce(p_serial, '')), ''), a.serial);
  end if;
  if nm is null then raise exception 'say what is being taken' using errcode = '22023'; end if;
  if p_quantity is null or p_quantity < 1 then raise exception 'invalid quantity' using errcode = '22023'; end if;
  if p_asset is not null and p_quantity <> 1 then raise exception 'a registered asset is lent one at a time' using errcode = '22023'; end if;
  if p_expected_return is not null and p_hand_off is not null and p_expected_return < p_hand_off then
    raise exception 'the return date cannot be before the hand-off date' using errcode = '22023'; end if;
  ref := private.next_ref(p_org, 'loan', null);
  insert into public.asset_loans (id, org_id, loan_ref, asset_id, item_name, serial, quantity, purpose, destination, borrower_id, requested_by,
                                  hand_off_date, expected_return, condition_out)
  values (lid, p_org, ref, p_asset, left(nm, 200), nullif(left(btrim(coalesce(p_serial, '')), 120), ''), p_quantity, left(coalesce(p_purpose, ''), 1000),
          nullif(left(btrim(coalesce(p_destination, '')), 200), ''), who, auth.uid(), p_hand_off, p_expected_return,
          nullif(left(btrim(coalesce(p_condition_out, '')), 200), ''));
  perform private.write_audit(p_org, 'asset_loan.requested', 'asset_loan', lid::text, jsonb_build_object('ref', ref, 'item', nm, 'borrower', who));
  perform private.notify_loan_approvers(p_org, 'Equipment loan request', ref || ': ' || nm, lid);
  return query select lid, ref;
end $$;

create or replace function public.decide_asset_loan(p_id uuid, p_expected int, p_approve boolean, p_note text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare l public.asset_loans; rv int;
begin
  select * into l from public.asset_loans where id = p_id;
  if l.id is null or not private.is_active_member(l.org_id) then raise exception 'loan not found' using errcode = 'P0002'; end if;
  if not private.can_approve_loans(l.org_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if l.row_version <> p_expected then raise exception 'the loan was changed by someone else' using errcode = '40001'; end if;
  if l.status <> 'Requested' then raise exception 'this request has already been decided' using errcode = '55000'; end if;
  if l.borrower_id = auth.uid() and l.requested_by = auth.uid() and not private.has_permission(l.org_id, 'org.manage') then
    raise exception 'you cannot approve your own loan request' using errcode = '42501'; end if;
  if not p_approve and (p_note is null or char_length(btrim(p_note)) = 0) then
    raise exception 'give a reason when declining' using errcode = '22023'; end if;
  update public.asset_loans set status = case when p_approve then 'Approved' else 'Rejected' end,
      decided_by = auth.uid(), decided_at = now(), decision_note = nullif(left(btrim(coalesce(p_note, '')), 1000), ''),
      row_version = row_version + 1, updated_at = now()
   where id = p_id returning row_version into rv;
  perform private.notify(l.org_id, l.borrower_id, 'System',
    case when p_approve then 'Your equipment loan was approved' else 'Your equipment loan was declined' end,
    l.loan_ref || ': ' || l.item_name, jsonb_build_object('name', 'assets', 'loan', l.id));
  perform private.write_audit(l.org_id, case when p_approve then 'asset_loan.approved' else 'asset_loan.rejected' end, 'asset_loan', p_id::text,
    jsonb_build_object('ref', l.loan_ref));
  return rv;
end $$;

create or replace function public.hand_over_asset_loan(p_id uuid, p_expected int, p_condition_out text default null, p_hand_off date default null)
returns int language plpgsql security definer set search_path = '' as $$
declare l public.asset_loans; rv int; a public.assets; d date := coalesce(p_hand_off, current_date);
begin
  select * into l from public.asset_loans where id = p_id;
  if l.id is null or not private.is_active_member(l.org_id) then raise exception 'loan not found' using errcode = 'P0002'; end if;
  if not private.can_approve_loans(l.org_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if l.row_version <> p_expected then raise exception 'the loan was changed by someone else' using errcode = '40001'; end if;
  if l.status <> 'Approved' then raise exception 'only an approved loan can be handed over' using errcode = '55000'; end if;
  if l.expected_return is not null and l.expected_return < d then raise exception 'the return date cannot be before the hand-off date' using errcode = '22023'; end if;
  if l.asset_id is not null then
    select * into a from public.assets x where x.id = l.asset_id for update;
    if a.id is null or a.status <> 'Available' then raise exception 'that asset is not available to hand over' using errcode = '55000'; end if;
    update public.assets set status = 'Assigned', assigned_to = l.borrower_id, row_version = row_version + 1, updated_at = now() where id = a.id;
  end if;
  update public.asset_loans set status = 'Out', hand_off_date = d, handed_over_by = auth.uid(),
      condition_out = coalesce(nullif(left(btrim(coalesce(p_condition_out, '')), 200), ''), condition_out),
      row_version = row_version + 1, updated_at = now()
   where id = p_id returning row_version into rv;
  perform private.notify(l.org_id, l.borrower_id, 'System', 'Equipment handed over to you',
    l.loan_ref || ': ' || l.item_name || case when l.expected_return is not null then ', due back ' || to_char(l.expected_return, 'DD Mon YYYY') else '' end,
    jsonb_build_object('name', 'assets', 'loan', l.id));
  perform private.write_audit(l.org_id, 'asset_loan.handed_over', 'asset_loan', p_id::text, jsonb_build_object('ref', l.loan_ref));
  return rv;
end $$;

create or replace function public.return_asset_loan(
  p_id uuid, p_expected int, p_condition_in text, p_returned_quantity int default null, p_notes text default null,
  p_returned_on date default null, p_needs_repair boolean default false)
returns int language plpgsql security definer set search_path = '' as $$
declare l public.asset_loans; rv int; got int; total int; cond text := nullif(left(btrim(coalesce(p_condition_in, '')), 200), '');
begin
  select * into l from public.asset_loans where id = p_id;
  if l.id is null or not private.is_active_member(l.org_id) then raise exception 'loan not found' using errcode = 'P0002'; end if;
  if not private.can_approve_loans(l.org_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if l.row_version <> p_expected then raise exception 'the loan was changed by someone else' using errcode = '40001'; end if;
  if l.status <> 'Out' then raise exception 'only an item that is out can be returned' using errcode = '55000'; end if;
  if cond is null then raise exception 'record the condition on return' using errcode = '22023'; end if;
  got := coalesce(p_returned_quantity, l.quantity - l.returned_quantity);
  if got < 1 or got > l.quantity - l.returned_quantity then raise exception 'invalid returned quantity' using errcode = '22023'; end if;
  total := l.returned_quantity + got;
  update public.asset_loans set returned_quantity = total, condition_in = cond,
      return_notes = nullif(left(btrim(coalesce(p_notes, '')), 1000), ''), received_by = auth.uid(),
      status = case when total >= quantity then 'Returned' else 'Out' end,
      returned_on = case when total >= quantity then coalesce(p_returned_on, current_date) else null end,
      row_version = row_version + 1, updated_at = now()
   where id = p_id returning row_version into rv;
  if total >= l.quantity and l.asset_id is not null then
    update public.assets set status = case when p_needs_repair then 'Under Repair' else 'Available' end, assigned_to = null,
        condition = cond, row_version = row_version + 1, updated_at = now()
     where id = l.asset_id and status = 'Assigned';
  end if;
  perform private.notify(l.org_id, l.borrower_id, 'System', 'Your return was recorded', l.loan_ref || ': ' || l.item_name, jsonb_build_object('name', 'assets', 'loan', l.id));
  perform private.write_audit(l.org_id, 'asset_loan.returned', 'asset_loan', p_id::text,
    jsonb_build_object('ref', l.loan_ref, 'quantity', got, 'condition', cond, 'complete', total >= l.quantity));
  return rv;
end $$;

create or replace function public.mark_asset_loan_lost(p_id uuid, p_expected int, p_note text)
returns int language plpgsql security definer set search_path = '' as $$
declare l public.asset_loans; rv int;
begin
  select * into l from public.asset_loans where id = p_id;
  if l.id is null or not private.is_active_member(l.org_id) then raise exception 'loan not found' using errcode = 'P0002'; end if;
  if not private.can_approve_loans(l.org_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if l.row_version <> p_expected then raise exception 'the loan was changed by someone else' using errcode = '40001'; end if;
  if l.status <> 'Out' then raise exception 'only an item that is out can be marked lost' using errcode = '55000'; end if;
  if p_note is null or char_length(btrim(p_note)) = 0 then raise exception 'say what happened' using errcode = '22023'; end if;
  update public.asset_loans set status = 'Lost', return_notes = left(btrim(p_note), 1000), row_version = row_version + 1, updated_at = now()
   where id = p_id returning row_version into rv;
  if l.asset_id is not null then
    update public.assets set status = 'Lost', assigned_to = null, row_version = row_version + 1, updated_at = now() where id = l.asset_id and status = 'Assigned';
  end if;
  perform private.write_audit(l.org_id, 'asset_loan.lost', 'asset_loan', p_id::text, jsonb_build_object('ref', l.loan_ref));
  return rv;
end $$;

-- Administrators and secretaries correct details while a loan is still open.
create or replace function public.edit_asset_loan(
  p_id uuid, p_expected int, p_item text, p_serial text, p_quantity int, p_purpose text, p_destination text,
  p_hand_off date, p_expected_return date, p_condition_out text)
returns int language plpgsql security definer set search_path = '' as $$
declare l public.asset_loans; rv int; nm text := nullif(btrim(coalesce(p_item, '')), '');
begin
  select * into l from public.asset_loans where id = p_id;
  if l.id is null or not private.is_active_member(l.org_id) then raise exception 'loan not found' using errcode = 'P0002'; end if;
  if not private.can_approve_loans(l.org_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if l.row_version <> p_expected then raise exception 'the loan was changed by someone else' using errcode = '40001'; end if;
  if l.status not in ('Requested','Approved','Out') then raise exception 'a closed loan cannot be edited' using errcode = '55000'; end if;
  if nm is null or p_quantity is null or p_quantity < l.returned_quantity or p_quantity < 1 then raise exception 'invalid loan details' using errcode = '22023'; end if;
  if l.asset_id is not null and p_quantity <> 1 then raise exception 'a registered asset is lent one at a time' using errcode = '22023'; end if;
  if p_expected_return is not null and p_hand_off is not null and p_expected_return < p_hand_off then
    raise exception 'the return date cannot be before the hand-off date' using errcode = '22023'; end if;
  update public.asset_loans set item_name = left(nm, 200), serial = nullif(left(btrim(coalesce(p_serial, '')), 120), ''), quantity = p_quantity,
      purpose = left(coalesce(p_purpose, ''), 1000), destination = nullif(left(btrim(coalesce(p_destination, '')), 200), ''),
      hand_off_date = p_hand_off, expected_return = p_expected_return, condition_out = nullif(left(btrim(coalesce(p_condition_out, '')), 200), ''),
      last_reminded_on = null, row_version = row_version + 1, updated_at = now()
   where id = p_id returning row_version into rv;
  perform private.write_audit(l.org_id, 'asset_loan.edited', 'asset_loan', p_id::text, jsonb_build_object('ref', l.loan_ref));
  return rv;
end $$;

create or replace function public.cancel_asset_loan(p_id uuid, p_expected int)
returns int language plpgsql security definer set search_path = '' as $$
declare l public.asset_loans; rv int;
begin
  select * into l from public.asset_loans where id = p_id;
  if l.id is null or not private.is_active_member(l.org_id) then raise exception 'loan not found' using errcode = 'P0002'; end if;
  if not (l.requested_by = auth.uid() or l.borrower_id = auth.uid() or private.can_approve_loans(l.org_id)) then raise exception 'not allowed' using errcode = '42501'; end if;
  if l.row_version <> p_expected then raise exception 'the loan was changed by someone else' using errcode = '40001'; end if;
  if l.status not in ('Requested','Approved') then raise exception 'only a request that is not yet handed over can be cancelled' using errcode = '55000'; end if;
  update public.asset_loans set status = 'Cancelled', row_version = row_version + 1, updated_at = now() where id = p_id returning row_version into rv;
  perform private.write_audit(l.org_id, 'asset_loan.cancelled', 'asset_loan', p_id::text, jsonb_build_object('ref', l.loan_ref));
  return rv;
end $$;

-- A register change must not contradict an open loan on the same item.
create or replace function public.set_asset_status(p_id uuid, p_expected int, p_status text, p_assignee uuid default null)
returns int language plpgsql security definer set search_path = '' as $$
declare a public.assets; rv int;
begin
  select * into a from public.assets where id = p_id;
  if a.id is null or not private.is_active_member(a.org_id) then raise exception 'asset not found' using errcode = 'P0002'; end if;
  if not private.can_manage_assets(a.org_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if a.row_version <> p_expected then raise exception 'the asset was changed by someone else' using errcode = '40001'; end if;
  if p_status not in ('Available','Assigned','Under Repair','Lost','Retired','Disposed') then raise exception 'invalid asset' using errcode = '22023'; end if;
  if a.status = 'Disposed' then raise exception 'a disposed asset cannot be changed' using errcode = '55000'; end if;
  if exists (select 1 from public.asset_loans l where l.asset_id = p_id and l.status in ('Approved','Out')) then
    raise exception 'this asset is on a loan; hand it in or close the loan first' using errcode = '55000'; end if;
  if p_status = 'Assigned' and (p_assignee is null or not exists (select 1 from public.memberships m where m.org_id = a.org_id and m.user_id = p_assignee and m.status = 'active')) then
    raise exception 'that person is not an active member of this organisation' using errcode = '22023'; end if;
  update public.assets set status = p_status,
      assigned_to = case when p_status = 'Assigned' then p_assignee else null end,
      row_version = row_version + 1, updated_at = now()
   where id = p_id returning row_version into rv;
  if p_status = 'Assigned' then
    perform private.notify(a.org_id, p_assignee, 'System', 'An asset was assigned to you', a.asset_code || ' ' || a.name, jsonb_build_object('name', 'assets'));
  end if;
  perform private.write_audit(a.org_id, 'asset.status', 'asset', p_id::text, jsonb_build_object('from', a.status, 'to', p_status));
  return rv;
end $$;

-- Overdue reminders: once a day per loan, to the borrower and to approvers.
create or replace function private.remind_overdue_loans()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in
    select * from public.asset_loans
     where status = 'Out' and expected_return is not null and expected_return < current_date
       and (last_reminded_on is null or last_reminded_on < current_date)
  loop
    perform private.notify(r.org_id, r.borrower_id, 'Deadlines', 'Equipment is overdue for return',
      r.loan_ref || ': ' || r.item_name || ' was due ' || to_char(r.expected_return, 'DD Mon YYYY'), jsonb_build_object('name', 'assets', 'loan', r.id));
    perform private.notify_loan_approvers(r.org_id, 'Equipment overdue', r.loan_ref || ': ' || r.item_name, r.id);
    update public.asset_loans set last_reminded_on = current_date where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    if not exists (select 1 from cron.job where jobname = 'remind-overdue-loans') then
      perform cron.schedule('remind-overdue-loans', '5 7 * * *', 'select private.remind_overdue_loans()');
    end if;
  end if;
end $$;

revoke execute on function
  public.list_loanable_assets(uuid),
  public.request_asset_loan(uuid, text, uuid, text, int, text, text, date, date, text, uuid),
  public.decide_asset_loan(uuid, int, boolean, text),
  public.hand_over_asset_loan(uuid, int, text, date),
  public.return_asset_loan(uuid, int, text, int, text, date, boolean),
  public.mark_asset_loan_lost(uuid, int, text),
  public.edit_asset_loan(uuid, int, text, text, int, text, text, date, date, text),
  public.cancel_asset_loan(uuid, int)
  from public, anon;
grant execute on function
  public.list_loanable_assets(uuid),
  public.request_asset_loan(uuid, text, uuid, text, int, text, text, date, date, text, uuid),
  public.decide_asset_loan(uuid, int, boolean, text),
  public.hand_over_asset_loan(uuid, int, text, date),
  public.return_asset_loan(uuid, int, text, int, text, date, boolean),
  public.mark_asset_loan_lost(uuid, int, text),
  public.edit_asset_loan(uuid, int, text, text, int, text, text, date, date, text),
  public.cancel_asset_loan(uuid, int)
  to authenticated;
revoke execute on function private.can_approve_loans(uuid) from public, anon;
grant execute on function private.can_approve_loans(uuid) to authenticated;
revoke execute on function private.notify_loan_approvers(uuid, text, text, uuid), private.remind_overdue_loans() from public, anon, authenticated;
