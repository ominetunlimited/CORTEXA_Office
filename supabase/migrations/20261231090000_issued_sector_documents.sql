-- Stage 11B-2: sector documents (offer letters, certificates, transcripts, clinical forms) join the issuing register.
-- Each kind belongs to a class, and the class decides who may issue and who may read it. Finance staff do not see
-- offer letters, transcripts or clinical documents merely because they can see invoices.
--   finance  : finance.manage / finance.view
--   people   : hr.manage / hr.view
--   academic : registry.manage or org.manage
--   clinical : documents.sign (the signing authority). Clinical documents keep NO personal details on the server:
--              the register holds the number, date, issuer and PDF fingerprint only.

alter table public.issued_documents drop constraint if exists issued_documents_kind_check;
alter table public.issued_documents add constraint issued_documents_kind_check check (kind in (
  'invoice','proforma','quotation','receipt','donation_receipt','fee_receipt','credit_note','delivery_note','purchase_order','payment_voucher','statement','payment_reminder','acknowledgement',
  'offer_letter','certificate','transcript','medical_certificate','referral_letter'));

create or replace function private.kind_code(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case p_kind when 'invoice' then 'INV' when 'proforma' then 'PRO' when 'quotation' then 'QUO' when 'receipt' then 'RCP'
    when 'donation_receipt' then 'DON' when 'fee_receipt' then 'FEE' when 'credit_note' then 'CRN' when 'delivery_note' then 'DLV'
    when 'purchase_order' then 'PO' when 'payment_voucher' then 'PV' when 'statement' then 'STM' when 'payment_reminder' then 'REM'
    when 'acknowledgement' then 'ACK' when 'offer_letter' then 'OFR' when 'certificate' then 'CRT' when 'transcript' then 'TRN'
    when 'medical_certificate' then 'MCT' when 'referral_letter' then 'REF' end $$;

create or replace function private.kind_class(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case when p_kind in ('invoice','proforma','quotation','receipt','donation_receipt','fee_receipt','credit_note','delivery_note','purchase_order','payment_voucher','statement','payment_reminder','acknowledgement') then 'finance'
              when p_kind = 'offer_letter' then 'people' when p_kind in ('certificate','transcript') then 'academic'
              when p_kind in ('medical_certificate','referral_letter') then 'clinical' end $$;

create or replace function private.can_issue_class(p_org uuid, p_class text) returns boolean language sql stable security definer set search_path = '' as $$
  select case p_class when 'finance' then private.has_permission(p_org, 'finance.manage') when 'people' then private.has_permission(p_org, 'hr.manage')
    when 'academic' then (private.has_permission(p_org, 'registry.manage') or private.has_permission(p_org, 'org.manage'))
    when 'clinical' then private.has_permission(p_org, 'documents.sign') else false end $$;

create or replace function private.can_view_class(p_org uuid, p_class text) returns boolean language sql stable security definer set search_path = '' as $$
  select case p_class when 'finance' then private.has_permission(p_org, 'finance.view') when 'people' then private.has_permission(p_org, 'hr.view')
    when 'academic' then (private.has_permission(p_org, 'registry.manage') or private.has_permission(p_org, 'org.manage'))
    when 'clinical' then private.has_permission(p_org, 'documents.sign') else false end $$;

drop policy if exists issued_documents_read on public.issued_documents;
create policy issued_documents_read on public.issued_documents for select to authenticated
  using (private.can_view_class(org_id, private.kind_class(kind)));

create or replace function public.issue_document(
  p_org uuid, p_kind text, p_template text, p_language text, p_issue_date date, p_client_name text,
  p_currency text, p_total_minor bigint, p_snapshot jsonb)
returns table (id uuid, number text)
language plpgsql security definer set search_path = '' as $$
declare prefix text; tz text; yr int; n int; num text; new_id uuid := gen_random_uuid(); code text; cls text; nm text; snap jsonb; tot bigint;
begin
  code := private.kind_code(p_kind); cls := private.kind_class(p_kind);
  if code is null then raise exception 'unknown document type' using errcode = '22023'; end if;
  if not private.can_issue_class(p_org, cls) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_total_minor is null or p_total_minor < 0 then raise exception 'invalid total' using errcode = '22023'; end if;
  if p_issue_date is null or p_issue_date < current_date - 3660 or p_issue_date > current_date + 3660 then raise exception 'invalid date' using errcode = '22023'; end if;
  nm := btrim(coalesce(p_client_name, '')); snap := coalesce(p_snapshot, '{}'::jsonb); tot := p_total_minor;
  if cls <> 'finance' then tot := 0; end if;                                  -- only finance documents carry money
  if cls = 'clinical' then nm := 'Confidential'; snap := '{}'::jsonb; end if;    -- clinical details are never stored here
  select coalesce(o.ref_prefix, 'ORG'), coalesce(o.timezone, 'UTC') into prefix, tz from public.organisations o where o.id = p_org;
  begin yr := extract(year from (now() at time zone tz))::int; exception when others then yr := extract(year from now())::int; end;
  insert into public.issue_counters as c (org_id, kind, year, last_value) values (p_org, p_kind, yr, 1)
    on conflict (org_id, kind, year) do update set last_value = c.last_value + 1 returning c.last_value into n;
  num := prefix || '/' || code || '/' || yr::text || '/' || lpad(n::text, 4, '0');
  insert into public.issued_documents (id, org_id, kind, number, seq, year, template_id, language, issue_date, client_name, currency_code, total_minor, snapshot, issued_by)
  values (new_id, p_org, p_kind, num, n, yr, left(coalesce(p_template, 'inv-classic'), 40), coalesce(nullif(p_language, ''), 'en'), p_issue_date, nm, p_currency, tot, snap, auth.uid());
  perform private.write_audit(p_org, 'issued_document.issued', 'issued_document', new_id::text,
    case when cls = 'clinical' then jsonb_build_object('kind', p_kind, 'number', num) else jsonb_build_object('kind', p_kind, 'number', num, 'total_minor', tot, 'currency', p_currency) end);
  return query select new_id, num;
end $$;

create or replace function public.record_issued_pdf(p_id uuid, p_sha256 text, p_document_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.issued_documents%rowtype;
begin
  select * into d from public.issued_documents x where x.id = p_id;
  if not found or not private.can_issue_class(d.org_id, private.kind_class(d.kind)) then raise exception 'not allowed' using errcode = '42501'; end if;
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
  if not found or not private.can_issue_class(d.org_id, private.kind_class(d.kind)) then raise exception 'not allowed' using errcode = '42501'; end if;
  if d.status = 'void' then raise exception 'already void' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'give a reason of at least five characters' using errcode = '22023'; end if;
  update public.issued_documents set status = 'void', void_reason = btrim(p_reason), voided_by = auth.uid(), voided_at = now() where id = p_id;
  perform private.write_audit(d.org_id, 'issued_document.voided', 'issued_document', p_id::text,
    case when private.kind_class(d.kind) = 'clinical' then jsonb_build_object('number', d.number) else jsonb_build_object('number', d.number, 'reason', btrim(p_reason)) end);
end $$;

-- the read policy calls these as the signed-in user; the issuing functions call can_issue_class as the definer
revoke all on function private.kind_class(text), private.can_issue_class(uuid, text), private.can_view_class(uuid, text) from public, anon;
grant execute on function private.kind_class(text), private.can_view_class(uuid, text) to authenticated;
revoke all on function private.can_issue_class(uuid, text) from authenticated;
