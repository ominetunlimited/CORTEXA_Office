-- Stage 10C follow-up: reminders that fire on the server, so a closed app or a sleeping phone still gets them.
-- Until now a note reminder fired only while someone had the app open, and a meeting produced alerts only for invitations,
-- changes and cancellations, never when it was about to start. This job runs every minute and uses the same notification
-- path as everything else, so email, browser push and phone push follow the person's own settings and quiet hours.
--   * Notes: a reminder whose time has come becomes one notification for its author (the same flag the app already uses,
--     so the app and this job can never both send it).
--   * Meetings: everyone expected at a meeting (the organiser and the participants who have not declined) is told once,
--     shortly before the start. Times are read in the organisation's own timezone, as the interface shows them.
insert into public.platform_settings (key, value)
values ('meeting.reminder_minutes', '15'::jsonb)
on conflict (key) do nothing;

create table public.meeting_reminders (
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  start_at   timestamptz not null,
  sent_at    timestamptz not null default now(),
  primary key (meeting_id, user_id, start_at)
);
alter table public.meeting_reminders enable row level security;
revoke all on public.meeting_reminders from anon, authenticated;

create or replace function private.send_due_reminders()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  lead int := coalesce((select (value #>> '{}')::int from public.platform_settings where key = 'meeting.reminder_minutes'), 15);
  notes_n int := 0; meets_n int := 0; r record;
begin
  if lead < 1 or lead > 1440 then lead := 15; end if;

  for r in
    update public.notes n set reminded = true
     where n.remind_at is not null and n.remind_at <= now() and not n.reminded
       and n.remind_at > now() - interval '2 days'
       and exists (select 1 from public.memberships m where m.org_id = n.org_id and m.user_id = n.author_id and m.status = 'active')
    returning n.id, n.org_id, n.author_id, n.title, n.body
  loop
    insert into public.notifications (org_id, user_id, category, title, body, link)
    values (r.org_id, r.author_id, 'Deadlines', 'Reminder', left(coalesce(nullif(r.title, ''), r.body), 200), jsonb_build_object('name', 'notes', 'id', r.id));
    notes_n := notes_n + 1;
  end loop;

  for r in
    with due as (
      select m.id, m.org_id, m.title, m.start_time, m.organiser_id, m.response,
             ((m.meeting_date + m.start_time) at time zone coalesce(o.timezone, 'UTC')) as start_at
        from public.meetings m join public.organisations o on o.id = m.org_id
       where m.status in ('Scheduled', 'Confirmed', 'Rescheduled') and not m.archived
         and m.meeting_date between current_date - 1 and current_date + 2)
    select d.id, d.org_id, d.title, d.start_time, d.start_at, u.user_id
      from due d
      cross join lateral (
        select d.organiser_id as user_id where d.response <> 'Declined'
        union
        select p.user_id from public.meeting_participants p where p.meeting_id = d.id) u
     where d.start_at > now() and d.start_at <= now() + make_interval(mins => lead)
       and exists (select 1 from public.memberships ms where ms.org_id = d.org_id and ms.user_id = u.user_id and ms.status = 'active')
  loop
    insert into public.meeting_reminders (meeting_id, user_id, start_at) values (r.id, r.user_id, r.start_at)
    on conflict do nothing;
    if found then
      perform private.notify(r.org_id, r.user_id, 'Meetings', 'Meeting starting soon',
        r.title || ' at ' || to_char(r.start_time, 'HH24:MI'), jsonb_build_object('name', 'meeting', 'id', r.id));
      meets_n := meets_n + 1;
    end if;
  end loop;

  delete from public.meeting_reminders where start_at < now() - interval '7 days';
  return jsonb_build_object('notes', notes_n, 'meetings', meets_n);
end $$;
revoke execute on function private.send_due_reminders() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'send-due-reminders') then
      perform cron.schedule('send-due-reminders', '* * * * *', 'select private.send_due_reminders()');
    end if;
  end if;
end $$;
