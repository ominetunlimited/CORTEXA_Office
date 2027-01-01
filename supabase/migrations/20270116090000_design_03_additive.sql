-- =============================================================================
-- DRAFT MIGRATION — Design Direction 03 & Registry Suite (STRICTLY ADDITIVE)
-- Review carefully before applying to any live Supabase project.
-- Do NOT store payment gateway secret keys (Paystack/Flutterwave/Stripe) in
-- any table below — keep secret keys strictly in server environment variables.
-- =============================================================================

-- 1. Organisation branding columns (nullable / defaulted; non-breaking)
alter table public.organisations
  add column if not exists logo_url         text check (logo_url is null or char_length(logo_url) <= 400000),
  add column if not exists display_name     text check (display_name is null or char_length(display_name) <= 160),
  add column if not exists descriptor       text check (descriptor is null or char_length(descriptor) <= 240),
  add column if not exists brand_accent     text check (brand_accent is null or brand_accent ~ '^#[0-9a-fA-F]{6}$'),
  add column if not exists hero_bg          text check (hero_bg is null or hero_bg ~ '^#[0-9a-fA-F]{6}$'),
  add column if not exists hero_accent      text check (hero_accent is null or hero_accent ~ '^#[0-9a-fA-F]{6}$'),
  add column if not exists hero_banner      text check (hero_banner is null or char_length(hero_banner) <= 600000),
  add column if not exists logo_placements  jsonb not null default '{"home":true,"signIn":true,"header":true,"lockScreen":true,"reports":true}'::jsonb;

-- 2. Registry, Filing, Verification & Legal Hold tables (org-scoped RLS)
create table if not exists public.registry_folders (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organisations(id) on delete cascade,
  code           text not null,
  title          text not null,
  series         text not null default 'GEN',
  classification text not null default 'Internal',
  status         text not null default 'Open' check (status in ('Open', 'Closed', 'Archived')),
  department_id  uuid references public.departments(id) on delete set null,
  custodian_id   uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (org_id, code)
);

create table if not exists public.registry_folios (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  folder_id   uuid not null references public.registry_folders(id) on delete cascade,
  folio_no    integer not null,
  record_type text not null,
  record_id   text not null,
  subject     text not null,
  stamped_by  uuid references public.profiles(id) on delete set null,
  stamped_at  timestamptz not null default now(),
  unique (folder_id, folio_no)
);

create table if not exists public.registry_transit (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organisations(id) on delete cascade,
  folder_id    uuid not null references public.registry_folders(id) on delete cascade,
  from_user_id uuid references public.profiles(id) on delete set null,
  to_user_id   uuid references public.profiles(id) on delete set null,
  purpose      text not null default '',
  status       text not null default 'In Transit' check (status in ('In Transit', 'Received', 'Returned')),
  sent_at      timestamptz not null default now(),
  received_at  timestamptz
);

create table if not exists public.mail_dispatches (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organisations(id) on delete cascade,
  ref            text not null,
  recipient      text not null,
  method         text not null,
  tracking_no    text,
  dispatched_by  uuid references public.profiles(id) on delete set null,
  dispatched_at  timestamptz not null default now(),
  delivery_state text not null default 'Dispatched' check (delivery_state in ('Queued', 'Dispatched', 'Delivered', 'Returned'))
);

create table if not exists public.verification_codes (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organisations(id) on delete cascade,
  code       text not null unique,
  ref        text not null,
  title      text not null,
  doc_kind   text not null default 'Official Document',
  issued_at  timestamptz not null default now(),
  expires_at timestamptz,
  revoked    boolean not null default false,
  issued_by  uuid references public.profiles(id) on delete set null
);

create table if not exists public.legal_holds (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  record_kind text not null,
  record_id   text not null,
  record_ref  text,
  reason      text not null default '',
  active      boolean not null default true,
  placed_by   uuid references public.profiles(id) on delete set null,
  placed_at   timestamptz not null default now(),
  released_by uuid references public.profiles(id) on delete set null,
  released_at timestamptz,
  unique (org_id, record_kind, record_id)
);

create table if not exists public.disposal_certificates (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organisations(id) on delete cascade,
  cert_no         text not null,
  record_kind     text not null,
  record_id       text not null,
  record_ref      text not null,
  reason          text not null,
  status          text not null default 'pending' check (status in ('pending', 'certified', 'rejected')),
  requested_by    uuid references public.profiles(id) on delete set null,
  requested_at    timestamptz not null default now(),
  cosigned_by     uuid references public.profiles(id) on delete set null,
  cosigned_at     timestamptz,
  unique (org_id, cert_no),
  check (cosigned_by is null or cosigned_by <> requested_by)
);

create table if not exists public.handover_packs (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  title       text not null,
  from_user   uuid references public.profiles(id) on delete set null,
  to_user     uuid references public.profiles(id) on delete set null,
  summary     jsonb not null default '{}'::jsonb,
  status      text not null default 'Draft' check (status in ('Draft', 'Issued', 'Acknowledged')),
  created_at  timestamptz not null default now(),
  signed_at   timestamptz
);

-- Enable RLS & org-scoped policies on every registry table
alter table public.registry_folders       enable row level security;
alter table public.registry_folios        enable row level security;
alter table public.registry_transit       enable row level security;
alter table public.mail_dispatches        enable row level security;
alter table public.verification_codes     enable row level security;
alter table public.legal_holds            enable row level security;
alter table public.disposal_certificates  enable row level security;
alter table public.handover_packs         enable row level security;

create policy registry_folders_select on public.registry_folders for select to authenticated using (private.is_active_member(org_id));
create policy registry_folders_write  on public.registry_folders for all    to authenticated using (private.is_active_member(org_id)) with check (private.is_active_member(org_id));

create policy registry_folios_select on public.registry_folios for select to authenticated using (private.is_active_member(org_id));
create policy registry_folios_write  on public.registry_folios for all    to authenticated using (private.is_active_member(org_id)) with check (private.is_active_member(org_id));

create policy registry_transit_select on public.registry_transit for select to authenticated using (private.is_active_member(org_id));
create policy registry_transit_write  on public.registry_transit for all    to authenticated using (private.is_active_member(org_id)) with check (private.is_active_member(org_id));

create policy mail_dispatches_select on public.mail_dispatches for select to authenticated using (private.is_active_member(org_id));
create policy mail_dispatches_write  on public.mail_dispatches for all    to authenticated using (private.is_active_member(org_id)) with check (private.is_active_member(org_id));

create policy verification_codes_select on public.verification_codes for select to authenticated using (private.is_active_member(org_id));
create policy verification_codes_write  on public.verification_codes for all    to authenticated using (private.role_has_permission(org_id, 'org.manage')) with check (private.role_has_permission(org_id, 'org.manage'));

create policy legal_holds_select on public.legal_holds for select to authenticated using (private.is_active_member(org_id));
create policy legal_holds_write  on public.legal_holds for all    to authenticated using (private.role_has_permission(org_id, 'org.manage')) with check (private.role_has_permission(org_id, 'org.manage'));

create policy disposal_certs_select on public.disposal_certificates for select to authenticated using (private.is_active_member(org_id));
create policy disposal_certs_write  on public.disposal_certificates for all    to authenticated using (private.role_has_permission(org_id, 'org.manage')) with check (private.role_has_permission(org_id, 'org.manage'));

create policy handover_packs_select on public.handover_packs for select to authenticated using (private.is_active_member(org_id));
create policy handover_packs_write  on public.handover_packs for all    to authenticated using (private.is_active_member(org_id)) with check (private.is_active_member(org_id));

-- 3. Public read-only RPC for /verify/:code (safe metadata only, zero PII)
create or replace function public.verify_document_code(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v record;
begin
  if p_code is null or char_length(btrim(p_code)) = 0 or char_length(p_code) > 80 then
    return jsonb_build_object('found', false);
  end if;
  select vc.code, vc.ref, vc.title, vc.doc_kind, vc.issued_at, vc.expires_at, vc.revoked,
         coalesce(o.display_name, o.name) as org_name
    into v
    from public.verification_codes vc
    join public.organisations o on o.id = vc.org_id
   where upper(vc.code) = upper(btrim(p_code))
   limit 1;
  if not found then
    return jsonb_build_object('found', false);
  end if;
  return jsonb_build_object(
    'found', true,
    'code', v.code,
    'ref', v.ref,
    'title', v.title,
    'doc_kind', v.doc_kind,
    'org_name', v.org_name,
    'issued_at', v.issued_at,
    'expires_at', v.expires_at,
    'revoked', v.revoked,
    'expired', (v.expires_at is not null and v.expires_at < now())
  );
end $$;

revoke execute on function public.verify_document_code(text) from public;
grant execute on function public.verify_document_code(text) to anon, authenticated;

-- 4. Ominet Digital platform tables (strict super-admin RLS; no client secret keys)
create table if not exists public.platform_operators (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  email       text not null unique,
  role        text not null default 'operator' check (role in ('super_admin', 'operator', 'support', 'auditor')),
  permissions jsonb not null default '[]'::jsonb,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create or replace function private.is_platform_operator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_operators
     where user_id = auth.uid() and active = true
  );
$$;

create table if not exists public.platform_tenants (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid references public.organisations(id) on delete set null,
  name        text not null,
  plan_code   text not null default 'trial',
  status      text not null default 'active' check (status in ('trial', 'active', 'past_due', 'suspended')),
  seat_limit  integer not null default 10,
  storage_gb  integer not null default 20,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.platform_plans (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,
  name          text not null,
  currency      text not null default 'NGN',
  monthly_price numeric(14,2) not null default 0,
  annual_price  numeric(14,2) not null default 0,
  trial_days    integer not null default 14,
  grace_days    integer not null default 7,
  card_required boolean not null default false,
  seat_limit    integer,
  storage_gb    integer,
  features      jsonb not null default '[]'::jsonb,
  active        boolean not null default true,
  updated_at    timestamptz not null default now()
);

-- Non-secret commercial settings only. Live API secret keys live strictly in env vars.
create table if not exists public.platform_payments (
  id             uuid primary key default gen_random_uuid(),
  provider       text not null unique,
  enabled        boolean not null default false,
  mode           text not null default 'test' check (mode in ('test', 'live')),
  vat_percent    numeric(5,2) not null default 0,
  invoice_prefix text not null default 'INV-',
  bank_details   jsonb not null default '{}'::jsonb,
  updated_at     timestamptz not null default now()
);

create table if not exists public.platform_features (
  key         text primary key,
  label       text not null,
  status      text not null default 'enabled' check (status in ('enabled', 'plan-gated', 'beta', 'disabled')),
  rollout_pct integer not null default 100 check (rollout_pct between 0 and 100),
  description text not null default '',
  updated_at  timestamptz not null default now()
);

create table if not exists public.platform_blog (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique,
  title        text not null,
  excerpt      text not null default '',
  body         text not null default '',
  category     text not null default 'Updates',
  cover_url    text,
  featured     boolean not null default false,
  status       text not null default 'draft' check (status in ('draft', 'scheduled', 'published')),
  published_at timestamptz,
  updated_at   timestamptz not null default now()
);

create table if not exists public.platform_policies (
  key        text primary key,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.platform_audit (
  id         uuid primary key default gen_random_uuid(),
  actor_id   uuid references auth.users(id) on delete set null,
  action     text not null,
  target     text,
  detail     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.platform_operators enable row level security;
alter table public.platform_tenants   enable row level security;
alter table public.platform_plans     enable row level security;
alter table public.platform_payments  enable row level security;
alter table public.platform_features  enable row level security;
alter table public.platform_blog      enable row level security;
alter table public.platform_policies  enable row level security;
alter table public.platform_audit     enable row level security;

create policy platform_operators_admin on public.platform_operators for all to authenticated using (private.is_platform_operator()) with check (private.is_platform_operator());
create policy platform_tenants_admin   on public.platform_tenants   for all to authenticated using (private.is_platform_operator()) with check (private.is_platform_operator());
create policy platform_plans_admin     on public.platform_plans     for all to authenticated using (private.is_platform_operator()) with check (private.is_platform_operator());
create policy platform_plans_public    on public.platform_plans     for select to anon, authenticated using (active = true);
create policy platform_payments_admin  on public.platform_payments  for all to authenticated using (private.is_platform_operator()) with check (private.is_platform_operator());
create policy platform_features_admin  on public.platform_features  for all to authenticated using (private.is_platform_operator()) with check (private.is_platform_operator());
create policy platform_blog_admin      on public.platform_blog      for all to authenticated using (private.is_platform_operator()) with check (private.is_platform_operator());
create policy platform_blog_public     on public.platform_blog      for select to anon, authenticated using (status = 'published');
create policy platform_policies_admin  on public.platform_policies  for all to authenticated using (private.is_platform_operator()) with check (private.is_platform_operator());
create policy platform_audit_select    on public.platform_audit     for select to authenticated using (private.is_platform_operator());
create policy platform_audit_insert    on public.platform_audit     for insert to authenticated with check (private.is_platform_operator());

-- Note: revoke default public/anon write privileges defensively.
revoke all on public.platform_operators, public.platform_tenants, public.platform_payments,
              public.platform_features, public.platform_policies, public.platform_audit
  from public, anon;
