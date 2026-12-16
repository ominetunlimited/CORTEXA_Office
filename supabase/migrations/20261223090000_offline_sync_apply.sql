-- Stage 9A: reliable offline synchronisation for tasks, task comments and notes.
-- A device that was offline replays its queued changes through one function. Every change carries an operation id
-- chosen on the device, so a retry (lost response, flaky network, two tabs) can never apply twice. The function calls the
-- same permission-checked functions the online screens use, so offline work cannot bypass permissions or tenancy.

create table public.sync_receipts (
  user_id    uuid        not null references public.profiles(id) on delete cascade,
  op_id      uuid        not null,
  org_id     uuid        not null references public.organisations(id) on delete cascade,
  kind       text        not null,
  status     text        not null check (status in ('applied','rejected','conflict')),
  result     jsonb       not null default '{}'::jsonb,
  client_at  timestamptz,
  applied_at timestamptz not null default now(),
  primary key (user_id, op_id)
);
create index sync_receipts_applied on public.sync_receipts (applied_at);
alter table public.sync_receipts enable row level security;
revoke all on public.sync_receipts from anon, authenticated;

create or replace function public.sync_apply(p_org uuid, p_op uuid, p_kind text, p_args jsonb, p_client_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  rc public.sync_receipts;
  res jsonb := '{}'::jsonb;
  st text := 'applied';
  err text;
  a jsonb := coalesce(p_args, '{}'::jsonb);
  n public.notes;
  t public.tasks;
  tid uuid; tref text; rv int; cid uuid; nid uuid;
  state text;
begin
  if me is null or not private.is_active_member(p_org) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_op is null or p_kind is null then raise exception 'invalid operation' using errcode = '22023'; end if;
  if jsonb_typeof(a) <> 'object' or octet_length(a::text) > 32768 then raise exception 'invalid operation' using errcode = '22023'; end if;

  select * into rc from public.sync_receipts where user_id = me and op_id = p_op;
  if rc.op_id is not null then
    if rc.org_id <> p_org then raise exception 'not allowed' using errcode = '42501'; end if;
    return jsonb_build_object('status', rc.status, 'result', rc.result, 'replayed', true);
  end if;

  begin
    if p_client_at is not null and p_client_at < now() - interval '45 days' then
      raise exception 'this change is too old to apply; please redo it' using errcode = '22023';
    end if;

    if p_kind = 'task.create' then
      select c.task_id, c.ref into tid, tref from public.create_task(
        p_org, a->>'title', coalesce(a->>'description', ''), nullif(a->>'assignee', '')::uuid, nullif(a->>'department', '')::uuid,
        coalesce(a->>'priority', 'Routine'), nullif(a->>'due', '')::timestamptz, nullif(a->>'related_type', ''), nullif(a->>'related_id', '')) c;
      res := jsonb_build_object('id', tid, 'ref', tref, 'row_version', (select x.row_version from public.tasks x where x.id = tid));

    elsif p_kind = 'task.update' then
      select * into t from public.tasks where id = (a->>'task')::uuid and org_id = p_org;
      if t.id is null then raise exception 'task not found' using errcode = 'P0002'; end if;
      rv := public.update_task(
        t.id, (a->>'expected')::int, a->>'status', a->>'title', a->>'description', nullif(a->>'assignee', '')::uuid,
        coalesce((a->>'clear_assignee')::boolean, false), a->>'priority', nullif(a->>'due', '')::timestamptz,
        coalesce((a->>'clear_due')::boolean, false), (a->>'archived')::boolean);
      res := jsonb_build_object('row_version', rv);

    elsif p_kind = 'task.comment' then
      select * into t from public.tasks where id = (a->>'task')::uuid and org_id = p_org;
      if t.id is null then raise exception 'task not found' using errcode = 'P0002'; end if;
      cid := public.comment_task(t.id, a->>'text');
      res := jsonb_build_object('id', cid);

    elsif p_kind = 'note.save' then
      if nullif(a->>'id', '') is not null and nullif(a->>'base', '') is not null then
        select * into n from public.notes where id = (a->>'id')::uuid and org_id = p_org and author_id = me;
        if n.id is not null and n.updated_at <> (a->>'base')::timestamptz then
          raise exception 'the note was changed on another device' using errcode = '40001';
        end if;
      end if;
      nid := public.save_note(
        p_org, nullif(a->>'id', '')::uuid, coalesce(a->>'title', ''), coalesce(a->>'body', ''), coalesce(a->>'visibility', 'Private'),
        nullif(a->>'department', '')::uuid, nullif(a->>'remind_at', '')::timestamptz, (a->>'pinned')::boolean);
      res := jsonb_build_object('id', nid, 'updated_at', (select x.updated_at from public.notes x where x.id = nid));

    elsif p_kind = 'note.flags' then
      perform public.set_note_flags((a->>'id')::uuid, (a->>'pinned')::boolean, (a->>'done')::boolean, null);

    elsif p_kind = 'note.delete' then
      if exists (select 1 from public.notes where id = (a->>'id')::uuid and org_id = p_org and author_id = me) then
        perform public.delete_note((a->>'id')::uuid);
      else
        res := jsonb_build_object('already', true);
      end if;

    else
      raise exception 'unknown operation' using errcode = '22023';
    end if;
  exception when others then
    state := sqlstate; err := sqlerrm;
    if state = '40001' then
      st := 'conflict';
    elsif state in ('42501', '22023', 'P0002', '23514', '23505', '23503', '53400', 'P0001', '22P02', '22007', '22008') then
      st := 'rejected';
    else
      raise;  -- transient trouble (deadlock, timeout, outage): nothing is recorded, the device retries
    end if;
    res := jsonb_build_object('error', err);
    if st = 'conflict' then
      if p_kind = 'task.update' then
        select jsonb_build_object('error', err, 'current', to_jsonb(x)) into res from public.tasks x
         where x.id = (a->>'task')::uuid and x.org_id = p_org and private.can_view_task(x.id);
        res := coalesce(res, jsonb_build_object('error', err));
      elsif p_kind = 'note.save' then
        select jsonb_build_object('error', err, 'current', to_jsonb(x)) into res from public.notes x
         where x.id = (a->>'id')::uuid and x.org_id = p_org and x.author_id = me;
        res := coalesce(res, jsonb_build_object('error', err));
      end if;
    end if;
  end;

  insert into public.sync_receipts (user_id, op_id, org_id, kind, status, result, client_at)
  values (me, p_op, p_org, p_kind, st, res, p_client_at);
  if st = 'applied' and p_client_at is not null and p_client_at < now() - interval '2 minutes' then
    perform private.write_audit(p_org, 'sync.applied_late', 'sync', p_op::text,
      jsonb_build_object('kind', p_kind, 'made_at', p_client_at, 'applied_at', now()));
  end if;
  return jsonb_build_object('status', st, 'result', res, 'replayed', false);
end $$;

revoke all on function public.sync_apply(uuid, uuid, text, jsonb, timestamptz) from public, anon;
grant execute on function public.sync_apply(uuid, uuid, text, jsonb, timestamptz) to authenticated;

create or replace function private.prune_sync_receipts() returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from public.sync_receipts where applied_at < now() - interval '60 days';
  get diagnostics n = row_count;
  return n;
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    if not exists (select 1 from cron.job where jobname = 'prune-sync-receipts') then
      perform cron.schedule('prune-sync-receipts', '43 3 * * *', 'select private.prune_sync_receipts()');
    end if;
  end if;
end $$;
