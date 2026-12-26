-- Stage 11C: more institutional documents, organisation document branding, electronic signature stamps and emailing.
--  * New kinds: payslip, leave_form, employment_letter (people), admission_letter, honour_certificate (academic).
--    A payslip keeps NO amounts and no snapshot on the server: the register holds the number, date and employee name only.
--  * org_doc_branding: watermark style, footer line and default designs, set once in the administration settings (org.manage).
--  * user_signatures: each person's own saved signature image, readable and writable by that person alone.
--  * esignature stamps: recorded against the issued document by someone holding documents.sign, once, and audited.
--  * emailing an issued PDF: the Edge Function asks the database whether the caller may, and the database counts and audits it.

alter table public.issued_documents drop constraint if exists issued_documents_kind_check;
alter table public.issued_documents add constraint issued_documents_kind_check check (kind in (
  'invoice','proforma','quotation','receipt','donation_receipt','fee_receipt','credit_note','delivery_note','purchase_order','payment_voucher','statement','payment_reminder','acknowledgement',
  'offer_letter','certificate','transcript','medical_certificate','referral_letter',
  'payslip','leave_form','employment_letter','admission_letter','honour_certificate'));

create or replace function private.kind_code(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case p_kind when 'invoice' then 'INV' when 'proforma' then 'PRO' when 'quotation' then 'QUO' when 'receipt' then 'RCP'
    when 'donation_receipt' then 'DON' when 'fee_receipt' then 'FEE' when 'credit_note' then 'CRN' when 'delivery_note' then 'DLV'
    when 'purchase_order' then 'PO' when 'payment_voucher' then 'PV' when 'statement' then 'STM' when 'payment_reminder' then 'REM'
    when 'acknowledgement' then 'ACK' when 'offer_letter' then 'OFR' when 'certificate' then 'CRT' when 'transcript' then 'TRN'
    when 'medical_certificate' then 'MCT' when 'referral_letter' then 'REF'
    when 'payslip' then 'PSL' when 'leave_form' then 'LVE' when 'employment_letter' then 'EMP' when 'admission_letter' then 'ADM' when 'honour_certificate' then 'HON' end $$;

create or replace function private.kind_class(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case when p_kind in ('invoice','proforma','quotation','receipt','donation_receipt','fee_receipt','credit_note','delivery_note','purchase_order','payment_voucher','statement','payment_reminder','acknowledgement') then 'finance'
              when p_kind in ('offer_letter','payslip','leave_form','employment_letter') then 'people'
              when p_kind in ('certificate','transcript','admission_letter','honour_certificate') then 'academic'
              when p_kind in ('medical_certificate','referral_letter') then 'clinical' end $$;

-- issue_document: as before, and a payslip keeps no snapshot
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
  if cls <> 'finance' then tot := 0; end if;
  if cls = 'clinical' then nm := 'Confidential'; snap := '{}'::jsonb; end if;
  if p_kind = 'payslip' then snap := '{}'::jsonb; end if;                       -- pay amounts are never stored here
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

/* ---------- document branding ---------- */
create table public.org_doc_branding (
  org_id            uuid primary key references public.organisations(id) on delete cascade,
  watermark_style   text not null default 'none' check (watermark_style in ('none','logo','monogram','text','tile')),
  watermark_text    text check (watermark_text is null or char_length(watermark_text) <= 40),
  watermark_opacity numeric(3,2) not null default 0.08 check (watermark_opacity between 0.03 and 0.25),
  footer_note       text check (footer_note is null or char_length(footer_note) <= 140),
  default_templates jsonb not null default '{}'::jsonb check (jsonb_typeof(default_templates) = 'object' and pg_column_size(default_templates) < 1000),
  updated_by        uuid references auth.users(id),
  updated_at        timestamptz not null default now()
);
alter table public.org_doc_branding enable row level security;
revoke all on public.org_doc_branding from anon, authenticated;
grant select on public.org_doc_branding to authenticated;
create policy org_doc_branding_read on public.org_doc_branding for select to authenticated using (private.is_active_member(org_id));

create or replace function public.save_doc_branding(p_org uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare st text; op numeric; dt jsonb := '{}'::jsonb; k text;
begin
  if not private.has_permission(p_org, 'org.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  st := coalesce(nullif(p_data->>'watermark_style', ''), 'none');
  if st not in ('none','logo','monogram','text','tile') then raise exception 'unknown watermark style' using errcode = '22023'; end if;
  op := coalesce(nullif(p_data->>'watermark_opacity', '')::numeric, 0.08);
  if op < 0.03 or op > 0.25 then raise exception 'opacity must be between 0.03 and 0.25' using errcode = '22023'; end if;
  if jsonb_typeof(p_data->'default_templates') = 'object' then
    for k in select jsonb_object_keys(p_data->'default_templates') loop
      if k in ('invoice','receipt','letter','certificate') and char_length(coalesce(p_data->'default_templates'->>k, '')) between 1 and 40 then
        dt := dt || jsonb_build_object(k, p_data->'default_templates'->>k);
      end if;
    end loop;
  end if;
  insert into public.org_doc_branding as b (org_id, watermark_style, watermark_text, watermark_opacity, footer_note, default_templates, updated_by, updated_at)
  values (p_org, st, nullif(left(btrim(coalesce(p_data->>'watermark_text', '')), 40), ''), op, nullif(left(btrim(coalesce(p_data->>'footer_note', '')), 140), ''), dt, auth.uid(), now())
  on conflict (org_id) do update set watermark_style = excluded.watermark_style, watermark_text = excluded.watermark_text, watermark_opacity = excluded.watermark_opacity,
    footer_note = excluded.footer_note, default_templates = excluded.default_templates, updated_by = auth.uid(), updated_at = now();
  perform private.write_audit(p_org, 'doc_branding.saved', 'org_doc_branding', p_org::text, jsonb_build_object('watermark', st));
end $$;

/* ---------- personal signature image ---------- */
create table public.user_signatures (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  image      text not null check (image like 'data:image/png;base64,%' and char_length(image) <= 200000),
  updated_at timestamptz not null default now()
);
alter table public.user_signatures enable row level security;
revoke all on public.user_signatures from anon, authenticated;
grant select on public.user_signatures to authenticated;
create policy user_signatures_own on public.user_signatures for select to authenticated using (user_id = auth.uid());

create or replace function public.save_my_signature(p_image text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_image is null then delete from public.user_signatures where user_id = auth.uid(); return; end if;
  if p_image not like 'data:image/png;base64,%' or char_length(p_image) > 200000 then raise exception 'the signature must be a PNG image under 150 KB' using errcode = '22023'; end if;
  insert into public.user_signatures (user_id, image, updated_at) values (auth.uid(), p_image, now())
    on conflict (user_id) do update set image = excluded.image, updated_at = now();
end $$;

/* ---------- electronic signature stamp ---------- */
alter table public.issued_documents
  add column esigned_by uuid references auth.users(id), add column esigned_at timestamptz, add column esign_fingerprint text
    check (esign_fingerprint is null or esign_fingerprint ~ '^[0-9a-f]{64}$');

create or replace function public.record_esignature(p_id uuid, p_fingerprint text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare d public.issued_documents%rowtype; t timestamptz := now();
begin
  select * into d from public.issued_documents x where x.id = p_id;
  if not found or not private.can_issue_class(d.org_id, private.kind_class(d.kind)) or not private.has_permission(d.org_id, 'documents.sign') then raise exception 'not allowed' using errcode = '42501'; end if;
  if d.status <> 'issued' then raise exception 'a void document cannot be signed' using errcode = '22023'; end if;
  if d.esigned_at is not null then raise exception 'this document already carries an electronic signature' using errcode = '42501'; end if;
  if p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' then raise exception 'invalid fingerprint' using errcode = '22023'; end if;
  update public.issued_documents set esigned_by = auth.uid(), esigned_at = t, esign_fingerprint = p_fingerprint where id = p_id;
  perform private.write_audit(d.org_id, 'issued_document.esigned', 'issued_document', p_id::text, jsonb_build_object('number', d.number, 'fingerprint', p_fingerprint));
  return t;
end $$;

/* ---------- emailing an issued PDF ---------- */
create or replace function public.authorise_issued_email(p_id uuid)
returns table (org_id uuid, number text, kind text, org_name text)
language plpgsql security definer set search_path = '' as $$
declare d public.issued_documents%rowtype; sent int;
begin
  select * into d from public.issued_documents x where x.id = p_id;
  if not found or not private.can_issue_class(d.org_id, private.kind_class(d.kind)) then raise exception 'not allowed' using errcode = '42501'; end if;
  if d.status <> 'issued' then raise exception 'a void document cannot be emailed' using errcode = '22023'; end if;
  if private.kind_class(d.kind) in ('clinical') then raise exception 'clinical documents are not emailed from CORTEXA' using errcode = '42501'; end if;
  select count(*) into sent from public.audit_log a where a.org_id = d.org_id and a.actor_id = auth.uid() and a.action = 'issued_document.emailed' and a.created_at > now() - interval '1 hour';
  if sent >= 30 then raise exception 'too many emails in the last hour; try again later' using errcode = '54000'; end if;
  return query select d.org_id, d.number, d.kind, (select o.name from public.organisations o where o.id = d.org_id);
end $$;

create or replace function public.record_issued_email(p_id uuid, p_to text)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.issued_documents%rowtype;
begin
  select * into d from public.issued_documents x where x.id = p_id;
  if not found or not private.can_issue_class(d.org_id, private.kind_class(d.kind)) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.write_audit(d.org_id, 'issued_document.emailed', 'issued_document', p_id::text, jsonb_build_object('number', d.number, 'to_domain', split_part(coalesce(p_to, ''), '@', 2)));
end $$;

revoke all on function public.save_doc_branding(uuid, jsonb), public.save_my_signature(text), public.record_esignature(uuid, text),
  public.authorise_issued_email(uuid), public.record_issued_email(uuid, text) from public, anon;
grant execute on function public.save_doc_branding(uuid, jsonb), public.save_my_signature(text), public.record_esignature(uuid, text),
  public.authorise_issued_email(uuid), public.record_issued_email(uuid, text) to authenticated;
