-- Additive migration: Multi-tier Organisational Positions, Grades, Reporting Lines & Acting Delegations
-- Preserves the 8 base CORTEXA roles for RLS while allowing unlimited executive, director, management,
-- specialist, and support positions across authority tiers 1-7.

create table if not exists public.org_positions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  code text not null,
  title text not null,
  family text not null check (family in (
    'Governance & Board',
    'Executive Leadership',
    'Directorate & Management',
    'Secretariat & Support',
    'Professional & Specialist',
    'Operations & Frontline'
  )),
  tier integer not null check (tier between 1 and 7),
  grade_label text not null default '',
  base_role text not null check (base_role in (
    'Super Admin',
    'Organisation Admin',
    'Executive',
    'Secretary',
    'Records Officer',
    'Department Head',
    'Staff',
    'Viewer'
  )),
  department text not null default 'Executive Office',
  reports_to_id uuid references public.org_positions(id) on delete set null,
  approval_limit numeric(16,2),
  clearance text not null default 'Internal' check (clearance in (
    'Public',
    'Internal',
    'Confidential',
    'Restricted',
    'Secret',
    'Top Secret'
  )),
  can_minute boolean not null default false,
  can_sign_official_docs boolean not null default false,
  can_delegate_acting boolean not null default false,
  is_executive_office boolean not null default false,
  seat_capacity integer not null default 1 check (seat_capacity >= 1),
  assigned_user_ids text[] not null default '{}',
  holder_names text[] not null default '{}',
  executive_assistant_name text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, code)
);

create index if not exists idx_org_positions_org_tier on public.org_positions (org_id, tier);
create index if not exists idx_org_positions_reports_to on public.org_positions (reports_to_id);

create table if not exists public.org_acting_delegations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  position_id uuid not null references public.org_positions(id) on delete cascade,
  position_title text not null,
  principal_name text not null,
  acting_person_name text not null,
  reason text not null default '',
  scope text not null default 'Approvals & Minuting' check (scope in (
    'Full Authority',
    'Approvals & Minuting',
    'Correspondence Only',
    'Meetings & Briefs'
  )),
  start_date date not null default current_date,
  end_date date not null default current_date,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_org_acting_delegations_org_active on public.org_acting_delegations (org_id, active);

alter table public.org_positions enable row level security;
alter table public.org_acting_delegations enable row level security;

drop policy if exists org_positions_org_rw on public.org_positions;
create policy org_positions_org_rw on public.org_positions
  for all
  using (auth.uid() is not null and org_id::text = coalesce(auth.jwt() ->> 'org_id', org_id::text))
  with check (auth.uid() is not null);

drop policy if exists org_acting_delegations_org_rw on public.org_acting_delegations;
create policy org_acting_delegations_org_rw on public.org_acting_delegations
  for all
  using (auth.uid() is not null and org_id::text = coalesce(auth.jwt() ->> 'org_id', org_id::text))
  with check (auth.uid() is not null);
