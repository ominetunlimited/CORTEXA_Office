-- Additive migration: Enterprise Operational Modules
-- Contracts, Project Management, Procurement & Vendors, Human Resources Administration.
-- Strictly additive: does not alter or drop any existing table or policy.
-- Note: Sensitive HR payroll amounts are intentionally NOT stored on the server here.

create table if not exists public.contracts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  ref text not null,
  title text not null,
  kind text not null default 'Service Agreement',
  counterparty text not null,
  department_name text not null default '',
  owner_id uuid references auth.users(id),
  currency text not null default 'NGN',
  value numeric(16,2) not null default 0,
  start_date date not null,
  end_date date not null,
  auto_renew boolean not null default false,
  notice_days int not null default 30,
  status text not null default 'Draft' check (status in ('Draft','In Review','Active','Expiring Soon','Renewed','Expired','Terminated')),
  summary text not null default '',
  obligations jsonb not null default '[]'::jsonb,
  linked_doc_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  code text not null,
  title text not null,
  department_name text not null default '',
  manager_id uuid references auth.users(id),
  start_date date not null,
  end_date date not null,
  currency text not null default 'NGN',
  budget numeric(16,2) not null default 0,
  spent numeric(16,2) not null default 0,
  progress int not null default 0 check (progress between 0 and 100),
  health text not null default 'On Track' check (health in ('On Track','At Risk','Delayed','Completed','On Hold')),
  objective text not null default '',
  milestones jsonb not null default '[]'::jsonb,
  risks jsonb not null default '[]'::jsonb,
  linked_doc_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.procurement_vendors (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  name text not null,
  category text not null default '',
  contact_name text not null default '',
  email text not null default '',
  phone text,
  tax_id text,
  rating numeric(2,1) not null default 4.0 check (rating between 0 and 5),
  status text not null default 'Under Review' check (status in ('Approved','Under Review','Preferred','Suspended')),
  created_at timestamptz not null default now()
);

create table if not exists public.procurement_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  ref text not null,
  title text not null,
  department_name text not null default '',
  requested_by uuid references auth.users(id),
  currency text not null default 'NGN',
  estimated_amount numeric(16,2) not null default 0,
  needed_by date,
  justification text not null default '',
  status text not null default 'Draft' check (status in ('Draft','Submitted','Approved','RFQ Issued','Ordered','Received','Rejected')),
  po_number text,
  grn_number text,
  quotes jsonb not null default '[]'::jsonb,
  linked_doc_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.hr_leave_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  user_id uuid references auth.users(id),
  employee_name text not null,
  department_name text not null default '',
  leave_type text not null,
  start_date date not null,
  end_date date not null,
  days int not null default 1 check (days > 0),
  relief_officer text,
  reason text not null default '',
  status text not null default 'Pending' check (status in ('Pending','Approved','Declined','Cancelled')),
  decided_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.hr_job_openings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  code text not null,
  title text not null,
  department_name text not null default '',
  employment_type text not null default 'Full-time',
  openings int not null default 1 check (openings > 0),
  closing_date date,
  stage text not null default 'Draft' check (stage in ('Draft','Open','Shortlisting','Interviewing','Offer','Filled','Closed')),
  created_at timestamptz not null default now()
);

create table if not exists public.hr_appraisals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  employee_name text not null,
  department_name text not null default '',
  period text not null,
  reviewer_id uuid references auth.users(id),
  score numeric(2,1) not null default 3.0 check (score between 1 and 5),
  summary text not null default '',
  status text not null default 'Self-review' check (status in ('Self-review','Manager review','Completed')),
  created_at timestamptz not null default now()
);

create table if not exists public.hr_training_records (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  title text not null,
  provider text not null default '',
  employee_name text not null,
  training_date date,
  hours numeric(5,1) not null default 0,
  certificate_ref text,
  status text not null default 'Planned' check (status in ('Planned','In Progress','Completed')),
  created_at timestamptz not null default now()
);

-- Enable Row Level Security (members scoped to their own organisation)
alter table public.contracts enable row level security;
alter table public.projects enable row level security;
alter table public.procurement_vendors enable row level security;
alter table public.procurement_requests enable row level security;
alter table public.hr_leave_requests enable row level security;
alter table public.hr_job_openings enable row level security;
alter table public.hr_appraisals enable row level security;
alter table public.hr_training_records enable row level security;

drop policy if exists contracts_org_all on public.contracts;
create policy contracts_org_all on public.contracts
  for all to authenticated using (private.is_org_member(org_id)) with check (private.is_org_member(org_id));

drop policy if exists projects_org_all on public.projects;
create policy projects_org_all on public.projects
  for all to authenticated using (private.is_org_member(org_id)) with check (private.is_org_member(org_id));

drop policy if exists proc_vendors_org_all on public.procurement_vendors;
create policy proc_vendors_org_all on public.procurement_vendors
  for all to authenticated using (private.is_org_member(org_id)) with check (private.is_org_member(org_id));

drop policy if exists proc_requests_org_all on public.procurement_requests;
create policy proc_requests_org_all on public.procurement_requests
  for all to authenticated using (private.is_org_member(org_id)) with check (private.is_org_member(org_id));

drop policy if exists hr_leave_org_all on public.hr_leave_requests;
create policy hr_leave_org_all on public.hr_leave_requests
  for all to authenticated using (private.is_org_member(org_id)) with check (private.is_org_member(org_id));

drop policy if exists hr_jobs_org_all on public.hr_job_openings;
create policy hr_jobs_org_all on public.hr_job_openings
  for all to authenticated using (private.is_org_member(org_id)) with check (private.is_org_member(org_id));

drop policy if exists hr_appraisals_org_all on public.hr_appraisals;
create policy hr_appraisals_org_all on public.hr_appraisals
  for all to authenticated using (private.is_org_member(org_id)) with check (private.is_org_member(org_id));

drop policy if exists hr_trainings_org_all on public.hr_training_records;
create policy hr_trainings_org_all on public.hr_training_records
  for all to authenticated using (private.is_org_member(org_id)) with check (private.is_org_member(org_id));
