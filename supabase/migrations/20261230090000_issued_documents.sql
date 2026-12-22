-- Stage 11B: the issuing register (invoices, receipts and other client-facing documents),
-- letterhead settings and the organisation language.
-- Numbers are allocated by the database, atomically, per organisation, document kind and year, so two
-- people issuing at the same moment can never receive the same number. Issued documents are never
-- edited or deleted; a mistake is voided with a reason and replaced.

create table public.issue_counters (
  org_id     uuid not null references public.organisations(id) on delete cascade,
  kind       text not null,
  year       int  not null,
  last_value int  not null default 0,
  primary key (org_id, kind, year)
);
alter table public.issue_counters enable row level security;
revoke all on public.issue_counters from anon, authenticated;

create table public.issued_documents (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organisations(id) on delete cascade,
  kind          text not null check (kind in ('invoice','proforma','quotation','receipt','donation_receipt','fee_receipt','credit_note','delivery_note','purchase_order','payment_voucher','statement','payment_reminder','acknowledgement')),
  number        text not null check (char_length(number) between 3 and 80),
  seq           int  not null,
  year          int  not null,
  template_id   text not null check (char_length(template_id) between 1 and 40),
  language      text not null default 'en' check (language ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  issue_date    date not null,
  client_name   text not null check (char_length(btrim(client_name)) between 1 and 200),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  total_minor   bigint not null check (total_minor >= 0),
  snapshot      jsonb not null check (pg_column_size(snapshot) <= 65536),
  status        text not null default 'issued' check (status in ('issued','void')),
  void_reason   text,
  voided_by     uuid references auth.users(id),
  voided_at     timestamptz,
  pdf_sha256    text check (pdf_sha256 is null or pdf_sha256 ~ '^[0-9a-f]{64}$'),
  document_id   uuid references public.documents(id),
  issued_by     uuid not null references auth.users(id),
  issued_at     timestamptz not null default now(),
  unique (org_id, kind, number),
  unique (org_id, kind, year, seq)
);
create index issued_documents_org_idx on public.issued_documents (org_id, issued_at desc);
alter table public.issued_documents enable row level security;
revoke all on public.issued_documents from anon, authenticated;
grant select on public.issued_documents to authenticated;
create policy issued_documents_read on public.issued_documents for select to authenticated
  using (private.has_permission(org_id, 'finance.view'));

-- Nothing about an issued document may change except through the RPCs below (status, hash, link).
create or replace function private.issued_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'issued documents cannot be deleted; void them instead' using errcode = '42501'; end if;
  if new.org_id <> old.org_id or new.kind <> old.kind or new.number <> old.number or new.seq <> old.seq or new.year <> old.year
     or new.snapshot <> old.snapshot or new.total_minor <> old.total_minor or new.issued_by <> old.issued_by or new.issue_date <> old.issue_date
     or new.client_name <> old.client_name or new.currency_code <> old.currency_code or new.template_id <> old.template_id then
    raise exception 'an issued document cannot be edited' using errcode = '42501';
  end if;
  if old.status = 'void' then raise exception 'a void document cannot be changed' using errcode = '42501'; end if;
  if old.pdf_sha256 is not null and new.pdf_sha256 is distinct from old.pdf_sha256 then raise exception 'the recorded PDF cannot be replaced' using errcode = '42501'; end if;
  return new;
end $$;
create trigger issued_documents_guard before update or delete on public.issued_documents
  for each row execute function private.issued_guard();

create table public.org_letterhead (
  org_id        uuid primary key references public.organisations(id) on delete cascade,
  bank_lines    text[] not null default '{}' check (cardinality(bank_lines) <= 8),
  tax_label     text   not null default 'Tax' check (char_length(tax_label) between 1 and 20),
  tax_rate      numeric(5,2) not null default 0 check (tax_rate between 0 and 100),
  tax_inclusive boolean not null default false,
  tax_id        text check (tax_id is null or char_length(tax_id) <= 40),
  terms         text check (terms is null or char_length(terms) <= 1000),
  notes         text check (notes is null or char_length(notes) <= 600),
  signer_name   text check (signer_name is null or char_length(signer_name) <= 80),
  signer_title  text check (signer_title is null or char_length(signer_title) <= 80),
  accent        text check (accent is null or accent ~ '^#[0-9a-fA-F]{6}$'),
  template_id   text check (template_id is null or char_length(template_id) <= 40),
  updated_by    uuid references auth.users(id),
  updated_at    timestamptz not null default now()
);
alter table public.org_letterhead enable row level security;
revoke all on public.org_letterhead from anon, authenticated;
grant select on public.org_letterhead to authenticated;
create policy org_letterhead_read on public.org_letterhead for select to authenticated
  using (private.has_permission(org_id, 'finance.view'));

create or replace function private.kind_code(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case p_kind when 'invoice' then 'INV' when 'proforma' then 'PRO' when 'quotation' then 'QUO' when 'receipt' then 'RCP'
    when 'donation_receipt' then 'DON' when 'fee_receipt' then 'FEE' when 'credit_note' then 'CRN' when 'delivery_note' then 'DLV'
    when 'purchase_order' then 'PO' when 'payment_voucher' then 'PV' when 'statement' then 'STM' when 'payment_reminder' then 'REM'
    when 'acknowledgement' then 'ACK' end $$;

-- Issue: allocates the number and records the document. The PDF is built with this number, then recorded.
create or replace function public.issue_document(
  p_org uuid, p_kind text, p_template text, p_language text, p_issue_date date, p_client_name text,
  p_currency text, p_total_minor bigint, p_snapshot jsonb)
returns table (id uuid, number text)
language plpgsql security definer set search_path = '' as $$
declare prefix text; tz text; yr int; n int; num text; new_id uuid := gen_random_uuid(); code text;
begin
  if not private.has_permission(p_org, 'finance.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  code := private.kind_code(p_kind);
  if code is null then raise exception 'unknown document type' using errcode = '22023'; end if;
  if p_total_minor is null or p_total_minor < 0 then raise exception 'invalid total' using errcode = '22023'; end if;
  if p_issue_date is null or p_issue_date < current_date - 3660 or p_issue_date > current_date + 3660 then raise exception 'invalid date' using errcode = '22023'; end if;
  select coalesce(o.ref_prefix, 'ORG'), coalesce(o.timezone, 'UTC') into prefix, tz from public.organisations o where o.id = p_org;
  begin yr := extract(year from (now() at time zone tz))::int; exception when others then yr := extract(year from now())::int; end;
  insert into public.issue_counters as c (org_id, kind, year, last_value) values (p_org, p_kind, yr, 1)
    on conflict (org_id, kind, year) do update set last_value = c.last_value + 1 returning c.last_value into n;
  num := prefix || '/' || code || '/' || yr::text || '/' || lpad(n::text, 4, '0');
  insert into public.issued_documents (id, org_id, kind, number, seq, year, template_id, language, issue_date, client_name, currency_code, total_minor, snapshot, issued_by)
  values (new_id, p_org, p_kind, num, n, yr, left(coalesce(p_template, 'inv-classic'), 40), coalesce(nullif(p_language, ''), 'en'), p_issue_date, btrim(p_client_name), p_currency, p_total_minor, coalesce(p_snapshot, '{}'::jsonb), auth.uid());
  perform private.write_audit(p_org, 'issued_document.issued', 'issued_document', new_id::text, jsonb_build_object('kind', p_kind, 'number', num, 'total_minor', p_total_minor, 'currency', p_currency));
  return query select new_id, num;
end $$;

create or replace function public.record_issued_pdf(p_id uuid, p_sha256 text, p_document_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.issued_documents%rowtype;
begin
  select * into d from public.issued_documents x where x.id = p_id;
  if not found or not private.has_permission(d.org_id, 'finance.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if d.pdf_sha256 is not null then raise exception 'the PDF is already recorded' using errcode = '42501'; end if;
  if p_document_id is not null and not exists (select 1 from public.documents x where x.id = p_document_id and x.org_id = d.org_id) then raise exception 'unknown document' using errcode = '22023'; end if;
  update public.issued_documents set pdf_sha256 = p_sha256, document_id = p_document_id where id = p_id;
  perform private.write_audit(d.org_id, 'issued_document.pdf_recorded', 'issued_document', p_id::text, jsonb_build_object('sha256', p_sha256));
end $$;

create or replace function public.void_issued_document(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.issued_documents%rowtype;
begin
  select * into d from public.issued_documents x where x.id = p_id;
  if not found or not private.has_permission(d.org_id, 'finance.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if d.status = 'void' then raise exception 'already void' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'give a reason of at least five characters' using errcode = '22023'; end if;
  update public.issued_documents set status = 'void', void_reason = btrim(p_reason), voided_by = auth.uid(), voided_at = now() where id = p_id;
  perform private.write_audit(d.org_id, 'issued_document.voided', 'issued_document', p_id::text, jsonb_build_object('number', d.number, 'reason', btrim(p_reason)));
end $$;

create or replace function public.save_letterhead(p_org uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare banks text[];
begin
  if not (private.has_permission(p_org, 'finance.manage') or private.has_permission(p_org, 'org.manage')) then raise exception 'not allowed' using errcode = '42501'; end if;
  banks := coalesce((select array_agg(left(btrim(x), 120)) from jsonb_array_elements_text(coalesce(p_data->'bank_lines', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
  insert into public.org_letterhead as l (org_id, bank_lines, tax_label, tax_rate, tax_inclusive, tax_id, terms, notes, signer_name, signer_title, accent, template_id, updated_by, updated_at)
  values (p_org, banks, coalesce(nullif(btrim(p_data->>'tax_label'), ''), 'Tax'), coalesce(nullif(p_data->>'tax_rate', '')::numeric, 0), coalesce((p_data->>'tax_inclusive')::boolean, false),
          nullif(btrim(p_data->>'tax_id'), ''), nullif(btrim(p_data->>'terms'), ''), nullif(btrim(p_data->>'notes'), ''), nullif(btrim(p_data->>'signer_name'), ''), nullif(btrim(p_data->>'signer_title'), ''),
          nullif(p_data->>'accent', ''), nullif(p_data->>'template_id', ''), auth.uid(), now())
  on conflict (org_id) do update set bank_lines = excluded.bank_lines, tax_label = excluded.tax_label, tax_rate = excluded.tax_rate, tax_inclusive = excluded.tax_inclusive, tax_id = excluded.tax_id,
    terms = excluded.terms, notes = excluded.notes, signer_name = excluded.signer_name, signer_title = excluded.signer_title, accent = excluded.accent, template_id = excluded.template_id,
    updated_by = auth.uid(), updated_at = now();
  perform private.write_audit(p_org, 'letterhead.saved', 'org_letterhead', p_org::text, '{}'::jsonb);
end $$;

create or replace function public.set_org_language(p_org uuid, p_language text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_language !~ '^[a-z]{2}(-[A-Z]{2})?$' then raise exception 'invalid language' using errcode = '22023'; end if;
  update public.organisations set language = p_language where id = p_org;
  perform private.write_audit(p_org, 'org.language_changed', 'organisation', p_org::text, jsonb_build_object('language', p_language));
end $$;

revoke all on function public.issue_document(uuid, text, text, text, date, text, text, bigint, jsonb), public.record_issued_pdf(uuid, text, uuid),
  public.void_issued_document(uuid, text), public.save_letterhead(uuid, jsonb), public.set_org_language(uuid, text) from public, anon;
grant execute on function public.issue_document(uuid, text, text, text, date, text, text, bigint, jsonb), public.record_issued_pdf(uuid, text, uuid),
  public.void_issued_document(uuid, text), public.save_letterhead(uuid, jsonb), public.set_org_language(uuid, text) to authenticated;
revoke all on function private.issued_guard(), private.kind_code(text) from public, anon, authenticated;
