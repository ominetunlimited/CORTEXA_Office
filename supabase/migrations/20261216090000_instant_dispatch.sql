-- Stage 8b: near-instant delivery. When delivery rows are written, wake the sender straight away instead of waiting for the
-- one-minute scheduler. One call per statement (not per row), asynchronous (pg_net), and a no-op until the dispatch address
-- is configured or where pg_net does not exist. The scheduler stays as the safety net and handles retries and deferred items.
create or replace function private.kick_dispatch()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform private.run_dispatch();
  exception when others then
    null;   -- a failed wake-up must never block the notification itself; the scheduler will pick the delivery up
  end;
  return null;
end $$;
revoke execute on function private.kick_dispatch() from public, anon, authenticated;

drop trigger if exists notification_deliveries_kick on public.notification_deliveries;
create trigger notification_deliveries_kick after insert on public.notification_deliveries
  for each statement execute function private.kick_dispatch();
