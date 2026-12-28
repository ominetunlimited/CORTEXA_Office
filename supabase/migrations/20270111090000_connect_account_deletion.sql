-- When an account is deleted, Connect lets go of the person's name and email address too. What they submitted or
-- decided stays on the shared record, attributed to "Former user".
create or replace function private.connect_forget_person() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.connect_participants
     set display_name = case when kind = 'individual' then 'Former user' else display_name end,
         invited_email = '',
         status = case when status = 'invited' then 'removed' else status end,
         removed_at = case when status = 'invited' then now() else removed_at end
   where user_id = new.id or (invited_email <> '' and invited_email = lower(old.email));
  return new;
end $$;
revoke execute on function private.connect_forget_person() from public, anon, authenticated;

create trigger connect_forget_person after update of account_status on public.profiles
  for each row when (new.account_status = 'deleted' and old.account_status is distinct from 'deleted')
  execute function private.connect_forget_person();
