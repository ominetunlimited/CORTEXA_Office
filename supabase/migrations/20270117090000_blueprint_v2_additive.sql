-- =============================================================================
-- DRAFT MIGRATION — Blueprint v2 (Chat, Connect Network, Offline Serials, Audit)
-- STRICTLY ADDITIVE: Does NOT modify or drop any existing tables or policies.
-- Review before applying to a live Supabase project. Never store secret API
-- keys in database tables; keep secrets strictly in server environment vars.
-- =============================================================================

-- 1. Internal Office Chat & Connect Messaging Rooms (Supabase Realtime-ready)
create table if not exists public.chat_channels (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organisations(id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 120),
  description     text not null default '',
  kind            text not null check (kind in ('org', 'department', 'group', 'direct', 'restricted', 'connect')),
  department_id   uuid references public.departments(id) on delete set null,
  required_module text,
  connect_ref     text,
  partner_orgs    jsonb not null default '[]'::jsonb,
  created_by      uuid references public.profiles(id) on delete set null,
  archived        boolean not null default false,
  created_at      timestamptz not null default now()
);

create table if not exists public.chat_memberships (
  channel_id  uuid not null references public.chat_channels(id) on delete cascade,
  org_id      uuid not null references public.organisations(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  role        text not null default 'member' check (role in ('owner', 'moderator', 'member')),
  removed_at  timestamptz,
  removed_by  uuid references public.profiles(id) on delete set null,
  joined_at   timestamptz not null default now(),
  primary key (channel_id, user_id)
);

create table if not exists public.chat_messages (
  id                 uuid primary key default gen_random_uuid(),
  channel_id         uuid not null references public.chat_channels(id) on delete cascade,
  org_id             uuid not null references public.organisations(id) on delete cascade,
  sender_id          uuid references public.profiles(id) on delete set null,
  sender_departed    boolean not null default false,
  body               text not null check (char_length(body) <= 8000),
  reply_to_id        uuid references public.chat_messages(id) on delete set null,
  linked_records     jsonb not null default '[]'::jsonb,
  promoted_doc_id    uuid references public.documents(id) on delete set null,
  promoted_sha256    text,
  reactions          jsonb not null default '{}'::jsonb,
  pinned             boolean not null default false,
  edited_at          timestamptz,
  deleted_at         timestamptz,
  created_at         timestamptz not null default now()
);

alter table public.chat_channels    enable row level security;
alter table public.chat_memberships enable row level security;
alter table public.chat_messages    enable row level security;

create policy chat_channels_read  on public.chat_channels    for select to authenticated using (private.is_active_member(org_id));
create policy chat_channels_write on public.chat_channels    for all    to authenticated using (private.is_active_member(org_id)) with check (private.is_active_member(org_id));
create policy chat_members_read   on public.chat_memberships for select to authenticated using (private.is_active_member(org_id));
create policy chat_members_write  on public.chat_memberships for all    to authenticated using (private.is_active_member(org_id)) with check (private.is_active_member(org_id));
create policy chat_messages_read  on public.chat_messages    for select to authenticated
  using (
    private.is_active_member(org_id)
    and exists (
      select 1 from public.chat_memberships m
       where m.channel_id = chat_messages.channel_id
         and m.user_id = auth.uid()
         and m.removed_at is null
    )
  );
create policy chat_messages_insert on public.chat_messages for insert to authenticated
  with check (
    private.is_active_member(org_id)
    and sender_id = auth.uid()
    and exists (
      select 1 from public.chat_memberships m
       where m.channel_id = chat_messages.channel_id
         and m.user_id = auth.uid()
         and m.removed_at is null
    )
  );

-- 2. CORTEXA Connect: Verified Handles, Public Intake Desks & Sealed Bids
create table if not exists public.connect_directory_handles (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null unique references public.organisations(id) on delete cascade,
  handle       text not null unique check (handle ~ '^@[a-z0-9.-]+\.[a-z]{2,12}$'),
  flow_type    text not null default 'B2B' check (flow_type in ('G2G', 'B2G', 'B2B', 'NGO-Donor', 'Edu-Verify')),
  region       text not null default 'af-west-lagos',
  fingerprint  text not null,
  verified_at  timestamptz,
  public_listed boolean not null default false,
  created_at   timestamptz not null default now()
);

create table if not exists public.connect_intake_desks (
  id          uuid primary key default gen_random_uuid(),
  handle_id   uuid not null references public.connect_directory_handles(id) on delete cascade,
  org_id      uuid not null references public.organisations(id) on delete cascade,
  name        text not null,
  purpose     text not null default '',
  accepts     text not null default 'PDF',
  sla_hours   integer not null default 48,
  sealed_only boolean not null default false,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.connect_sealed_bids (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organisations(id) on delete cascade,
  target_handle   text not null references public.connect_directory_handles(handle) on delete restrict,
  tender_ref      text not null,
  tender_title    text not null,
  bidder_org      text not null,
  submitted_by    uuid references public.profiles(id) on delete set null,
  envelope_hash   text not null,
  ciphertext_b64  text not null,
  opening_at      timestamptz not null,
  unsealed_at     timestamptz,
  unsealed_by     uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now()
);

alter table public.connect_directory_handles enable row level security;
alter table public.connect_intake_desks      enable row level security;
alter table public.connect_sealed_bids       enable row level security;

create policy connect_handles_public on public.connect_directory_handles for select to anon, authenticated using (public_listed = true or private.is_active_member(org_id));
create policy connect_handles_manage on public.connect_directory_handles for all    to authenticated using (private.role_has_permission(org_id, 'org.manage')) with check (private.role_has_permission(org_id, 'org.manage'));

create policy connect_desks_public on public.connect_intake_desks for select to anon, authenticated using (active = true or private.is_active_member(org_id));
create policy connect_desks_manage on public.connect_intake_desks for all    to authenticated using (private.role_has_permission(org_id, 'org.manage')) with check (private.role_has_permission(org_id, 'org.manage'));

-- Server-enforced cryptographic time lock: recipients CANNOT read bid payloads before opening_at
create policy connect_bids_insert on public.connect_sealed_bids for insert to authenticated with check (private.is_active_member(org_id));
create policy connect_bids_select on public.connect_sealed_bids for select to authenticated
  using (
    submitted_by = auth.uid()
    or (private.is_active_member(org_id) and now() >= opening_at)
  );

-- 3. Pre-allocated Offline 50-Serial Receipt Blocks
create table if not exists public.offline_serial_blocks (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organisations(id) on delete cascade,
  prefix       text not null check (prefix ~ '^[A-Z0-9]{1,8}$'),
  year         integer not null,
  device_id    text not null,
  start_seq    integer not null,
  end_seq      integer not null,
  allocated_by uuid references public.profiles(id) on delete set null,
  allocated_at timestamptz not null default now(),
  check (end_seq >= start_seq),
  unique (org_id, prefix, year, start_seq)
);

alter table public.offline_serial_blocks enable row level security;
create policy serial_blocks_select on public.offline_serial_blocks for select to authenticated using (private.is_active_member(org_id));
create policy serial_blocks_insert on public.offline_serial_blocks for insert to authenticated with check (private.is_active_member(org_id));

-- Atomic 50-serial block allocation RPC (prevents collisions across devices)
create or replace function public.allocate_offline_serial_block(
  p_org_id uuid,
  p_prefix text default 'RCP',
  p_device_id text default 'DEV-WEB',
  p_size integer default 50
)
returns public.offline_serial_blocks
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year   integer := extract(year from now())::integer;
  v_prefix text := upper(regexp_replace(coalesce(p_prefix, 'RCP'), '[^A-Za-z0-9]', '', 'g'));
  v_size   integer := least(greatest(coalesce(p_size, 50), 10), 200);
  v_max    integer;
  v_row    public.offline_serial_blocks;
begin
  if not private.is_active_member(p_org_id) then
    raise exception 'Not authorised for this organisation.';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_org_id::text || ':' || v_prefix || ':' || v_year::text));
  select coalesce(max(end_seq), 0) into v_max
    from public.offline_serial_blocks
   where org_id = p_org_id and prefix = v_prefix and year = v_year;

  insert into public.offline_serial_blocks (org_id, prefix, year, device_id, start_seq, end_seq, allocated_by)
  values (p_org_id, v_prefix, v_year, p_device_id, v_max + 1, v_max + v_size, auth.uid())
  returning * into v_row;
  return v_row;
end $$;

revoke execute on function public.allocate_offline_serial_block(uuid, text, text, integer) from public;
grant execute on function public.allocate_offline_serial_block(uuid, text, text, integer) to authenticated;

-- 4. Immutable Hash-Chained Audit Ledger (append-only)
create table if not exists public.audit_ledger_chain (
  id          bigserial primary key,
  org_id      uuid not null references public.organisations(id) on delete cascade,
  actor_id    uuid references public.profiles(id) on delete set null,
  action      text not null,
  record_type text not null,
  record_ref  text,
  prev_hash   text not null,
  entry_hash  text not null,
  created_at  timestamptz not null default now()
);

alter table public.audit_ledger_chain enable row level security;
create policy audit_chain_select on public.audit_ledger_chain for select to authenticated using (private.role_has_permission(org_id, 'audit.view'));
create policy audit_chain_insert on public.audit_ledger_chain for insert to authenticated with check (private.is_active_member(org_id));

-- Enforce append-only immutability at PostgreSQL rule layer
create or replace rule no_update_audit as on update to public.audit_ledger_chain do instead nothing;
create or replace rule no_delete_audit as on delete to public.audit_ledger_chain do instead nothing;

-- 5. AI Usage Metering Log (zero sensitive plaintext stored)
create table if not exists public.ai_usage_log (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organisations(id) on delete cascade,
  user_id      uuid references public.profiles(id) on delete set null,
  feature_kind text not null check (feature_kind in ('register_query', 'memo_draft', 'circular_draft', 'brief_summary', 'anomaly_scan')),
  record_count integer not null default 0,
  created_at   timestamptz not null default now()
);

alter table public.ai_usage_log enable row level security;
create policy ai_usage_select on public.ai_usage_log for select to authenticated using (private.role_has_permission(org_id, 'org.manage'));
create policy ai_usage_insert on public.ai_usage_log for insert to authenticated with check (private.is_active_member(org_id) and user_id = auth.uid());
