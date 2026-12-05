-- Trial expiry runs hourly on Supabase (pg_cron). Guarded so local test databases without pg_cron still migrate.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    if not exists (select 1 from cron.job where jobname = 'expire-trials') then
      perform cron.schedule('expire-trials', '17 * * * *', 'select private.expire_trials()');
    end if;
  end if;
end $$;
