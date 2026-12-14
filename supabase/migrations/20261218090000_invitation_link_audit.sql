-- Issuing an invitation link is now recorded in the audit log, whichever way it is delivered (email or copied by an administrator).
-- Behaviour is otherwise unchanged: same permission, pending-only, hash-only storage.
create or replace function public.set_invitation_token(p_invitation uuid, p_token_hash text)
returns void language plpgsql security definer set search_path = '' as $$
declare inv public.invitations;
begin
  select * into inv from public.invitations where id = p_invitation;
  if not found or not private.role_has_permission(inv.org_id, 'users.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if inv.status <> 'pending' then raise exception 'invitation is not pending' using errcode = '22023'; end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid token hash' using errcode = '22023'; end if;
  update public.invitations set token_hash = p_token_hash, emailed_at = null, email_error = null where id = p_invitation;
  perform private.write_audit(inv.org_id, 'staff.invitation_link_issued', 'invitation', p_invitation::text, '{}'::jsonb);
end $$;
