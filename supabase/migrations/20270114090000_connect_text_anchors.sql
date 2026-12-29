-- Connect 2B: comments anchored to selected words in one submitted Word, text or CSV version. Additive.
-- The version never changes, so where the words start in it is stable; the words are kept as a check.

create table public.connect_text_anchors (
  entry_id     uuid primary key references public.connect_entries(id) on delete cascade,
  workspace_id uuid not null references public.connect_workspaces(id) on delete cascade,
  version_id   uuid not null references public.connect_versions(id) on delete cascade,
  start_at     int not null check (start_at >= 0),
  quote        text not null check (char_length(quote) between 1 and 1000)
);
create index connect_text_anchors_ws on public.connect_text_anchors (workspace_id);
alter table public.connect_text_anchors enable row level security;
revoke all on public.connect_text_anchors from anon, authenticated;
create trigger connect_text_anchors_immutable before update on public.connect_text_anchors for each row execute function private.connect_immutable();

create or replace function public.connect_annotate_text(
  p_seat uuid, p_version uuid, p_start int, p_quote text,
  p_kind text, p_body text, p_visibility text default 'everyone', p_visible_to uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare me public.connect_participants; v public.connect_versions; e uuid;
begin
  me := private.seat(p_seat, true);
  select * into v from public.connect_versions where id = p_version and workspace_id = me.workspace_id and state = 'stored';
  if v.id is null then raise exception 'version not found' using errcode = 'P0002'; end if;
  if v.mime not in ('application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain', 'text/csv') then
    raise exception 'words can be marked only in Word, text and CSV files' using errcode = '22023'; end if;
  if p_start is null or p_start < 0 or coalesce(btrim(p_quote), '') = '' then raise exception 'select the words you mean' using errcode = '22023'; end if;
  if char_length(p_quote) > 1000 then raise exception 'select a shorter passage' using errcode = '22023'; end if;
  e := public.connect_post(p_seat, p_kind, p_body, null, p_version, 'selected words', null, p_visibility, p_visible_to);
  insert into public.connect_text_anchors (entry_id, workspace_id, version_id, start_at, quote)
  values (e, me.workspace_id, p_version, p_start, p_quote);
  return e;
end $$;

create or replace function public.connect_marks(p_seat uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me public.connect_participants;
begin
  me := private.seat(p_seat);
  return jsonb_build_object(
    'anchors', coalesce((select jsonb_object_agg(a.entry_id, jsonb_build_object('version', a.version_id, 'page', a.page, 'x', a.x, 'y', a.y, 'w', a.w, 'h', a.h, 'quote', a.quote))
       from public.connect_anchors a join public.connect_entries e on e.id = a.entry_id
      where a.workspace_id = me.workspace_id and private.connect_entry_visible(e, me.id)), '{}'::jsonb),
    'texts', coalesce((select jsonb_object_agg(t.entry_id, jsonb_build_object('version', t.version_id, 'start', t.start_at, 'quote', t.quote))
       from public.connect_text_anchors t join public.connect_entries e on e.id = t.entry_id
      where t.workspace_id = me.workspace_id and private.connect_entry_visible(e, me.id)), '{}'::jsonb),
    'resolved', coalesce((select jsonb_object_agg(z.entry_id, jsonb_build_object('at', z.created_at, 'by', coalesce(pr.full_name, 'Former officer')))
       from (select distinct on (r.entry_id) r.* from public.connect_resolutions r where r.workspace_id = me.workspace_id order by r.entry_id, r.id desc) z
       join public.connect_entries e on e.id = z.entry_id left join public.profiles pr on pr.id = z.author_id
      where z.resolved and private.connect_entry_visible(e, me.id)), '{}'::jsonb));
end $$;

revoke execute on function public.connect_annotate_text(uuid, uuid, int, text, text, text, text, uuid[]), public.connect_marks(uuid) from public, anon;
grant execute on function public.connect_annotate_text(uuid, uuid, int, text, text, text, text, uuid[]), public.connect_marks(uuid) to authenticated;
