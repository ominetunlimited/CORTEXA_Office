-- Replies to document comments. One level of threading; comments stay immutable and existing calls are unchanged.
alter table public.document_comments add column if not exists parent_id uuid references public.document_comments(id) on delete cascade;
create index if not exists document_comments_parent on public.document_comments (parent_id) where parent_id is not null;

create or replace function public.reply_document_comment(p_comment uuid, p_text text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.document_comments; d public.documents; cid uuid;
begin
  select * into c from public.document_comments where id = p_comment;
  if c.id is null then raise exception 'comment not found' using errcode = '42501'; end if;
  -- the same checks as a new comment: membership, permission and clearance for this document
  d := private.load_doc_for(c.document_id, 'documents.comment');
  if char_length(btrim(coalesce(p_text, ''))) not between 1 and 2000 then raise exception 'a reply must be between 1 and 2,000 characters' using errcode = '22023'; end if;
  insert into public.document_comments (org_id, document_id, author_id, text, parent_id)
  values (d.org_id, d.id, auth.uid(), btrim(p_text), coalesce(c.parent_id, c.id)) returning id into cid;
  perform private.write_audit(d.org_id, 'document.commented', 'document', d.id::text, '{}'::jsonb);
  return cid;
end $$;

revoke all on function public.reply_document_comment(uuid, text) from public, anon;
grant execute on function public.reply_document_comment(uuid, text) to authenticated;
