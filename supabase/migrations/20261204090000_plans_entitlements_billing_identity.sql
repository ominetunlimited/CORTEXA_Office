-- Stage 1B: plans, entitlements, subscriptions, billing identity, seat limits.
-- Additive, except that invite_staff and accept_invitations are replaced to enforce seats.
-- No prices are stored here: plan_prices stays empty until set from the Administration Centre.
-- Plan limits seeded below are PROVISIONAL defaults to be tuned by the platform owner.

-- ---------------------------------------------------------------------------
-- Permissions for billing
-- ---------------------------------------------------------------------------
insert into public.permissions (key, description, sensitive) values
  ('billing.view',   'See the subscription, invoices and billing profile', true),
  ('billing.manage', 'Change the billing profile and start trials', true)
on conflict (key) do nothing;

-- Owners hold every permission by design; bring existing owner roles up to date.
insert into public.role_permissions (role_id, permission)
select r.id, p.key from public.roles r cross join public.permissions p
where r.key = 'owner' and p.key in ('billing.view', 'billing.manage')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Catalogue: features, plans, per-plan entitlements, prices
-- ---------------------------------------------------------------------------
create table public.features (
  key         text primary key check (key ~ '^[a-z][a-z0-9_.]*$'),
  kind        text not null check (kind in ('flag', 'limit')),
  description text not null
);

create table public.plans (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]*$'),
  name        text not null,
  description text,
  sort_order  int  not null default 0,
  is_public   boolean not null default true,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.plan_entitlements (
  plan_key    text not null references public.plans(key) on delete cascade,
  feature_key text not null references public.features(key) on delete cascade,
  enabled     boolean not null default false,
  limit_value bigint check (limit_value is null or limit_value >= 0),  -- null with enabled = unlimited
  primary key (plan_key, feature_key)
);

-- Quarterly and annual only. No monthly interval is allowed by design.
create table public.plan_prices (
  id           uuid primary key default gen_random_uuid(),
  plan_key     text not null references public.plans(key) on delete cascade,
  billing_interval text not null check (billing_interval in ('quarterly', 'annual')),
  currency     text not null check (currency ~ '^[A-Z]{3}$'),
  amount_minor bigint not null check (amount_minor >= 0),
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  unique (plan_key, billing_interval, currency)
);

create table public.platform_settings (
  key   text primary key,
  value jsonb not null
);

insert into public.features (key, kind, description) values
  ('users.seats',            'limit', 'Staff seats (active and suspended members plus pending invitations)'),
  ('storage.gb',             'limit', 'Managed storage in gigabytes'),
  ('ai.requests',            'limit', 'AI assistant requests per quarter'),
  ('api.token.create',       'flag',  'Create API tokens'),
  ('api.production.access',  'flag',  'Use production API credentials'),
  ('workflow.advanced',      'flag',  'Advanced workflow capabilities'),
  ('collaboration.external', 'flag',  'External inter-organisational collaboration'),
  ('analytics.advanced',     'flag',  'Advanced institutional analytics'),
  ('automation.premium',     'flag',  'Premium automation'),
  ('integrations.premium',   'flag',  'Advanced and premium integrations'),
  ('admin.premium',          'flag',  'Premium administrative controls');

insert into public.plans (key, name, description, sort_order) values
  ('free',         'Free',                         'Essential productivity functionality', 10),
  ('professional', 'Professional',                 'Advanced organisational productivity', 20),
  ('enterprise',   'Enterprise',                   'Advanced institutional functionality and integrations', 30),
  ('institutional','Government and Institutional', 'Negotiated institutional arrangements and enterprise capabilities', 40);

-- PROVISIONAL limits (tune in the Administration Centre). null limit with enabled = unlimited.
insert into public.plan_entitlements (plan_key, feature_key, enabled, limit_value) values
  ('free','users.seats',true,10), ('free','storage.gb',true,1), ('free','ai.requests',true,25),
  ('professional','users.seats',true,50), ('professional','storage.gb',true,50), ('professional','ai.requests',true,500),
  ('enterprise','users.seats',true,500), ('enterprise','storage.gb',true,500), ('enterprise','ai.requests',true,10000),
  ('institutional','users.seats',true,null), ('institutional','storage.gb',true,null), ('institutional','ai.requests',true,null),
  ('professional','api.token.create',true,null), ('professional','api.production.access',true,null),
  ('professional','workflow.advanced',true,null), ('professional','collaboration.external',true,null),
  ('professional','analytics.advanced',true,null), ('professional','admin.premium',true,null),
  ('enterprise','api.token.create',true,null), ('enterprise','api.production.access',true,null),
  ('enterprise','workflow.advanced',true,null), ('enterprise','collaboration.external',true,null),
  ('enterprise','analytics.advanced',true,null), ('enterprise','admin.premium',true,null),
  ('enterprise','automation.premium',true,null), ('enterprise','integrations.premium',true,null),
  ('institutional','api.token.create',true,null), ('institutional','api.production.access',true,null),
  ('institutional','workflow.advanced',true,null), ('institutional','collaboration.external',true,null),
  ('institutional','analytics.advanced',true,null), ('institutional','admin.premium',true,null),
  ('institutional','automation.premium',true,null), ('institutional','integrations.premium',true,null);

insert into public.platform_settings (key, value) values
  ('trial.default_days', '30'), ('trial.max_days', '90'), ('billing.grace_days', '7');

-- ---------------------------------------------------------------------------
-- Per-organisation commercial state
-- ---------------------------------------------------------------------------
create table public.subscriptions (
  org_id            uuid primary key references public.organisations(id) on delete cascade,
  plan_key          text not null default 'free' references public.plans(key),
  status            text not null default 'free'
                    check (status in ('free','trialing','active','renewal_due','past_due','payment_recovery','suspended','cancelled')),
  billing_interval  text check (billing_interval in ('quarterly', 'annual')),
  trial_started_at  timestamptz,
  trial_ends_at     timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  provider          text,
  provider_customer_id text,
  provider_subscription_id text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- The billing identity belongs to the organisation. It starts as the registering email and is
-- then independent: changing a person's login email never changes it.
create table public.billing_profiles (
  org_id          uuid primary key references public.organisations(id) on delete cascade,
  billing_email   text not null check (billing_email = lower(billing_email) and billing_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  billing_contact text,
  legal_name      text,
  tax_id          text,
  country         text check (country is null or country ~ '^[A-Z]{2}$'),
  currency        text check (currency is null or currency ~ '^[A-Z]{3}$'),
  updated_at      timestamptz not null default now()
);

-- Temporary feature grants: scoped, expiring, attributable. Written by platform administrators only.
create table public.entitlement_grants (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations(id) on delete cascade,
  feature_key text not null references public.features(key),
  enabled     boolean not null default true,
  limit_value bigint check (limit_value is null or limit_value >= 0),
  expires_at  timestamptz not null,
  granted_by  uuid references auth.users(id),
  reason      text not null check (char_length(reason) between 3 and 300),
  revoked_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index entitlement_grants_org on public.entitlement_grants (org_id, feature_key) where revoked_at is null;

create table public.usage_counters (
  org_id       uuid not null references public.organisations(id) on delete cascade,
  metric       text not null,
  period_start date not null,
  value        bigint not null default 0 check (value >= 0),
  primary key (org_id, metric, period_start)
);

alter table public.features           enable row level security;
alter table public.plans              enable row level security;
alter table public.plan_entitlements  enable row level security;
alter table public.plan_prices        enable row level security;
alter table public.platform_settings  enable row level security;
alter table public.subscriptions      enable row level security;
alter table public.billing_profiles   enable row level security;
alter table public.entitlement_grants enable row level security;
alter table public.usage_counters     enable row level security;

-- Catalogue is readable by signed-in users; nothing is writable from the browser.
create policy features_read          on public.features          for select to authenticated using (true);
create policy plans_read             on public.plans             for select to authenticated using (active and is_public);
create policy plan_entitlements_read on public.plan_entitlements for select to authenticated using (true);
create policy plan_prices_read       on public.plan_prices       for select to authenticated using (active);
-- platform_settings: no policy, so no browser access at all.
create policy subscriptions_read     on public.subscriptions     for select to authenticated using (private.is_active_member(org_id));
create policy billing_profiles_read  on public.billing_profiles  for select to authenticated using (private.role_has_permission(org_id, 'billing.view'));
create policy grants_read            on public.entitlement_grants for select to authenticated using (private.role_has_permission(org_id, 'billing.view'));
create policy usage_read             on public.usage_counters    for select to authenticated using (private.is_active_member(org_id));

revoke all on public.features, public.plans, public.plan_entitlements, public.plan_prices, public.platform_settings,
              public.subscriptions, public.billing_profiles, public.entitlement_grants, public.usage_counters from anon, authenticated;
grant select on public.features, public.plans, public.plan_entitlements, public.plan_prices,
                public.subscriptions, public.billing_profiles, public.entitlement_grants, public.usage_counters to authenticated;

-- ---------------------------------------------------------------------------
-- Every organisation starts on Free with a billing profile seeded from the registering email
-- ---------------------------------------------------------------------------
create or replace function private.init_org_commercials()
returns trigger language plpgsql security definer set search_path = '' as $$
declare creator_email text;
begin
  insert into public.subscriptions (org_id) values (new.id) on conflict do nothing;
  select lower(u.email) into creator_email from auth.users u where u.id = new.created_by;
  if creator_email is not null then
    insert into public.billing_profiles (org_id, billing_email, country, currency)
    values (new.id, creator_email, new.country, new.currency) on conflict do nothing;
  end if;
  return new;
end $$;

create trigger organisations_init_commercials after insert on public.organisations
  for each row execute function private.init_org_commercials();

-- Backfill for any organisation created before this migration.
insert into public.subscriptions (org_id) select id from public.organisations on conflict do nothing;
insert into public.billing_profiles (org_id, billing_email, country, currency)
select o.id, lower(u.email), o.country, o.currency from public.organisations o join auth.users u on u.id = o.created_by
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- The central entitlement service (server-side; the browser only reads results)
-- ---------------------------------------------------------------------------
create or replace function private.effective_plan(p_org uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when s.status = 'trialing' and s.trial_ends_at > now() then s.plan_key
      when s.status in ('active', 'renewal_due') then s.plan_key
      when s.status in ('past_due', 'payment_recovery')
           and now() < coalesce(s.current_period_end, now()) +
               make_interval(days => coalesce((select (value #>> '{}')::int from public.platform_settings where key = 'billing.grace_days'), 7))
        then s.plan_key
      else 'free' end
    from public.subscriptions s where s.org_id = p_org), 'free');
$$;

create or replace function private.entitlement(p_org uuid, p_key text)
returns table (enabled boolean, limit_value bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  base_en boolean; base_lim bigint; base_found boolean;
  g_n int; g_unlimited boolean; g_max bigint;
begin
  select pe.enabled, pe.limit_value, true into base_en, base_lim, base_found
    from public.plan_entitlements pe where pe.plan_key = private.effective_plan(p_org) and pe.feature_key = p_key;
  select count(*), bool_or(g.limit_value is null), max(g.limit_value) into g_n, g_unlimited, g_max
    from public.entitlement_grants g
   where g.org_id = p_org and g.feature_key = p_key and g.enabled and g.revoked_at is null and g.expires_at > now();
  if coalesce(base_found, false) and base_en then
    enabled := true;
    limit_value := case when base_lim is null or (g_n > 0 and g_unlimited) then null else greatest(base_lim, coalesce(g_max, 0)) end;
  elsif g_n > 0 then
    enabled := true;
    limit_value := case when g_unlimited then null else g_max end;
  else
    enabled := false; limit_value := 0;
  end if;
  return next;
end $$;

-- Seats = active and suspended members plus pending invitations. Removing a person frees a seat.
create or replace function private.seats_used(p_org uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.memberships m where m.org_id = p_org and m.status in ('active', 'suspended'))::int
       + (select count(*) from public.invitations i where i.org_id = p_org and i.status = 'pending' and i.expires_at > now())::int;
$$;

create or replace function private.require_feature(p_org uuid, p_key text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select e.enabled from private.entitlement(p_org, p_key) e) then
    raise exception 'your plan does not include this feature' using errcode = '53400';
  end if;
end $$;

-- Read model for the interface (to show or hide upgrade prompts). Enforcement never relies on it.
create or replace function public.my_entitlements(p_org uuid)
returns table (feature_key text, kind text, enabled boolean, limit_value bigint, used bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_member(p_org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select f.key, f.kind, e.enabled, e.limit_value,
           case when f.key = 'users.seats' then private.seats_used(p_org)::bigint else null end
    from public.features f cross join lateral private.entitlement(p_org, f.key) e
    order by f.key;
end $$;

-- ---------------------------------------------------------------------------
-- Billing identity and trials
-- ---------------------------------------------------------------------------
create or replace function public.update_billing_profile(p_org uuid, p_billing_email text, p_billing_contact text default null,
                                                         p_legal_name text default null, p_tax_id text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare em text := lower(btrim(p_billing_email));
begin
  if not private.role_has_permission(p_org, 'billing.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid billing email' using errcode = '22023'; end if;
  update public.billing_profiles
     set billing_email = em, billing_contact = nullif(btrim(p_billing_contact), ''),
         legal_name = nullif(btrim(p_legal_name), ''), tax_id = nullif(btrim(p_tax_id), ''), updated_at = now()
   where org_id = p_org;
  perform private.write_audit(p_org, 'billing.profile_updated', 'billing_profile', p_org::text, '{}'::jsonb);
end $$;

-- One standard trial per organisation. Length comes from platform settings, never the caller.
create or replace function public.start_trial(p_org uuid, p_plan text default 'professional')
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  s public.subscriptions;
  days int;
  ends timestamptz;
begin
  if not private.role_has_permission(p_org, 'billing.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.plans where key = p_plan and active and is_public and key <> 'free') then
    raise exception 'plan is not available for trial' using errcode = '22023';
  end if;
  select * into s from public.subscriptions where org_id = p_org for update;
  if s.trial_started_at is not null then raise exception 'this organisation has already used its trial' using errcode = '23505'; end if;
  if s.status <> 'free' then raise exception 'only a free organisation can start a trial' using errcode = '22023'; end if;
  select (value #>> '{}')::int into days from public.platform_settings where key = 'trial.default_days';
  ends := now() + make_interval(days => coalesce(days, 30));
  update public.subscriptions
     set plan_key = p_plan, status = 'trialing', trial_started_at = now(), trial_ends_at = ends, updated_at = now()
   where org_id = p_org;
  perform private.write_audit(p_org, 'billing.trial_started', 'subscription', p_org::text, jsonb_build_object('plan', p_plan, 'ends', ends));
  return ends;
end $$;

-- Downgrades expired trials to Free and never deletes data. To be run on a schedule.
create or replace function private.expire_trials()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.subscriptions set plan_key = 'free', status = 'free', updated_at = now()
   where status = 'trialing' and trial_ends_at <= now();
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Seat enforcement in the existing RPCs
-- ---------------------------------------------------------------------------
create or replace function public.invite_staff(p_org uuid, p_email text, p_role_key text, p_department uuid default null, p_title text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  rid uuid;
  inv uuid;
  em  text := lower(btrim(p_email));
  lim bigint;
begin
  if not private.role_has_permission(p_org, 'users.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select id into rid from public.roles where org_id = p_org and key = p_role_key;
  if rid is null then raise exception 'unknown role' using errcode = '22023'; end if;
  if not private.can_assign_role(p_org, rid) then
    raise exception 'you cannot assign a role with more authority than your own' using errcode = '42501';
  end if;
  if exists (select 1 from public.memberships m join public.profiles p on p.id = m.user_id
              where m.org_id = p_org and p.email = em and m.status in ('active', 'suspended')) then
    raise exception 'this person is already a member' using errcode = '23505';
  end if;
  select e.limit_value into lim from private.entitlement(p_org, 'users.seats') e where e.enabled;
  if lim is not null and private.seats_used(p_org) >= lim then
    raise exception 'seat limit reached for your plan' using errcode = '53400';
  end if;
  insert into public.invitations (org_id, email, role_id, department_id, title, invited_by)
  values (p_org, em, rid, p_department, p_title, auth.uid()) returning id into inv;
  perform private.write_audit(p_org, 'staff.invited', 'invitation', inv::text, jsonb_build_object('email', em, 'role', p_role_key));
  return inv;
end $$;

create or replace function public.accept_invitations()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  em  text;
  verified boolean;
  inv record;
  n integer := 0;
  lim bigint;
  members integer;
begin
  if uid is null then raise exception 'authentication required' using errcode = '28000'; end if;
  select lower(u.email), u.email_confirmed_at is not null into em, verified from auth.users u where u.id = uid;
  if not coalesce(verified, false) then raise exception 'verify your email first' using errcode = '42501'; end if;
  for inv in select * from public.invitations where email = em and status = 'pending' and expires_at > now() loop
    -- A plan downgrade after the invitation was sent must not let the organisation exceed its seats.
    select e.limit_value into lim from private.entitlement(inv.org_id, 'users.seats') e where e.enabled;
    select count(*)::int into members from public.memberships m where m.org_id = inv.org_id and m.status in ('active', 'suspended');
    if lim is not null and members >= lim then continue; end if;
    insert into public.memberships (org_id, user_id, role_id, department_id, title)
    values (inv.org_id, uid, inv.role_id, inv.department_id, inv.title)
    on conflict (org_id, user_id) do update
      set role_id = excluded.role_id, department_id = excluded.department_id, title = excluded.title, status = 'active'
      where public.memberships.status = 'removed';
    update public.invitations set status = 'accepted' where id = inv.id;
    perform private.write_audit(inv.org_id, 'staff.joined', 'membership', uid::text, jsonb_build_object('email', em));
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function private.init_org_commercials(), private.effective_plan(uuid), private.entitlement(uuid, text),
  private.seats_used(uuid), private.require_feature(uuid, text), private.expire_trials() from public, anon, authenticated;
revoke execute on function public.my_entitlements(uuid), public.update_billing_profile(uuid, text, text, text, text),
  public.start_trial(uuid, text) from public, anon;
grant execute on function public.my_entitlements(uuid), public.update_billing_profile(uuid, text, text, text, text),
  public.start_trial(uuid, text) to authenticated;
revoke execute on function public.invite_staff(uuid, text, text, uuid, text), public.accept_invitations() from public, anon;
grant execute on function public.invite_staff(uuid, text, text, uuid, text), public.accept_invitations() to authenticated;
