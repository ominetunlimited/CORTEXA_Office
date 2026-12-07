-- Stage 5A: a document that is waiting for approval cannot gain a new version.
-- The approver must be deciding on exactly what was sent. To revise it the requester withdraws the request
-- (the document returns to Draft), edits, and sends it again. Additive: a trigger, no change to existing functions.

create or replace function private.block_version_during_approval()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.approval_requests a where a.document_id = new.document_id and a.status = 'Pending') then
    raise exception 'this document is waiting for approval and cannot be revised; withdraw the approval request first' using errcode = '55000';
  end if;
  return new;
end $$;

drop trigger if exists document_versions_block_in_approval on public.document_versions;
create trigger document_versions_block_in_approval before insert on public.document_versions
  for each row execute function private.block_version_during_approval();

revoke execute on function private.block_version_during_approval() from public, anon, authenticated;
