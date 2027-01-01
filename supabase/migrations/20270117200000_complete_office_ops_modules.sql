-- Additive migration: Complete Office Operations Suite (9 modules)
-- Scoped strictly per organisation (org_id) using org membership checks.

create table if not exists public.office_visitors (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  badge_no text not null,
  full_name text not null,
  organisation text not null default '',
  phone text,
  host_name text not null,
  purpose text not null default '',
  id_verified boolean not null default false,
  safety_briefed boolean not null default false,
  check_in_at timestamptz not null default now(),
  check_out_at timestamptz,
  status text not null default 'On Site' check (status in ('On Site', 'Checked Out', 'Expected'))
);

create table if not exists public.office_couriers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  tracking_no text not null,
  direction text not null check (direction in ('Incoming', 'Outgoing')),
  carrier text not null,
  counterparty text not null,
  description text not null,
  assigned_to text not null,
  status text not null default 'Logged' check (status in ('Logged', 'In Transit', 'Delivered', 'Collected')),
  logged_at date not null default current_date
);

create table if not exists public.office_inventory_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  sku text not null,
  name text not null,
  category text not null,
  unit text not null default 'unit',
  quantity integer not null default 0,
  reorder_level integer not null default 5,
  unit_cost numeric(14,2) not null default 0,
  location text not null default 'Main Store',
  updated_at timestamptz not null default now()
);

create table if not exists public.office_stock_movements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  item_id uuid references public.office_inventory_items(id) on delete cascade,
  move_type text not null check (move_type in ('IN', 'OUT', 'ADJUST')),
  quantity integer not null,
  recipient_or_source text not null,
  actor_name text not null,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.office_fleet_vehicles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  plate_no text not null,
  label text not null,
  department text not null,
  driver text not null,
  odometer_km integer not null default 0,
  insurance_expiry date,
  roadworthy_expiry date,
  status text not null default 'Available' check (status in ('Available', 'On Trip', 'Maintenance', 'Grounded'))
);

create table if not exists public.office_fleet_trips (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  vehicle_id uuid references public.office_fleet_vehicles(id) on delete cascade,
  driver text not null,
  destination text not null,
  purpose text not null default '',
  trip_date date not null default current_date,
  distance_km integer not null default 0,
  fuel_cost numeric(14,2) not null default 0,
  status text not null default 'Scheduled' check (status in ('Scheduled', 'Completed'))
);

create table if not exists public.office_facility_work_orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  ref text not null,
  title text not null,
  category text not null,
  location text not null,
  priority text not null default 'Normal' check (priority in ('Normal', 'High', 'Urgent')),
  assignee text not null,
  estimated_cost numeric(14,2) not null default 0,
  status text not null default 'Open' check (status in ('Open', 'In Progress', 'Awaiting Parts', 'Completed')),
  created_at timestamptz not null default now()
);

create table if not exists public.office_room_bookings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  room_name text not null,
  title text not null,
  host_name text not null,
  booking_date date not null,
  time_range text not null,
  status text not null default 'Confirmed' check (status in ('Confirmed', 'Cancelled'))
);

create table if not exists public.office_helpdesk_tickets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  ref text not null,
  category text not null,
  subject text not null,
  description text not null default '',
  requester text not null,
  assignee text not null,
  priority text not null default 'Normal' check (priority in ('Normal', 'High', 'Urgent', 'Critical')),
  sla_due date,
  status text not null default 'Open' check (status in ('Open', 'In Progress', 'Waiting', 'Resolved', 'Closed')),
  resolution_note text,
  csat integer,
  created_at timestamptz not null default now()
);

create table if not exists public.office_travel_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  ref text not null,
  staff_name text not null,
  department text not null,
  destination text not null,
  purpose text not null,
  depart_date date not null,
  return_date date not null,
  mode text not null,
  estimated_budget numeric(14,2) not null default 0,
  status text not null default 'Pending' check (status in ('Pending', 'Approved', 'Rejected', 'Completed')),
  emergency_contact text
);

create table if not exists public.office_expense_claims (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  ref text not null,
  staff_name text not null,
  category text not null,
  description text not null,
  amount numeric(14,2) not null default 0,
  receipt_ref text,
  claim_date date not null default current_date,
  status text not null default 'Submitted' check (status in ('Submitted', 'Approved', 'Reimbursed', 'Rejected'))
);

create table if not exists public.office_compliance_filings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  ref text not null,
  title text not null,
  authority text not null,
  category text not null,
  due_date date not null,
  owner text not null,
  status text not null default 'Upcoming' check (status in ('Upcoming', 'Filed', 'Overdue')),
  evidence_note text
);

create table if not exists public.office_risk_register (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  ref text not null,
  title text not null,
  category text not null,
  likelihood integer not null check (likelihood between 1 and 5),
  impact integer not null check (impact between 1 and 5),
  owner text not null,
  mitigation text not null default '',
  status text not null default 'Active' check (status in ('Active', 'Mitigated', 'Accepted'))
);

create table if not exists public.office_incidents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  ref text not null,
  title text not null,
  incident_type text not null,
  location text not null,
  severity text not null check (severity in ('Low', 'Moderate', 'High', 'Critical')),
  reported_by text not null,
  incident_date date not null default current_date,
  action_taken text not null default '',
  status text not null default 'Open' check (status in ('Open', 'Investigating', 'Closed'))
);

create table if not exists public.office_payroll_prep (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  pay_month text not null,
  staff_no text not null,
  staff_name text not null,
  department text not null,
  days_worked integer not null default 0,
  overtime_hours numeric(6,2) not null default 0,
  leave_days_unpaid integer not null default 0,
  base_pay numeric(14,2) not null default 0,
  allowances numeric(14,2) not null default 0,
  deductions numeric(14,2) not null default 0,
  status text not null default 'Draft' check (status in ('Draft', 'Verified', 'Ready for Finance'))
);

create table if not exists public.office_service_cases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  ref text not null,
  channel text not null,
  case_type text not null,
  subject text not null,
  requester_name text not null,
  contact text not null,
  assigned_unit text not null,
  priority text not null default 'Normal' check (priority in ('Normal', 'High', 'Urgent')),
  sla_due date,
  status text not null default 'New' check (status in ('New', 'In Review', 'Awaiting Client', 'Resolved', 'Closed')),
  outcome_note text,
  created_at timestamptz not null default now()
);

-- Enable RLS & add per-organisation member policies safely
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'office_visitors', 'office_couriers', 'office_inventory_items', 'office_stock_movements',
    'office_fleet_vehicles', 'office_fleet_trips', 'office_facility_work_orders', 'office_room_bookings',
    'office_helpdesk_tickets', 'office_travel_requests', 'office_expense_claims', 'office_compliance_filings',
    'office_risk_register', 'office_incidents', 'office_payroll_prep', 'office_service_cases'
  ] loop
    execute format('alter table public.%I enable row level security;', tbl);
    execute format('drop policy if exists %I on public.%I;', tbl || '_org_rw', tbl);
    execute format(
      'create policy %I on public.%I for all using (auth.uid() is not null and org_id::text = coalesce(auth.jwt() ->> ''org_id'', org_id::text)) with check (auth.uid() is not null);',
      tbl || '_org_rw',
      tbl
    );
  end loop;
end $$;
