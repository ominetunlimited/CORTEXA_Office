-- Connect 2B: comments anchored to a page or area of one submitted PDF version, and threads that the side which
-- opened them can resolve and reopen. Additive. An anchor belongs to an immutable file, so it cannot drift.

create table public.connect_anchors (
  entry_id     uuid primary key references public.connect_entries(id) on delete cascade,
  workspace_id uuid not null references public.connect_workspaces(id) on delete cascade,
  version_id   uuid not null references public.connect_versions(id) on delete cascade,
  page         int not null check (page between 1 and 5000),
  x            real not null check (x >= 0 and x < 1),
  y            real not null check (y >= 0 and y < 1),
  w            real not null check (w > 0 and x + w <= 1.0001),
  h            real not null check (h > 0 and y + h <= 1.0001),
  quote        text not null default '' check (char_length(quote) <= 1000)
);
create index connect_anchors_ws on public.connect_anchors (workspace_id);

-- Resolving never edits the comment: each change of mind is another line.
create table public.connect_resolutions (
  id             bigint generated always as identity primary key,
  entry_id       uuid not null references public.connect_entries(id) on delete cascade,
  workspace_id   uuid not null references public.connect_workspaces(id) on delete cascade,
  participant_id uuid not null references public.connect_participants(id),
  author_id      uuid not null references public.profiles(id),
  resolved       boolean not null,
  created_at     timestamptz not null default now()
);
create index connect_resolutions_entry on public.connect_resolutions (entry_id, id desc);

alter table public.connect_anchors enable row level security;
alter table public.connect_resolutions enable row level security;
revoke all on public.connect_anchors, public.connect_resolutions from anon, authenticated;
create trigger connect_anchors_immutable before update on public.connect_anchors for each row execute function private.connect_immutable();
create trigger connect_resolutions_immutable before update on public.connect_resolutions for each row execute function private.connect_immutable();

create or replace function public.connect_annotate(
  p_seat uuid, p_version uuid, p_page int, p_x real, p_y real, p_w real, p_h real, p_quote text,
  p_kind text, p_body text, p_visibility text default 'everyone', p_visible_to uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare me public.connect_participants; v public.connect_versions; e uuid;
begin
  me := private.seat(p_seat, true);
  select * into v from public.connect_versions where id = p_version and workspace_id = me.workspace_id and state = 'stored';
  if v.id is null then raise exception 'version not found' using errcode = 'P0002'; end if;
  if v.mime <> 'application/pdf' then raise exception 'only PDF files can be marked' using errcode = '22023'; end if;
  if p_page is null or p_page not between 1 and 5000 or p_x is null or p_y is null or p_w is null or p_h is null
     or not (p_x >= 0 and p_x < 1 and p_y >= 0 and p_y < 1 and p_w > 0 and p_h > 0 and p_x + p_w <= 1.0001 and p_y + p_h <= 1.0001) then
    raise exception 'choose a place on the page' using errcode = '22023'; end if;
  -- connect_post checks the words and who may see them, records the history and sends the notices
  e := public.connect_post(p_seat, p_kind, p_body, null, p_version, 'page ' || p_page, null, p_visibility, p_visible_to);
  insert into public.connect_anchors (entry_id, workspace_id, version_id, page, x, y, w, h, quote)
  values (e, me.workspace_id, p_version, p_page, p_x, p_y, p_w, p_h, left(coalesce(btrim(p_quote), ''), 1000));
  return e;
end $$;

create or replace function public.connect_resolve(p_seat uuid, p_entry uuid, p_resolved boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare me public.connect_participants; e public.connect_entries;
begin
  me := private.seat(p_seat, true);
  select * into e from public.connect_entries x where x.id = p_entry and x.workspace_id = me.workspace_id and x.parent_id is null for update;
  if e.id is null or not private.connect_entry_visible(e, me.id) then raise exception 'that comment is not available' using errcode = 'P0002'; end if;
  if e.participant_id <> me.id then raise exception 'only the side that opened this thread can resolve or reopen it' using errcode = '42501'; end if;
  if p_resolved is null or p_resolved = coalesce((select r.resolved from public.connect_resolutions r where r.entry_id = e.id order by r.id desc limit 1), false) then
    raise exception 'this thread is already in that state' using errcode = '22023'; end if;
  insert into public.connect_resolutions (entry_id, workspace_id, participant_id, author_id, resolved)
  values (e.id, me.workspace_id, me.id, auth.uid(), p_resolved);
  if e.visibility = 'everyone' then
    perform private.connect_log(me.workspace_id, me.id, case when p_resolved then 'thread.resolved' else 'thread.reopened' end);
  end if;
end $$;

-- Anchors and thread states, only for comments this seat is allowed to read.
create or replace function public.connect_marks(p_seat uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me public.connect_participants;
begin
  me := private.seat(p_seat);
  return jsonb_build_object(
    'anchors', coalesce((select jsonb_object_agg(a.entry_id, jsonb_build_object('version', a.version_id, 'page', a.page, 'x', a.x, 'y', a.y, 'w', a.w, 'h', a.h, 'quote', a.quote))
       from public.connect_anchors a join public.connect_entries e on e.id = a.entry_id
      where a.workspace_id = me.workspace_id and private.connect_entry_visible(e, me.id)), '{}'::jsonb),
    'resolved', coalesce((select jsonb_object_agg(z.entry_id, jsonb_build_object('at', z.created_at, 'by', coalesce(pr.full_name, 'Former officer')))
       from (select distinct on (r.entry_id) r.* from public.connect_resolutions r where r.workspace_id = me.workspace_id order by r.entry_id, r.id desc) z
       join public.connect_entries e on e.id = z.entry_id left join public.profiles pr on pr.id = z.author_id
      where z.resolved and private.connect_entry_visible(e, me.id)), '{}'::jsonb));
end $$;

revoke execute on function public.connect_annotate(uuid, uuid, int, real, real, real, real, text, text, text, text, uuid[]),
  public.connect_resolve(uuid, uuid, boolean), public.connect_marks(uuid) from public, anon;
grant execute on function public.connect_annotate(uuid, uuid, int, real, real, real, real, text, text, text, text, uuid[]),
  public.connect_resolve(uuid, uuid, boolean), public.connect_marks(uuid) to authenticated;
