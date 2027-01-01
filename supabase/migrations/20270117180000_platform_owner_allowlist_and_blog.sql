-- Additive migration: Platform Owner allowlist & full Owner Admin Centre / Blog tables
-- Seeds immutable primary owner emails: ominet2031@gmail.com and ominet@live.com
-- Any additional administrator MUST be explicitly inserted into public.platform_admins
-- by an existing active platform admin before gaining access.

create table if not exists public.platform_admins (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  full_name text not null default '',
  role text not null default 'Support Engineer'
    check (role in ('Platform Owner', 'Security Auditor', 'Onboarding Lead', 'Support Engineer')),
  can_view_charts boolean not null default true,
  can_manage_tenants boolean not null default false,
  can_manage_tokens boolean not null default false,
  active boolean not null default true,
  is_primary_owner boolean not null default false,
  added_by text,
  created_at timestamptz not null default now()
);

-- Always store normalized lowercase emails
create or replace function public.normalize_platform_admin_email()
returns trigger
language plpgsql
as $$
begin
  new.email := lower(trim(new.email));
  return new;
end;
$$;

drop trigger if exists trg_platform_admins_normalize on public.platform_admins;
create trigger trg_platform_admins_normalize
  before insert or update on public.platform_admins
  for each row execute function public.normalize_platform_admin_email();

-- Prevent deleting or suspending immutable primary owners
create or replace function public.protect_primary_platform_owners()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' and old.is_primary_owner then
    raise exception 'Primary platform owner % cannot be removed', old.email;
  end if;
  if tg_op = 'UPDATE' and old.is_primary_owner then
    new.is_primary_owner := true;
    new.active := true;
    new.email := old.email;
    new.role := 'Platform Owner';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_platform_admins_protect on public.platform_admins;
create trigger trg_platform_admins_protect
  before update or delete on public.platform_admins
  for each row execute function public.protect_primary_platform_owners();

insert into public.platform_admins (
  email, full_name, role, can_view_charts, can_manage_tenants, can_manage_tokens, active, is_primary_owner, added_by
) values
  ('ominet2031@gmail.com', 'Ominet Owner (Primary)', 'Platform Owner', true, true, true, true, true, 'system'),
  ('ominet@live.com', 'Ominet Owner (Live)', 'Platform Owner', true, true, true, true, true, 'system')
on conflict (email) do update
  set active = true,
      is_primary_owner = true,
      role = 'Platform Owner',
      can_view_charts = true,
      can_manage_tenants = true,
      can_manage_tokens = true;

-- Helper used across RLS policies
create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.platform_admins pa
    where pa.active = true
      and lower(pa.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- Blog CMS posts (publicly readable when published; editable only by platform admins)
create table if not exists public.platform_blog_posts (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  category text not null default 'Guide',
  author text not null default 'Ominet Digital Team',
  excerpt text not null default '',
  body text not null default '',
  cover_image text,
  status text not null default 'draft' check (status in ('draft', 'published', 'scheduled')),
  featured boolean not null default false,
  read_minutes integer not null default 4,
  published_at date not null default current_date,
  updated_at timestamptz not null default now()
);

create table if not exists public.platform_broadcasts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  message text not null,
  severity text not null default 'info' check (severity in ('info', 'success', 'warning')),
  audience text not null default 'All organisations',
  active boolean not null default true,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.platform_support_tickets (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  tenant_name text not null,
  requester_email text not null,
  subject text not null,
  message text not null default '',
  priority text not null default 'Normal' check (priority in ('Normal', 'High', 'Urgent')),
  status text not null default 'Open' check (status in ('Open', 'In Progress', 'Resolved')),
  reply_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.platform_invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  tenant_name text not null,
  plan text not null,
  amount numeric(14,2) not null default 0,
  currency text not null default 'NGN',
  status text not null default 'Pending' check (status in ('Paid', 'Pending', 'Overdue')),
  issued_at date not null default current_date,
  due_at date not null default (current_date + 14),
  paid_at date,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.platform_settings (
  id text primary key default 'default',
  platform_name text not null default 'CORTEXA Office by Ominet Digital',
  support_email text not null default 'ominet2031@gmail.com',
  primary_domain text not null default 'app.cortexaoffice.com',
  default_country text not null default 'NG',
  default_currency text not null default 'NGN',
  default_trial_days integer not null default 14,
  public_blog_enabled boolean not null default true,
  allow_self_signup boolean not null default true,
  maintenance_mode boolean not null default false,
  seo_title text,
  seo_description text,
  backup_policy_note text,
  updated_at timestamptz not null default now()
);

alter table public.platform_admins enable row level security;
alter table public.platform_blog_posts enable row level security;
alter table public.platform_broadcasts enable row level security;
alter table public.platform_support_tickets enable row level security;
alter table public.platform_invoices enable row level security;
alter table public.platform_settings enable row level security;

drop policy if exists platform_admins_manage on public.platform_admins;
create policy platform_admins_manage on public.platform_admins
  for all using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists platform_blog_public_read on public.platform_blog_posts;
create policy platform_blog_public_read on public.platform_blog_posts
  for select using (status = 'published' or public.is_platform_admin());

drop policy if exists platform_blog_admin_write on public.platform_blog_posts;
create policy platform_blog_admin_write on public.platform_blog_posts
  for all using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists platform_broadcasts_read on public.platform_broadcasts;
create policy platform_broadcasts_read on public.platform_broadcasts
  for select using (active = true or public.is_platform_admin());

drop policy if exists platform_broadcasts_admin_write on public.platform_broadcasts;
create policy platform_broadcasts_admin_write on public.platform_broadcasts
  for all using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists platform_tickets_admin on public.platform_support_tickets;
create policy platform_tickets_admin on public.platform_support_tickets
  for all using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists platform_invoices_admin on public.platform_invoices;
create policy platform_invoices_admin on public.platform_invoices
  for all using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists platform_settings_read on public.platform_settings;
create policy platform_settings_read on public.platform_settings
  for select using (true);

drop policy if exists platform_settings_admin_write on public.platform_settings;
create policy platform_settings_admin_write on public.platform_settings
  for all using (public.is_platform_admin()) with check (public.is_platform_admin());
