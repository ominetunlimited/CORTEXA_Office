-- Stage 8c-2: a person's own details live on the server, not only in the browser.
-- Photo, phone, country and personal settings (screen lock timer and lock-screen background).
-- Only the person can change their own row, only through these functions. Colleagues never read the photo yet.

alter table public.profiles
  add column if not exists phone       text check (phone is null or char_length(phone) <= 40),
  add column if not exists country     text check (country is null or char_length(country) <= 80),
  add column if not exists avatar      text check (avatar is null or (char_length(avatar) <= 200000 and avatar ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$')),
  add column if not exists preferences jsonb not null default '{}'::jsonb check (pg_column_size(preferences) <= 4096);

create or replace function public.my_profile() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles;
begin
  if auth.uid() is null then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into p from public.profiles where id = auth.uid();
  if not found then raise exception 'profile not found' using errcode = '22023'; end if;
  return jsonb_build_object('name', p.full_name, 'email', p.email, 'phone', p.phone, 'country', p.country, 'avatar', p.avatar, 'preferences', p.preferences);
end $$;

-- Null leaves a field as it is; an empty string clears it. p_avatar of 'remove' clears the photo.
create or replace function public.update_my_profile(p_name text, p_phone text, p_country text, p_avatar text) returns void
language plpgsql security definer set search_path = '' as $$
declare nm text := nullif(btrim(p_name), '');
begin
  if auth.uid() is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_name is not null and (nm is null or char_length(nm) > 120) then raise exception 'name is required' using errcode = '22023'; end if;
  update public.profiles set
    full_name = coalesce(nm, full_name),
    phone     = case when p_phone is null then phone else nullif(btrim(p_phone), '') end,
    country   = case when p_country is null then country else nullif(btrim(p_country), '') end,
    avatar    = case when p_avatar is null then avatar when p_avatar in ('', 'remove') then null else p_avatar end
  where id = auth.uid();
end $$;

-- Personal settings. Unknown keys are refused so the column cannot become a dumping ground.
create or replace function public.update_my_preferences(p_prefs jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text; merged jsonb;
begin
  if auth.uid() is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_prefs is null or jsonb_typeof(p_prefs) <> 'object' then raise exception 'invalid settings' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_prefs) loop
    if k not in ('lock_minutes', 'lock_background') then raise exception 'unknown setting %', k using errcode = '22023'; end if;
  end loop;
  if p_prefs ? 'lock_minutes' and not (jsonb_typeof(p_prefs -> 'lock_minutes') = 'number' and (p_prefs ->> 'lock_minutes')::numeric between 0 and 240
       and (p_prefs ->> 'lock_minutes')::numeric = floor((p_prefs ->> 'lock_minutes')::numeric)) then
    raise exception 'lock_minutes must be a whole number from 0 to 240' using errcode = '22023';
  end if;
  if p_prefs ? 'lock_background' and not (jsonb_typeof(p_prefs -> 'lock_background') = 'string' and (p_prefs ->> 'lock_background') ~ '^[a-z0-9_-]{1,40}$') then
    raise exception 'invalid lock background' using errcode = '22023';
  end if;
  update public.profiles set preferences = preferences || p_prefs where id = auth.uid() returning preferences into merged;
  return merged;
end $$;

revoke execute on function public.my_profile(), public.update_my_profile(text, text, text, text), public.update_my_preferences(jsonb) from public, anon;
grant execute on function public.my_profile(), public.update_my_profile(text, text, text, text), public.update_my_preferences(jsonb) to authenticated;
