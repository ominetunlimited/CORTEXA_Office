-- Follow-up to the core migration, found by Supabase's security advisor.
-- 1. Pin the audit trigger function's search_path.
-- 2. Stop signed-in users calling Supabase's own rls_auto_enable() helper through the API.
alter function private.audit_immutable() set search_path = '';
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
