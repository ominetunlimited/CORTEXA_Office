-- The notification dispatcher calls the Edge Function through pg_net (private.run_dispatch).
-- Guarded so the migration replays on environments without the extension (for example the PGlite test database).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end $$;
