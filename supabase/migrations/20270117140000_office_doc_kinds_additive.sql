-- Additive migration: expand issued_documents kinds to cover all standard office,
-- governance, procurement, HR, academic, and clinical document types.
-- Safe to run repeatedly; preserves all existing issued documents and RLS policies.

alter table public.issued_documents drop constraint if exists issued_documents_kind_check;
alter table public.issued_documents add constraint issued_documents_kind_check check (kind in (
  'invoice','proforma','quotation','receipt','donation_receipt','fee_receipt',
  'credit_note','debit_note','delivery_note','purchase_order','payment_voucher',
  'statement','payment_reminder','acknowledgement',
  'tender_notice','contract_award','quality_form',
  'offer_letter','payslip','leave_form','employment_letter',
  'invitation','memo','circular','meeting_notice','press_release',
  'board_resolution','nda','clearance_letter','reference_letter',
  'certificate','transcript','admission_letter','honour_certificate',
  'medical_certificate','referral_letter','discharge_summary'
));

create or replace function private.kind_code(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case p_kind
    when 'invoice' then 'INV'
    when 'proforma' then 'PRO'
    when 'quotation' then 'QUO'
    when 'receipt' then 'RCP'
    when 'donation_receipt' then 'DON'
    when 'fee_receipt' then 'FEE'
    when 'credit_note' then 'CRN'
    when 'debit_note' then 'DBN'
    when 'delivery_note' then 'DLV'
    when 'purchase_order' then 'PO'
    when 'payment_voucher' then 'PV'
    when 'statement' then 'STM'
    when 'payment_reminder' then 'REM'
    when 'acknowledgement' then 'ACK'
    when 'tender_notice' then 'RFP'
    when 'contract_award' then 'AWD'
    when 'quality_form' then 'QA'
    when 'offer_letter' then 'OFR'
    when 'payslip' then 'PSL'
    when 'leave_form' then 'LVE'
    when 'employment_letter' then 'EMP'
    when 'invitation' then 'INVIT'
    when 'memo' then 'MEMO'
    when 'circular' then 'CIR'
    when 'meeting_notice' then 'MTG'
    when 'press_release' then 'PR'
    when 'board_resolution' then 'RES'
    when 'nda' then 'NDA'
    when 'clearance_letter' then 'CLR'
    when 'reference_letter' then 'REC'
    when 'certificate' then 'CRT'
    when 'transcript' then 'TRN'
    when 'admission_letter' then 'ADM'
    when 'honour_certificate' then 'HON'
    when 'medical_certificate' then 'MCT'
    when 'referral_letter' then 'REF'
    when 'discharge_summary' then 'DSC'
  end
$$;

create or replace function private.kind_class(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case
    when p_kind in (
      'invoice','proforma','quotation','receipt','donation_receipt','fee_receipt',
      'credit_note','debit_note','delivery_note','purchase_order','payment_voucher',
      'statement','payment_reminder','acknowledgement',
      'tender_notice','contract_award','quality_form'
    ) then 'finance'
    when p_kind in (
      'offer_letter','payslip','leave_form','employment_letter',
      'invitation','memo','circular','meeting_notice','press_release',
      'board_resolution','nda','clearance_letter','reference_letter'
    ) then 'people'
    when p_kind in (
      'certificate','transcript','admission_letter','honour_certificate'
    ) then 'academic'
    when p_kind in (
      'medical_certificate','referral_letter','discharge_summary'
    ) then 'clinical'
  end
$$;
