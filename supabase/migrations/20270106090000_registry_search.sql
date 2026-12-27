-- Registry search: one search across the registers, run on the server.
-- It runs as the caller (security invoker), so each table's row-level security decides what can be found.
-- Partial words match ("procure" finds "procurement") and part of a reference number is enough.
-- Additive. Rows are checked one by one under row-level security, which is suited to thousands of records
-- per organisation, not millions.

create or replace function public.search_records(p_org uuid, p_query text, p_limit int default 10)
returns table (kind text, id uuid, ref text, title text, detail text, archived boolean, at timestamptz)
language sql stable security invoker set search_path = '' as $$
  with input as (
    select btrim(left(coalesce(p_query, ''), 200)) as text, least(greatest(coalesce(p_limit, 10), 1), 50) as n
  ), q as (
    select
      -- every word must be present, each may be the start of a longer word
      (select to_tsquery('simple', string_agg(quote_literal(w) || ':*', ' & '))
         from regexp_split_to_table(lower(i.text), '[^[:alnum:]]+') w where w <> '') as words,
      '%' || replace(replace(replace(i.text, '\', '\\'), '%', '\%'), '_', '\_') || '%' as part,
      i.n
    from input i where char_length(i.text) >= 2
  )
  (select 'document', d.id, d.file_number, d.title, d.category, d.status = 'Archived', d.updated_at
     from public.documents d, q
    where d.org_id = p_org and d.deleted_at is null and (d.search @@ q.words or d.file_number ilike q.part)
    order by d.updated_at desc limit (select n from q))
  union all
  (select 'correspondence', c.id, c.ref, c.subject, coalesce(c.sender_org, c.sender, c.recipient_org, c.recipient), c.archived, c.date_received
     from public.correspondence c, q
    where c.org_id = p_org and (c.ref ilike q.part or c.external_ref ilike q.part or to_tsvector('simple',
          concat_ws(' ', c.subject, c.sender, c.sender_org, c.recipient, c.recipient_org, c.type, c.notes)) @@ q.words)
    order by c.date_received desc limit (select n from q))
  union all
  (select 'matter', m.id, m.file_number, m.title, m.category, m.archived, m.updated_at
     from public.matters m, q
    where m.org_id = p_org and (m.file_number ilike q.part or to_tsvector('simple', concat_ws(' ', m.title, m.description, m.category)) @@ q.words)
    order by m.updated_at desc limit (select n from q))
  union all
  (select 'meeting', g.id, g.ref, g.title, concat_ws(' · ', g.meeting_date::text, nullif(g.venue, '')), g.archived, g.meeting_date::timestamptz
     from public.meetings g, q
    where g.org_id = p_org and (g.ref ilike q.part or to_tsvector('simple',
          concat_ws(' ', g.title, g.venue, g.description, array_to_string(g.external_orgs, ' '))) @@ q.words)
    order by g.meeting_date desc limit (select n from q))
  union all
  (select 'task', t.id, t.ref, t.title, t.status, t.archived, t.updated_at
     from public.tasks t, q
    where t.org_id = p_org and (t.ref ilike q.part or to_tsvector('simple', concat_ws(' ', t.title, t.description)) @@ q.words)
    order by t.updated_at desc limit (select n from q))
  union all
  (select 'contact', k.id, '', k.name, concat_ws(' · ', nullif(k.position, ''), nullif(k.organisation, '')), false, k.updated_at
     from public.contacts k, q
    where k.org_id = p_org and to_tsvector('simple',
          concat_ws(' ', k.name, k.position, k.organisation, k.email, k.notes, array_to_string(k.tags, ' '))) @@ q.words
    order by k.name limit (select n from q));
$$;

revoke execute on function public.search_records(uuid, text, int) from public, anon;
grant execute on function public.search_records(uuid, text, int) to authenticated;
