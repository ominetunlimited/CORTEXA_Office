-- Stage 1A: emailed invitation links.
-- The raw token exists only in the email. The database stores its SHA-256 hash.
-- Acceptance is still bound to the verified email address (accept_invitations),
-- so a leaked link alone cannot join anyone to an organisation.

alter table public.invitations
  add column if not exists token_hash text check (token_hash is null or token_hash ~ '^[0-9a-f]{64}$'),
  add column if not exists emailed_at timestamptz,
  add column if not exists email_error text check (email_error is null or char_length(email_error) <= 200);

create unique index if not exists invitations_token_hash_key on public.invitations (token_hash) where token_hash is not null;

-- Called by the send-invitation Edge Function with the administrator's own JWT.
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
end $$;

create or replace function public.record_invitation_email(p_invitation uuid, p_sent boolean, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare inv public.invitations;
begin
  select * into inv from public.invitations where id = p_invitation;
  if not found or not private.role_has_permission(inv.org_id, 'users.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.invitations
     set emailed_at = case when p_sent then now() else null end,
         email_error = case when p_sent then null else left(coalesce(p_error, 'not sent'), 200) end
   where id = p_invitation;
  perform private.write_audit(inv.org_id, case when p_sent then 'staff.invitation_emailed' else 'staff.invitation_email_failed' end,
                              'invitation', p_invitation::text, '{}'::jsonb);
end $$;

-- Pre-sign-in preview for the /join page. Holding the token proves the email was received.
-- Returns nothing for unknown, short or malformed tokens.
create or replace function public.invitation_preview(p_token text)
returns table (org_name text, role_name text, email text, status text, expired boolean)
language sql stable security definer set search_path = '' as $$
  select o.name, r.name, i.email, i.status, i.expires_at <= now()
  from public.invitations i
  join public.organisations o on o.id = i.org_id
  join public.roles r on r.id = i.role_id
  where char_length(p_token) between 32 and 128
    and i.token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex')
    and o.status = 'active'
  limit 1;
$$;

revoke execute on function public.set_invitation_token(uuid, text), public.record_invitation_email(uuid, boolean, text) from public, anon;
grant execute on function public.set_invitation_token(uuid, text), public.record_invitation_email(uuid, boolean, text) to authenticated;
revoke execute on function public.invitation_preview(text) from public;
grant execute on function public.invitation_preview(text) to anon, authenticated;
