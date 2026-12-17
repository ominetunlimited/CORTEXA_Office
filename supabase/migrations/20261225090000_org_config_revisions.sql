-- Stage 2B: Blueprint resolver, step 1. An append-only history of every organisation configuration, a preview diff
-- between any two revisions (or a revision and the live configuration), and an audited rollback.
-- org_config stays the effective configuration; this only records how it changed and lets an administrator step back.

create table public.org_config_revisions (
  org_id           uuid not null references public.organisations(id) on delete cascade,
  revision         int  not null,
  sector_key       text,
  template_version int,
  config           jsonb not null check (jsonb_typeof(config) = 'object'),
  reason           text not null,
  sections         text[] not null default '{}',
  actor            uuid references public.profiles(id) on delete set null,
  created_at       timestamptz not null default now(),
  primary key (org_id, revision)
);
alter table public.org_config_revisions enable row level security;
revoke all on public.org_config_revisions from anon, authenticated;

-- Append-only: nobody, including the application roles, may rewrite history.
create or replace function private.config_revisions_immutable() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'configuration history is append-only' using errcode = '42501';
end $$;
create trigger config_revisions_no_update before update on public.org_config_revisions
  for each row execute function private.config_revisions_immutable();

create or replace function private.changed_sections(a jsonb, b jsonb) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(k order by k), '{}')
    from (select k from jsonb_object_keys(coalesce(a, '{}'::jsonb) || coalesce(b, '{}'::jsonb)) k) s
   where (coalesce(a, '{}'::jsonb) -> k) is distinct from (coalesce(b, '{}'::jsonb) -> k)
$$;

-- Every insert or change of org_config writes one revision, whoever caused it.
create or replace function private.record_config_revision() returns trigger language plpgsql security definer set search_path = '' as $$
declare n int; secs text[]; why text; prev public.org_config_revisions;
begin
  select * into prev from public.org_config_revisions where org_id = new.org_id order by revision desc limit 1;
  if prev.revision is not null and prev.config = new.config and prev.template_version is not distinct from new.template_version then
    return new;
  end if;
  n := coalesce(prev.revision, 0) + 1;
  secs := private.changed_sections(prev.config, new.config);
  why := coalesce(nullif(current_setting('cortexa.config_reason', true), ''),
    case when tg_op = 'INSERT' or prev.revision is null then 'created'
         when prev.template_version is distinct from new.template_version then 'template_upgrade'
         else 'edit' end);
  insert into public.org_config_revisions (org_id, revision, sector_key, template_version, config, reason, sections, actor)
  values (new.org_id, n, new.sector_key, new.template_version, new.config, why, secs, auth.uid());
  return new;
end $$;
create trigger org_config_revision after insert or update of config, template_version on public.org_config
  for each row execute function private.record_config_revision();

-- Baseline for organisations configured before this migration.
insert into public.org_config_revisions (org_id, revision, sector_key, template_version, config, reason, sections)
select c.org_id, 1, c.sector_key, c.template_version, c.config, 'baseline', array(select jsonb_object_keys(c.config))
  from public.org_config c
 where not exists (select 1 from public.org_config_revisions r where r.org_id = c.org_id);

-- List the history (newest first). Needs org.manage.
create or replace function public.config_revisions(p_org uuid)
returns table (revision int, template_version int, reason text, sections text[], actor_name text, created_at timestamptz, is_current boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
    select r.revision, r.template_version, r.reason, r.sections, coalesce(p.full_name, p.email), r.created_at,
           r.revision = (select max(x.revision) from public.org_config_revisions x where x.org_id = p_org)
      from public.org_config_revisions r left join public.profiles p on p.id = r.actor
     where r.org_id = p_org order by r.revision desc limit 100;
end $$;

-- Preview: what would change if the live configuration were replaced by revision p_revision? Section level, with
-- the items added or removed from lists. Nothing is modified.
create or replace function public.config_revision_diff(p_org uuid, p_revision int)
returns table (section text, change text, added text[], removed text[])
language plpgsql stable security definer set search_path = '' as $$
declare cur jsonb; old jsonb; s text; a jsonb; b jsonb;
begin
  if not private.has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  select config into cur from public.org_config where org_id = p_org;
  select r.config into old from public.org_config_revisions r where r.org_id = p_org and r.revision = p_revision;
  if cur is null or old is null then raise exception 'revision not found' using errcode = '22023'; end if;
  for s in select unnest(private.changed_sections(cur, old)) loop
    a := cur -> s; b := old -> s;
    section := s;
    change := case when a is null then 'added' when b is null then 'removed' else 'changed' end;
    added := '{}'; removed := '{}';
    if jsonb_typeof(a) = 'array' and jsonb_typeof(b) = 'array' then
      added := array(select private.json_id(e) from jsonb_array_elements(b) e where private.json_id(e) not in (select private.json_id(x) from jsonb_array_elements(a) x));
      removed := array(select private.json_id(e) from jsonb_array_elements(a) e where private.json_id(e) not in (select private.json_id(x) from jsonb_array_elements(b) x));
    elsif jsonb_typeof(a) = 'object' and jsonb_typeof(b) = 'object' then
      added := array(select k from jsonb_object_keys(b) k where not (a ? k));
      removed := array(select k from jsonb_object_keys(a) k where not (b ? k));
    end if;
    return next;
  end loop;
end $$;

-- Roll back: restore a past revision as a NEW revision. History is never rewritten. The privacy section is kept as it is
-- today, so a rollback cannot weaken the safeguards set by the sector template; the template version is restored with the
-- configuration so that upgrade previews stay truthful.
create or replace function public.rollback_org_config(p_org uuid, p_revision int)
returns int language plpgsql security definer set search_path = '' as $$
declare old public.org_config_revisions; cur public.org_config; newrev int; restored jsonb;
begin
  if not private.has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into cur from public.org_config where org_id = p_org for update;
  select * into old from public.org_config_revisions where org_id = p_org and revision = p_revision;
  if cur.org_id is null or old.revision is null then raise exception 'revision not found' using errcode = '22023'; end if;
  restored := case when cur.config ? 'privacy' then jsonb_set(old.config, '{privacy}', cur.config -> 'privacy', true) else old.config end;
  if restored = cur.config and old.template_version is not distinct from cur.template_version then
    raise exception 'the configuration already matches this revision' using errcode = '22023';
  end if;
  perform set_config('cortexa.config_reason', 'rollback to revision ' || p_revision, true);
  update public.org_config set config = restored, template_version = old.template_version, updated_at = now(), updated_by = auth.uid()
   where org_id = p_org;
  perform set_config('cortexa.config_reason', '', true);
  select max(revision) into newrev from public.org_config_revisions where org_id = p_org;
  perform private.write_audit(p_org, 'config.rolled_back', 'org_config', p_org::text,
    jsonb_build_object('to_revision', p_revision, 'new_revision', newrev));
  return newrev;
end $$;

revoke execute on function private.config_revisions_immutable(), private.changed_sections(jsonb, jsonb), private.record_config_revision() from public, anon, authenticated;
revoke execute on function public.config_revisions(uuid), public.config_revision_diff(uuid, int), public.rollback_org_config(uuid, int) from public, anon;
grant execute on function public.config_revisions(uuid), public.config_revision_diff(uuid, int), public.rollback_org_config(uuid, int) to authenticated;
