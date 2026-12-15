-- pg_net was first enabled in the public schema. Recreate it in the extensions schema, as the security advisor recommends.
-- It holds only queued HTTP calls and their responses. Guarded so environments without pg_net are unaffected.
do $$
begin
  if exists (select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_net' and n.nspname = 'public') then
    drop extension pg_net;
    create extension pg_net with schema extensions;
  end if;
end $$;
