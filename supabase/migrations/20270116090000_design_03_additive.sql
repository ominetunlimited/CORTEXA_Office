-- DRAFT FOR REVIEW. NOT APPLIED to the live project.
-- Server-side storage for the Design Direction 03 suites that currently keep their records in the browser.
--
-- What this gives: tables, organisation-scoped read rules, a branding save function and a public
-- verification lookup. What it does not give: the write functions for the registry, hold, disposal and
-- handover tables, or any client wiring. Until those exist the screens stay off on a live workspace
-- (see src/lib/suites.ts).
--
-- Additive only. Nothing existing is altered except new nullable columns on organisations.
--
-- Deliberately NOT created, because they would duplicate tables that already exist:
--   platform_tenants  -> public.organisations and public.subscriptions
--   platform_plans    -> public.plans, public.plan_entitlements, public.plan_prices
--   platform_features -> public.features
--
-- Payment gateway secret keys never belong in any table here. They stay in Supabase or Vercel
-- server environment variables.

-- ---------------------------------------------------------------------------
-- 1. Organisation branding
-- ---------------------------------------------------------------------------
alter table public.organisations
  add column if not exists logo_url        text,
  add column if not exists display_name    text,
  add column if not exists descriptor      text,
  add column if not exists brand_accent    text,
  add column if not exists hero_bg         text,
  add column if not exists hero_accent     text,
  add column if not exists hero_banner     text,
  add column if not exists logo_placements jsonb not null default '{}'::jsonb;

create or replace function public.save_org_branding(p_org uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare k text; v text;
begin
  if not private.has_permission(p_org, 'org.manage') then
    raise exception 'you cannot change organisation branding' using errcode = '42501';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'branding must be an object' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_data) loop
    if k not in ('logo_url', 'display_name', 'descriptor', 'brand_accent', 'hero_bg', 'hero_accent', 'hero_banner', 'logo_placements') then
      raise exception 'unknown branding field %', k using errcode = '22023';
    end if;
    v := p_data ->> k;
    if k in ('brand_accent', 'hero_bg', 'hero_accent') and coalesce(v, '') <> '' and v !~ '^#[0-9a-fA-F]{6}$' then
      raise exception '% must be a colour such as #0b8cd0', k using errcode = '22023';
    end if;
    -- only raster data images: no remote addresses (blocked by the content policy) and no SVG
    if k in ('logo_url', 'hero_banner') and coalesce(v, '') <> '' and (v !~ '^data:image/(png|jpeg|webp);base64,' or length(v) > 700000) then
      raise exception '% must be a PNG, JPEG or WebP image under 500 KB', k using errcode = '22023';
    end if;
    if k = 'display_name' and length(coalesce(v, '')) > 120 then raise exception 'name is too long' using errcode = '22023'; end if;
    if k = 'descriptor' and length(coalesce(v, '')) > 200 then raise exception 'descriptor is too long' using errcode = '22023'; end if;
    if k = 'logo_placements' and jsonb_typeof(p_data -> k) is distinct from 'object' then raise exception 'placements must be an object' using errcode = '22023'; end if;
  end loop;
  update public.organisations o set
    logo_url        = case when p_data ? 'logo_url'        then nullif(p_data ->> 'logo_url', '')     else o.logo_url end,
    display_name    = case when p_data ? 'display_name'    then nullif(btrim(p_data ->> 'display_name'), '') else o.display_name end,
    descriptor      = case when p_data ? 'descriptor'      then nullif(btrim(p_data ->> 'descriptor'), '')   else o.descriptor end,
    brand_accent    = case when p_data ? 'brand_accent'    then nullif(p_data ->> 'brand_accent', '') else o.brand_accent end,
    hero_bg         = case when p_data ? 'hero_bg'         then nullif(p_data ->> 'hero_bg', '')      else o.hero_bg end,
    hero_accent     = case when p_data ? 'hero_accent'     then nullif(p_data ->> 'hero_accent', '')  else o.hero_accent end,
    hero_banner     = case when p_data ? 'hero_banner'     then nullif(p_data ->> 'hero_banner', '')  else o.hero_banner end,
    logo_placements = case when p_data ? 'logo_placements' then p_data -> 'logo_placements'           else o.logo_placements end
  where o.id = p_org;
  perform private.write_audit(p_org, 'org_branding.saved', 'organisation', p_org::text, '{}'::jsonb);
end $$;
revoke all on function public.save_org_branding(uuid, jsonb) from public, anon;
grant execute on function public.save_org_branding(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Registry, holds, disposal and handover
-- ---------------------------------------------------------------------------
create table if not exists public.registry_folders (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  file_number text not null check (char_length(btrim(file_number)) between 1 and 60),
  title       text not null check (char_length(btrim(title)) between 1 and 200),
  security    text not null default 'Internal' check (security in ('Public', 'Internal', 'Confidential', 'Highly Confidential')),
  status      text not null default 'open' check (status in ('open', 'closed', 'archived')),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (org_id, file_number),
  unique (org_id, id)
);

create table if not exists public.registry_folios (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  folder_id   uuid not null,
  folio_no    integer not null check (folio_no > 0),
  record_kind text not null check (record_kind in ('document', 'correspondence', 'note')),
  record_id   uuid,
  note        text not null default '' check (length(note) <= 4000),
  added_by    uuid references auth.users(id) on delete set null,
  added_at    timestamptz not null default now(),
  unique (folder_id, folio_no),
  foreign key (org_id, folder_id) references public.registry_folders (org_id, id) on delete cascade
);

create table if not exists public.registry_transit (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  folder_id   uuid not null,
  from_user   uuid references auth.users(id) on delete set null,
  to_user     uuid references auth.users(id) on delete set null,
  to_desk     text not null default '' check (length(to_desk) <= 120),
  sent_at     timestamptz not null default now(),
  received_at timestamptz,
  foreign key (org_id, folder_id) references public.registry_folders (org_id, id) on delete cascade
);

create table if not exists public.mail_dispatches (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organisations(id) on delete cascade,
  reference     text not null check (char_length(btrim(reference)) between 1 and 80),
  recipient     text not null check (char_length(btrim(recipient)) between 1 and 200),
  channel       text not null check (channel in ('hand', 'post', 'courier', 'email')),
  dispatched_by uuid references auth.users(id) on delete set null,
  dispatched_at timestamptz not null default now(),
  delivered_at  timestamptz,
  proof_note    text not null default '' check (length(proof_note) <= 1000)
);

create table if not exists public.verification_codes (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organisations(id) on delete cascade,
  -- long random code printed on the document; the server must generate it, never the client
  code           text not null unique check (code ~ '^CTX-[A-Z0-9-]{16,60}$'),
  reference      text not null check (char_length(btrim(reference)) between 1 and 80),
  document_class text not null default 'letter' check (length(document_class) <= 60),
  issued_on      date not null default current_date,
  revoked_at     timestamptz,
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now()
);

create table if not exists public.legal_holds (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  -- documents already have documents.legal_hold and set_legal_hold(); this covers the other record types
  record_kind text not null check (record_kind in ('correspondence', 'matter', 'meeting', 'task')),
  record_id   uuid not null,
  reason      text not null check (char_length(btrim(reason)) between 3 and 500),
  placed_by   uuid references auth.users(id) on delete set null,
  placed_at   timestamptz not null default now(),
  released_by uuid references auth.users(id) on delete set null,
  released_at timestamptz
);
create unique index if not exists legal_holds_one_active on public.legal_holds (org_id, record_kind, record_id) where released_at is null;

create table if not exists public.disposal_certificates (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organisations(id) on delete cascade,
  record_kind  text not null check (record_kind in ('document', 'correspondence', 'matter', 'meeting', 'task')),
  record_id    uuid not null,
  record_ref   text not null check (length(record_ref) <= 80),
  reason       text not null check (char_length(btrim(reason)) between 3 and 1000),
  status       text not null default 'pending' check (status in ('pending', 'certified', 'rejected')),
  requested_by uuid not null references auth.users(id),
  requested_at timestamptz not null default now(),
  decided_by   uuid references auth.users(id),
  decided_at   timestamptz,
  -- two different officers, enforced by the database
  constraint disposal_two_officers check (decided_by is null or decided_by <> requested_by),
  constraint disposal_decision_complete check ((status = 'pending') = (decided_by is null))
);

create table if not exists public.handover_packs (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organisations(id) on delete cascade,
  from_user  uuid references auth.users(id) on delete set null,
  to_user    uuid references auth.users(id) on delete set null,
  summary    jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Read rules. No insert, update or delete is granted: writes will go through checked functions.
-- Folders above 'Internal' are limited to registry officers until clearance rules are wired in.
do $$
declare r record;
begin
  for r in select * from (values
    ('registry_folders',      'registry.manage'),
    ('registry_folios',       'registry.manage'),
    ('registry_transit',      'registry.manage'),
    ('mail_dispatches',       'registry.manage'),
    ('verification_codes',    'registry.manage'),
    ('legal_holds',           'documents.archive'),
    ('disposal_certificates', 'documents.archive'),
    ('handover_packs',        'users.manage')
  ) as t(tbl, perm) loop
    execute format('alter table public.%I enable row level security', r.tbl);
    execute format('revoke all on public.%I from anon, authenticated', r.tbl);
    execute format('grant select on public.%I to authenticated', r.tbl);
    execute format('drop policy if exists %I on public.%I', r.tbl || '_read', r.tbl);
    execute format('create policy %I on public.%I for select to authenticated using (private.has_permission(org_id, %L))', r.tbl || '_read', r.tbl, r.perm);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Public verification: safe metadata only (no titles, names of people or content)
-- ---------------------------------------------------------------------------
-- Before enabling: put a rate limit in front of this (an Edge Function, not a direct RPC call).
create or replace function public.verify_document(p_code text)
returns table (status text, organisation text, reference text, document_class text, issued_on date)
language sql stable security definer set search_path = '' as $$
  select case when v.revoked_at is null then 'valid' else 'revoked' end, o.name, v.reference, v.document_class, v.issued_on
    from public.verification_codes v join public.organisations o on o.id = v.org_id
   where v.code = upper(btrim(p_code)) and o.status = 'active';
$$;
revoke all on function public.verify_document(text) from public;
grant execute on function public.verify_document(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Ominet platform tables (platform operators only)
-- ---------------------------------------------------------------------------
-- Operators are added by hand with the service role. No application path can create one.
-- Server-side multi-factor sign-in must be required before any operator screen is switched on.
create table if not exists public.platform_operators (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
create or replace function private.is_platform_operator()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_operators p where p.user_id = auth.uid())
$$;

create table if not exists public.platform_payments (
  provider   text primary key check (provider in ('paystack', 'flutterwave', 'stripe', 'bank_transfer')),
  enabled    boolean not null default false,
  mode       text not null default 'test' check (mode in ('test', 'live')),
  public_settings jsonb not null default '{}'::jsonb, -- never secret keys
  updated_at timestamptz not null default now()
);
create table if not exists public.platform_blog (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(btrim(title)) between 3 and 200),
  excerpt      text not null default '',
  body         text not null default '',
  status       text not null default 'draft' check (status in ('draft', 'published', 'scheduled')),
  published_at timestamptz,
  created_at   timestamptz not null default now()
);
create table if not exists public.platform_policies (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.platform_audit (
  id       bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action   text not null,
  detail   jsonb not null default '{}'::jsonb,
  at       timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['platform_operators', 'platform_payments', 'platform_blog', 'platform_policies', 'platform_audit'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_operator_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.is_platform_operator())', t || '_operator_read', t);
  end loop;
end $$;

-- published posts are public
grant select on public.platform_blog to anon;
drop policy if exists platform_blog_public on public.platform_blog;
create policy platform_blog_public on public.platform_blog for select to anon, authenticated
  using (status = 'published' and published_at <= now());
