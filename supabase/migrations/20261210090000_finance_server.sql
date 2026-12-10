-- Stage 6B: finance on the server (transactions, budgets, vendors, invoices).
-- Read: finance.view. Record and manage: finance.manage. Approve: documents.approve (wrapped in
-- private.can_approve_payments so it can later become a dedicated permission).
-- Four-eyes rules enforced here, not in the browser: nobody approves a transaction they recorded,
-- and nobody marks paid what they approved. Clients have select-only access; all changes go through RPCs.

create or replace function private.can_approve_payments(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_permission(p_org, 'documents.approve');
$$;
create or replace function private.can_manage_finance(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_permission(p_org, 'finance.manage');
$$;
create or replace function private.can_view_finance(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_permission(p_org, 'finance.view') or private.has_permission(p_org, 'finance.manage');
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.budget_lines (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  year        int  not null check (year between 2000 and 2200),
  department_id uuid references public.departments(id) on delete set null,
  category    text not null check (char_length(btrim(category)) between 1 and 120),
  allocated   numeric(18,2) not null check (allocated >= 0),
  created_by  uuid references public.profiles(id),
  row_version int not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index budget_lines_unique on public.budget_lines (org_id, year, coalesce(department_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(category));

create table public.vendors (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organisations(id) on delete cascade,
  name           text not null check (char_length(btrim(name)) between 1 and 200),
  contact_person text check (char_length(contact_person) <= 200),
  email          text check (char_length(email) <= 254),
  phone          text check (char_length(phone) <= 60),
  address        text check (char_length(address) <= 500),
  category       text not null default 'General' check (char_length(category) <= 120),
  status         text not null default 'Active' check (status in ('Active','Inactive')),
  notes          text check (char_length(notes) <= 2000),
  created_by     uuid references public.profiles(id),
  row_version    int not null default 1,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index vendors_name_unique on public.vendors (org_id, lower(btrim(name)));

create table public.finance_txns (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organisations(id) on delete cascade,
  ref            text not null,
  kind           text not null check (kind in ('income','expenditure')),
  txn_date       date not null,
  party          text not null check (char_length(btrim(party)) between 1 and 200),
  description    text not null check (char_length(btrim(description)) between 1 and 1000),
  amount         numeric(18,2) not null check (amount > 0),
  currency       text not null check (currency ~ '^[A-Z]{3}$'),
  department_id  uuid references public.departments(id) on delete set null,
  category       text not null check (char_length(btrim(category)) between 1 and 120),
  budget_id      uuid references public.budget_lines(id) on delete set null,
  payment_method text check (char_length(payment_method) <= 60),
  status         text not null default 'Pending Approval'
                   check (status in ('Draft','Submitted','Pending Approval','Approved','Rejected','Paid','Cancelled')),
  requested_by   uuid not null references public.profiles(id),
  approved_by    uuid references public.profiles(id),
  paid_by        uuid references public.profiles(id),
  decision_note  text check (char_length(decision_note) <= 1000),
  notes          text check (char_length(notes) <= 2000),
  row_version    int not null default 1,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (org_id, ref)
);
create index finance_txns_org on public.finance_txns (org_id, txn_date desc);
create index finance_txns_budget on public.finance_txns (budget_id) where budget_id is not null;

create table public.invoices (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organisations(id) on delete cascade,
  ref           text not null,
  vendor_id     uuid references public.vendors(id) on delete set null,
  invoice_date  date not null,
  due_date      date,
  amount        numeric(18,2) not null check (amount > 0),
  currency      text not null check (currency ~ '^[A-Z]{3}$'),
  status        text not null default 'Received'
                  check (status in ('Received','Under Review','Approved','Partially Paid','Paid','Disputed','Cancelled')),
  expense_id    uuid references public.finance_txns(id) on delete set null,
  registered_by uuid not null references public.profiles(id),
  approved_by   uuid references public.profiles(id),
  paid_by       uuid references public.profiles(id),
  row_version   int not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (org_id, ref),
  check (due_date is null or due_date >= invoice_date)
);
create index invoices_org on public.invoices (org_id, invoice_date desc);

do $$
declare t text;
begin
  foreach t in array array['budget_lines','vendors','finance_txns','invoices'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.is_active_member(org_id) and private.can_view_finance(org_id))', t || '_read', t);
  end loop;
end $$;

-- Tell everyone who holds a permission (except the person acting; private.notify skips self).
create or replace function private.notify_permission_holders(p_org uuid, p_permission text, p_category text, p_title text, p_body text, p_link jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in
    select distinct m.user_id
      from public.memberships m
      join public.role_permissions rp on rp.role_id = m.role_id
     where m.org_id = p_org and m.status = 'active' and rp.permission = p_permission
  loop
    perform private.notify(p_org, r.user_id, p_category, p_title, p_body, p_link);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Transactions
-- ---------------------------------------------------------------------------
create or replace function public.record_finance_txn(
  p_org uuid, p_kind text, p_date date, p_party text, p_description text, p_amount numeric,
  p_department uuid default null, p_category text default 'General', p_budget uuid default null,
  p_method text default null, p_notes text default null)
returns table (txn_id uuid, txn_ref text)
language plpgsql security definer set search_path = '' as $$
declare tid uuid := gen_random_uuid(); ref text; cur text; st text; b public.budget_lines;
begin
  if not private.is_active_member(p_org) or not private.can_manage_finance(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_kind not in ('income','expenditure') then raise exception 'invalid transaction' using errcode = '22023'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid amount' using errcode = '22023'; end if;
  if nullif(btrim(coalesce(p_party, '')), '') is null or nullif(btrim(coalesce(p_description, '')), '') is null then
    raise exception 'invalid transaction' using errcode = '22023'; end if;
  if p_department is not null and not exists (select 1 from public.departments d where d.id = p_department and d.org_id = p_org) then
    raise exception 'unknown department' using errcode = '22023'; end if;
  if p_budget is not null then
    select * into b from public.budget_lines x where x.id = p_budget and x.org_id = p_org;
    if b.id is null then raise exception 'unknown budget line' using errcode = '22023'; end if;
    if p_kind <> 'expenditure' then raise exception 'only expenditure is charged to a budget' using errcode = '22023'; end if;
  end if;
  select o.currency into cur from public.organisations o where o.id = p_org;
  st := case when p_kind = 'income' then 'Pending Approval' else 'Submitted' end;
  ref := case when p_kind = 'income' then 'INC/' else 'EXP/' end || private.next_ref(p_org, case when p_kind = 'income' then 'income' else 'expenditure' end, p_department);
  insert into public.finance_txns (id, org_id, ref, kind, txn_date, party, description, amount, currency, department_id, category, budget_id,
                                   payment_method, status, requested_by, notes)
  values (tid, p_org, ref, p_kind, coalesce(p_date, current_date), left(btrim(p_party), 200), left(btrim(p_description), 1000), round(p_amount, 2),
          coalesce(cur, 'USD'), p_department, left(coalesce(nullif(btrim(p_category), ''), 'General'), 120), p_budget,
          nullif(left(btrim(coalesce(p_method, '')), 60), ''), st, auth.uid(), nullif(left(btrim(coalesce(p_notes, '')), 2000), ''));
  perform private.write_audit(p_org, 'finance.recorded', 'finance_txn', tid::text, jsonb_build_object('ref', ref, 'kind', p_kind, 'amount', round(p_amount, 2)));
  perform private.notify_permission_holders(p_org, 'documents.approve', 'Approvals',
    case when p_kind = 'income' then 'Income awaiting approval' else 'Expense awaiting approval' end,
    ref || ': ' || left(btrim(p_description), 120), jsonb_build_object('name', 'finance', 'txn', tid));
  return query select tid, ref;
end $$;

create or replace function public.set_finance_status(p_id uuid, p_expected int, p_status text, p_note text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare t public.finance_txns; rv int; b public.budget_lines; used numeric;
begin
  select * into t from public.finance_txns where id = p_id;
  if t.id is null or not private.is_active_member(t.org_id) or not private.can_view_finance(t.org_id) then raise exception 'transaction not found' using errcode = 'P0002'; end if;
  if t.row_version <> p_expected then raise exception 'the record was changed by someone else' using errcode = '40001'; end if;
  if p_status not in ('Approved','Rejected','Paid','Cancelled') then raise exception 'invalid transaction' using errcode = '22023'; end if;

  if p_status in ('Approved','Rejected') then
    if not private.can_approve_payments(t.org_id) then raise exception 'not allowed' using errcode = '42501'; end if;
    if t.status not in ('Submitted','Pending Approval') then raise exception 'this transaction is not waiting for a decision' using errcode = '55000'; end if;
    if t.requested_by = auth.uid() then raise exception 'you cannot decide a transaction you recorded' using errcode = '42501'; end if;
    if p_status = 'Rejected' and (p_note is null or char_length(btrim(p_note)) = 0) then raise exception 'give a reason when rejecting' using errcode = '22023'; end if;
    if p_status = 'Approved' and t.kind = 'expenditure' and t.budget_id is not null then
      select * into b from public.budget_lines x where x.id = t.budget_id for update;
      select coalesce(sum(f.amount), 0) into used from public.finance_txns f
       where f.budget_id = t.budget_id and f.kind = 'expenditure' and f.status in ('Approved','Paid') and f.id <> t.id;
      if used + t.amount > b.allocated then raise exception 'this would exceed the budget line' using errcode = '53400'; end if;
    end if;
    update public.finance_txns set status = p_status, approved_by = auth.uid(), decision_note = nullif(left(btrim(coalesce(p_note, '')), 1000), ''),
        row_version = row_version + 1, updated_at = now() where id = p_id returning row_version into rv;
    perform private.notify(t.org_id, t.requested_by, 'Approvals', case when p_status = 'Approved' then 'Your transaction was approved' else 'Your transaction was rejected' end,
      t.ref || ': ' || left(t.description, 120), jsonb_build_object('name', 'finance', 'txn', t.id));
  elsif p_status = 'Paid' then
    if not private.can_manage_finance(t.org_id) then raise exception 'not allowed' using errcode = '42501'; end if;
    if t.status <> 'Approved' then raise exception 'only an approved transaction can be marked paid' using errcode = '55000'; end if;
    if t.approved_by = auth.uid() then raise exception 'you cannot mark paid what you approved' using errcode = '42501'; end if;
    update public.finance_txns set status = 'Paid', paid_by = auth.uid(), row_version = row_version + 1, updated_at = now() where id = p_id returning row_version into rv;
  else
    if not private.can_manage_finance(t.org_id) then raise exception 'not allowed' using errcode = '42501'; end if;
    if t.status not in ('Draft','Submitted','Pending Approval','Approved') then raise exception 'this transaction can no longer be cancelled' using errcode = '55000'; end if;
    update public.finance_txns set status = 'Cancelled', row_version = row_version + 1, updated_at = now() where id = p_id returning row_version into rv;
  end if;
  perform private.write_audit(t.org_id, 'finance.' || lower(p_status), 'finance_txn', p_id::text, jsonb_build_object('ref', t.ref, 'amount', t.amount));
  return rv;
end $$;

-- ---------------------------------------------------------------------------
-- Budgets and vendors
-- ---------------------------------------------------------------------------
create or replace function public.create_budget_line(p_org uuid, p_year int, p_department uuid, p_category text, p_allocated numeric)
returns uuid language plpgsql security definer set search_path = '' as $$
declare bid uuid := gen_random_uuid();
begin
  if not private.is_active_member(p_org) or not private.can_manage_finance(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_allocated is null or p_allocated < 0 or nullif(btrim(coalesce(p_category, '')), '') is null or p_year is null then raise exception 'invalid budget' using errcode = '22023'; end if;
  if p_department is not null and not exists (select 1 from public.departments d where d.id = p_department and d.org_id = p_org) then raise exception 'unknown department' using errcode = '22023'; end if;
  begin
    insert into public.budget_lines (id, org_id, year, department_id, category, allocated, created_by)
    values (bid, p_org, p_year, p_department, left(btrim(p_category), 120), round(p_allocated, 2), auth.uid());
  exception when unique_violation then raise exception 'that budget line already exists' using errcode = '23505';
  end;
  perform private.write_audit(p_org, 'finance.budget_created', 'budget_line', bid::text, jsonb_build_object('category', p_category, 'allocated', round(p_allocated, 2)));
  return bid;
end $$;

create or replace function public.create_vendor(
  p_org uuid, p_name text, p_contact text default null, p_email text default null, p_phone text default null,
  p_address text default null, p_category text default 'General', p_notes text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare vid uuid := gen_random_uuid();
begin
  if not private.is_active_member(p_org) or not private.can_manage_finance(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p_name, '')), '') is null then raise exception 'invalid vendor' using errcode = '22023'; end if;
  begin
    insert into public.vendors (id, org_id, name, contact_person, email, phone, address, category, notes, created_by)
    values (vid, p_org, left(btrim(p_name), 200), nullif(left(btrim(coalesce(p_contact, '')), 200), ''), nullif(left(btrim(coalesce(p_email, '')), 254), ''),
            nullif(left(btrim(coalesce(p_phone, '')), 60), ''), nullif(left(btrim(coalesce(p_address, '')), 500), ''),
            left(coalesce(nullif(btrim(p_category), ''), 'General'), 120), nullif(left(btrim(coalesce(p_notes, '')), 2000), ''), auth.uid());
  exception when unique_violation then raise exception 'that vendor already exists' using errcode = '23505';
  end;
  perform private.write_audit(p_org, 'finance.vendor_added', 'vendor', vid::text, jsonb_build_object('name', p_name));
  return vid;
end $$;

create or replace function public.update_vendor(
  p_id uuid, p_expected int, p_name text, p_contact text, p_email text, p_phone text, p_address text, p_category text, p_status text, p_notes text)
returns int language plpgsql security definer set search_path = '' as $$
declare v public.vendors; rv int;
begin
  select * into v from public.vendors where id = p_id;
  if v.id is null or not private.is_active_member(v.org_id) or not private.can_view_finance(v.org_id) then raise exception 'vendor not found' using errcode = 'P0002'; end if;
  if not private.can_manage_finance(v.org_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v.row_version <> p_expected then raise exception 'the record was changed by someone else' using errcode = '40001'; end if;
  if nullif(btrim(coalesce(p_name, '')), '') is null or p_status not in ('Active','Inactive') then raise exception 'invalid vendor' using errcode = '22023'; end if;
  begin
    update public.vendors set name = left(btrim(p_name), 200), contact_person = nullif(left(btrim(coalesce(p_contact, '')), 200), ''),
        email = nullif(left(btrim(coalesce(p_email, '')), 254), ''), phone = nullif(left(btrim(coalesce(p_phone, '')), 60), ''),
        address = nullif(left(btrim(coalesce(p_address, '')), 500), ''), category = left(coalesce(nullif(btrim(p_category), ''), 'General'), 120),
        status = p_status, notes = nullif(left(btrim(coalesce(p_notes, '')), 2000), ''), row_version = row_version + 1, updated_at = now()
     where id = p_id returning row_version into rv;
  exception when unique_violation then raise exception 'that vendor already exists' using errcode = '23505';
  end;
  perform private.write_audit(v.org_id, 'finance.vendor_updated', 'vendor', p_id::text, jsonb_build_object('name', p_name, 'status', p_status));
  return rv;
end $$;

-- ---------------------------------------------------------------------------
-- Invoices
-- ---------------------------------------------------------------------------
create or replace function public.register_invoice(
  p_org uuid, p_vendor uuid, p_date date, p_due date, p_amount numeric, p_expense uuid default null)
returns table (invoice_id uuid, invoice_ref text)
language plpgsql security definer set search_path = '' as $$
declare iid uuid := gen_random_uuid(); ref text; cur text;
begin
  if not private.is_active_member(p_org) or not private.can_manage_finance(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid amount' using errcode = '22023'; end if;
  if p_vendor is not null and not exists (select 1 from public.vendors v where v.id = p_vendor and v.org_id = p_org) then raise exception 'unknown vendor' using errcode = '22023'; end if;
  if p_expense is not null and not exists (select 1 from public.finance_txns f where f.id = p_expense and f.org_id = p_org and f.kind = 'expenditure') then raise exception 'unknown expense' using errcode = '22023'; end if;
  if p_due is not null and p_due < coalesce(p_date, current_date) then raise exception 'the due date cannot be before the invoice date' using errcode = '22023'; end if;
  select o.currency into cur from public.organisations o where o.id = p_org;
  ref := 'INV/' || private.next_ref(p_org, 'invoice', null);
  insert into public.invoices (id, org_id, ref, vendor_id, invoice_date, due_date, amount, currency, expense_id, registered_by)
  values (iid, p_org, ref, p_vendor, coalesce(p_date, current_date), p_due, round(p_amount, 2), coalesce(cur, 'USD'), p_expense, auth.uid());
  perform private.write_audit(p_org, 'finance.invoice_registered', 'invoice', iid::text, jsonb_build_object('ref', ref, 'amount', round(p_amount, 2)));
  return query select iid, ref;
end $$;

create or replace function public.set_invoice_status(p_id uuid, p_expected int, p_status text)
returns int language plpgsql security definer set search_path = '' as $$
declare i public.invoices; rv int; ok boolean;
begin
  select * into i from public.invoices where id = p_id;
  if i.id is null or not private.is_active_member(i.org_id) or not private.can_view_finance(i.org_id) then raise exception 'invoice not found' using errcode = 'P0002'; end if;
  if i.row_version <> p_expected then raise exception 'the record was changed by someone else' using errcode = '40001'; end if;
  ok := case i.status
    when 'Received'       then p_status in ('Under Review','Approved','Disputed','Cancelled')
    when 'Under Review'   then p_status in ('Approved','Disputed','Cancelled')
    when 'Approved'       then p_status in ('Partially Paid','Paid','Disputed','Cancelled')
    when 'Partially Paid' then p_status in ('Paid','Disputed')
    when 'Disputed'       then p_status in ('Under Review','Cancelled')
    else false end;
  if not ok then raise exception 'that step does not apply to this invoice' using errcode = '55000'; end if;
  if p_status = 'Approved' then
    if not private.can_approve_payments(i.org_id) then raise exception 'not allowed' using errcode = '42501'; end if;
    if i.registered_by = auth.uid() then raise exception 'you cannot approve an invoice you registered' using errcode = '42501'; end if;
    update public.invoices set status = p_status, approved_by = auth.uid(), row_version = row_version + 1, updated_at = now() where id = p_id returning row_version into rv;
  elsif p_status in ('Partially Paid','Paid') then
    if not private.can_manage_finance(i.org_id) then raise exception 'not allowed' using errcode = '42501'; end if;
    if i.approved_by = auth.uid() then raise exception 'you cannot pay an invoice you approved' using errcode = '42501'; end if;
    update public.invoices set status = p_status, paid_by = auth.uid(), row_version = row_version + 1, updated_at = now() where id = p_id returning row_version into rv;
  else
    if not private.can_manage_finance(i.org_id) then raise exception 'not allowed' using errcode = '42501'; end if;
    update public.invoices set status = p_status, row_version = row_version + 1, updated_at = now() where id = p_id returning row_version into rv;
  end if;
  perform private.write_audit(i.org_id, 'finance.invoice_' || lower(replace(p_status, ' ', '_')), 'invoice', p_id::text, jsonb_build_object('ref', i.ref));
  return rv;
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function
  public.record_finance_txn(uuid, text, date, text, text, numeric, uuid, text, uuid, text, text),
  public.set_finance_status(uuid, int, text, text),
  public.create_budget_line(uuid, int, uuid, text, numeric),
  public.create_vendor(uuid, text, text, text, text, text, text, text),
  public.update_vendor(uuid, int, text, text, text, text, text, text, text, text),
  public.register_invoice(uuid, uuid, date, date, numeric, uuid),
  public.set_invoice_status(uuid, int, text)
  from public, anon;
grant execute on function
  public.record_finance_txn(uuid, text, date, text, text, numeric, uuid, text, uuid, text, text),
  public.set_finance_status(uuid, int, text, text),
  public.create_budget_line(uuid, int, uuid, text, numeric),
  public.create_vendor(uuid, text, text, text, text, text, text, text),
  public.update_vendor(uuid, int, text, text, text, text, text, text, text, text),
  public.register_invoice(uuid, uuid, date, date, numeric, uuid),
  public.set_invoice_status(uuid, int, text)
  to authenticated;
revoke execute on function private.can_approve_payments(uuid), private.can_manage_finance(uuid), private.can_view_finance(uuid) from public, anon;
grant execute on function private.can_approve_payments(uuid), private.can_manage_finance(uuid), private.can_view_finance(uuid) to authenticated;
revoke execute on function private.notify_permission_holders(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
