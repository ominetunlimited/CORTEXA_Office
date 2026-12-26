import { readFileSync } from 'node:fs';
import type { DocInput, DocKind } from '../src/docs/model.ts';
import { FONT_FILES, type FontBytes, type Script } from '../src/docs/render.ts';

export function nodeFonts(): FontBytes {
  const out = {} as FontBytes;
  for (const s of Object.keys(FONT_FILES) as Script[]) {
    const f = (n: string) => new Uint8Array(readFileSync(new URL(`../public/fonts/pdf/${n}`, import.meta.url)));
    out[s] = { regular: f(FONT_FILES[s].regular), bold: f(FONT_FILES[s].bold) };
  }
  return out;
}
export function sample(kind: DocKind, templateId: string, over: Partial<DocInput> = {}): DocInput {
  return {
    kind, templateId, number: `HIP/${kind.slice(0, 3).toUpperCase()}/2026/0042`, issueDate: '2026-12-21', dueDate: '2027-01-20', reference: 'PO 7781',
    currency: { code: 'NGN', symbol: '₦' },
    issuer: { name: 'HipCity Innovation Centre', monogram: 'HIC', address: ['14 Aminu Kano Crescent, Wuse II', 'Abuja, Nigeria'], email: 'office@hipcity.example', phone: '+234 800 000 0000', website: 'hipcity.example', taxId: '12345678-0001' },
    client: { name: 'Ọlámidé Adéyẹmi & Sons Ltd', address: ['Plot 5, Ìbàdàn Road', 'Ọ̀yọ́ State'], email: 'accounts@adeyemi.example', phone: '+234 802 111 2222' },
    lines: [
      { description: 'Housing policy brief: research, drafting and design', detail: 'Delivered as PDF and print-ready file', qty: 1, unitMinor: 450000_00 },
      { description: 'Stakeholder workshop facilitation (Abuja)', qty: 2.5, unit: 'days', unitMinor: 120000_00 },
      { description: 'Printing of 200 copies, A5, full colour', qty: 200, unit: 'pcs', unitMinor: 1250_00 },
      { description: 'Ṣíṣe ìtumọ̀ sí èdè Yorùbá àti Igbo (translation)', qty: 1, unitMinor: 85000_50 },
    ],
    discount: { type: 'percent', value: 5 }, tax: { label: 'VAT', ratePct: 7.5 },
    payment: { method: 'Bank transfer', reference: 'TRF-20261221-88' },
    bankLines: ['Bank: Example Bank Plc', 'Account name: HipCity Innovation Centre', 'Account no.: 0123456789'],
    notes: 'Thank you for your business. Please quote the invoice number when paying.', terms: 'Payment is due within 30 days. Late payments may attract a charge as agreed in the contract.',
    signatory: { name: 'Omini Nfawa', title: 'Director' },
    body: ['Dear Sir or Madam,', 'We write to remind you that invoice HIP/INV/2026/0042 for ₦1,193,750.00 fell due on 20 January 2027 and remains unpaid on our records.', 'If you have already paid, please send us the transfer reference so that we can update the account. Otherwise we would be grateful for payment within seven days.', 'Thank you.'],
    subject: 'Reminder: invoice HIP/INV/2026/0042',
    statementRows: [
      { date: '2026-10-01', description: 'Invoice HIP/INV/2026/0031', debitMinor: 500000_00, creditMinor: 0 },
      { date: '2026-10-15', description: 'Payment received, thank you', debitMinor: 0, creditMinor: 300000_00 },
      { date: '2026-12-21', description: 'Invoice HIP/INV/2026/0042', debitMinor: 1193750_00, creditMinor: 0 },
    ],
    ...over,
  };
}

/** Realistic data for the sector documents (offer letter, certificate, transcript, clinical forms). */
export function sectorSample(kind: DocKind, templateId: string, over: Partial<DocInput> = {}): DocInput {
  const base = sample(kind, templateId, { lines: [], bankLines: undefined, tax: undefined, discount: undefined, payment: undefined, statementRows: undefined, notes: undefined, terms: undefined });
  const person = { name: 'Amina Yusuf Bello', address: ['12 Gwarinpa Estate', 'Abuja'], email: 'amina@example.com', phone: '+234 803 000 1111' };
  switch (kind) {
    case 'offer_letter': return { ...base, client: person, subject: 'Offer of appointment: Programme Officer',
      facts: [{ label: 'Position', value: 'Programme Officer, Housing and Urban Policy' }, { label: 'Reporting to', value: 'Head of Programmes' }, { label: 'Start date', value: '4 January 2027' }, { label: 'Monthly gross pay', value: '₦650,000.00' }, { label: 'Probation', value: 'Six months' }],
      body: ['Dear Ms Bello,', 'Following your interviews, we are pleased to offer you the post above on the terms set out in this letter.', 'Please sign and return a copy by 28 December 2026 to confirm that you accept. Your appointment is subject to satisfactory references and to the organisation’s policies as they apply from time to time.', 'We look forward to working with you.'], signatory: { name: 'Omini Nfawa', title: 'Director' }, ...over };
    case 'certificate': return { ...base, client: { name: 'Ọlámidé Adéyẹmi' }, certificate: { title: 'has successfully completed the Housing Policy Fellowship', detail: 'A twelve-week programme of research, field work and policy writing, completed with distinction.', seal: 'HipCity Innovation Centre', signatories: [{ name: 'Omini Nfawa', title: 'Director' }, { name: 'Dr Ngozi Eze', title: 'Head of Programmes' }] }, ...over };
    case 'transcript': return { ...base, client: { name: 'Chukwuemeka Obi', address: [] },
      facts: [{ label: 'Programme', value: 'B.Sc. Urban and Regional Planning' }, { label: 'Matriculation no.', value: 'URP/2022/0417' }, { label: 'Period covered', value: '2022/2023 to 2023/2024' }],
      transcript: { terms: [{ name: '2022/2023, First semester', courses: [{ code: 'URP 101', title: 'Introduction to Urban Planning', credits: 3, grade: 'A', points: 5 }, { code: 'GST 111', title: 'Communication in English', credits: 2, grade: 'B', points: 4 }, { code: 'MTH 101', title: 'Elementary Mathematics, including a long title that must wrap onto a second line', credits: 3, grade: 'C', points: 3 }] }, { name: '2022/2023, Second semester', courses: [{ code: 'URP 102', title: 'Settlement Geography', credits: 3, grade: 'A', points: 5 }, { code: 'URP 104', title: 'Site Analysis', credits: 2, grade: 'B', points: 4 }] }], gradingKey: 'A 70-100 (5.0), B 60-69 (4.0), C 50-59 (3.0), D 45-49 (2.0), E 40-44 (1.0), F 0-39 (0.0).' },
      signatory: { name: 'Mrs Ifeoma Nwosu', title: 'Registrar', label: 'Registrar' }, notes: 'Not valid without the registrar’s signature and the institution’s seal.', ...over };
    case 'medical_certificate': return { ...base, client: { name: 'Musa Ibrahim', address: [] }, subject: 'Certificate of illness',
      facts: [{ label: 'Age', value: '34 years' }, { label: 'Examined on', value: '21 December 2026' }, { label: 'Advised rest', value: 'Three days, 21 to 23 December 2026' }],
      body: ['I certify that I examined the patient named above and that, in my opinion, the patient is unfit for work for the period stated.', 'This certificate is issued at the patient’s request and contains no diagnosis unless the patient has consented to its inclusion.'], signatory: { name: 'Dr A. Danjuma', title: 'Medical Officer', label: 'Clinician' }, ...over };
    case 'referral_letter': return { ...base, client: { name: 'Hauwa Sani', address: [] }, subject: 'Referral for specialist review',
      facts: [{ label: 'Age', value: '52 years' }, { label: 'Referred to', value: 'Consultant Cardiologist, Federal Medical Centre' }, { label: 'Urgency', value: 'Routine, within four weeks' }],
      body: ['Dear Colleague,', 'Thank you for seeing this patient, who has had intermittent chest tightness on exertion over the past three months.', 'Relevant findings, investigations and current medication are summarised below. Please advise on further management.'], signatory: { name: 'Dr A. Danjuma', title: 'Medical Officer', label: 'Referring clinician' }, ...over };
    case 'payslip': return { ...base, client: { name: 'Amina Yusuf Bello', address: [] }, subject: 'Payslip for December 2026', body: [],
      facts: [{ label: 'Employee no.', value: 'HIC-0042' }, { label: 'Position', value: 'Programme Officer' }, { label: 'Pay period', value: 'December 2026' }],
      payslip: { earnings: [{ label: 'Basic salary', amountMinor: 450000_00 }, { label: 'Housing allowance', amountMinor: 120000_00 }, { label: 'Transport allowance, including a longer description that wraps', amountMinor: 80000_00 }], deductions: [{ label: 'Income tax (PAYE)', amountMinor: 61250_00 }, { label: 'Pension (8%)', amountMinor: 52000_00 }] }, ...over };
    case 'leave_form': return { ...base, client: { name: 'Amina Yusuf Bello', address: [] }, subject: 'Application for leave',
      facts: [{ label: 'Type of leave', value: 'Annual leave' }, { label: 'First day', value: '4 January 2027' }, { label: 'Last day', value: '15 January 2027' }, { label: 'Days requested', value: '10' }],
      body: ['I wish to apply for annual leave for the period stated above and will hand over to Mr Eze before I go.'],
      signoffs: [{ label: 'Employee', name: 'Amina Yusuf Bello' }, { label: 'Line manager' }, { label: 'Human resources' }, { label: 'Approved by' }], ...over };
    case 'employment_letter': return { ...base, client: { name: 'Amina Yusuf Bello', address: [] }, subject: 'Confirmation of employment',
      facts: [{ label: 'Position', value: 'Programme Officer' }, { label: 'Date of appointment', value: '4 January 2027' }],
      body: ['To whom it may concern,', 'This is to confirm that Ms Bello is employed by this organisation in the position stated above.'], signatory: { name: 'Omini Nfawa', title: 'Director' }, ...over };
    case 'admission_letter': return { ...base, client: person, subject: 'Offer of admission',
      facts: [{ label: 'Programme', value: 'B.Sc. Urban and Regional Planning' }, { label: 'Session', value: '2027/2028' }, { label: 'Date to accept by', value: '30 June 2027' }],
      body: ['Dear Ms Bello,', 'We are pleased to offer you a place on the programme above, subject to the conditions in this letter.'], signatory: { name: 'Mrs Ifeoma Nwosu', title: 'Registrar' }, ...over };
    case 'honour_certificate': return { ...base, client: { name: 'Dr Ngozi Eze' }, certificate: { title: 'is hereby honoured for twenty years of distinguished service', detail: 'With the gratitude of the board, staff and members.', seal: 'HipCity Innovation Centre', signatories: [{ name: 'Omini Nfawa', title: 'Director' }] }, ...over };
    default: return sample(kind, templateId, over);
  }
}
