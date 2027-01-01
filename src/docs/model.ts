import { hasWords, wordsFor, type WordsLang } from './words.ts';

/* CORTEXA issued documents: the data model, money arithmetic and amount in words.
   Everything here is pure (no browser, no PDF library), so it is tested directly.
   All money is held as whole minor units (kobo, cents) to avoid floating point errors. */

export type DocKind =
  | 'invoice' | 'proforma' | 'quotation' | 'receipt' | 'donation_receipt' | 'fee_receipt'
  | 'credit_note' | 'debit_note' | 'delivery_note' | 'purchase_order' | 'payment_voucher'
  | 'statement' | 'payment_reminder' | 'acknowledgement'
  | 'invitation' | 'memo' | 'circular' | 'meeting_notice' | 'press_release'
  | 'board_resolution' | 'tender_notice' | 'contract_award' | 'nda' | 'quality_form'
  | 'offer_letter' | 'clearance_letter' | 'reference_letter'
  | 'certificate' | 'transcript' | 'medical_certificate' | 'referral_letter' | 'discharge_summary'
  | 'payslip' | 'leave_form' | 'employment_letter' | 'admission_letter' | 'honour_certificate';

/** Who may issue and read each class of document. The database enforces the same classes. */
export type DocClass = 'finance' | 'people' | 'academic' | 'clinical';

export interface KindInfo {
  kind: DocKind; title: string; short: string; family: 'items' | 'statement' | 'letter' | 'certificate' | 'transcript'; docClass: DocClass;
  nameNoun: string;                      // what the named person is called in messages: client, candidate, student, patient
  priced: boolean;                       // shows prices and totals
  numberLabel: string;                   // "Invoice no."
  partyLabel: string;                    // heading above the client block
  dateLabel: string; dueLabel?: string;
  hint: string;                          // one line for the picker
  numberCode: string;                    // used in suggested numbers
  shows: { payment?: boolean; bank?: boolean; signature?: boolean; words?: boolean; paidStamp?: boolean };
}

export const KINDS: Record<DocKind, KindInfo> = {
  invoice: { kind: 'invoice', title: 'Invoice', short: 'Invoice', family: 'items', docClass: 'finance', nameNoun: 'client', priced: true, numberLabel: 'Invoice no.', partyLabel: 'Billed to', dateLabel: 'Issued', dueLabel: 'Due', hint: 'Request payment for goods or services.', numberCode: 'INV', shows: { bank: true, words: true } },
  proforma: { kind: 'proforma', title: 'Proforma invoice', short: 'Proforma', family: 'items', docClass: 'finance', nameNoun: 'client', priced: true, numberLabel: 'Proforma no.', partyLabel: 'Prepared for', dateLabel: 'Issued', dueLabel: 'Valid until', hint: 'A preliminary invoice before the sale is confirmed.', numberCode: 'PRO', shows: { bank: true, words: true } },
  quotation: { kind: 'quotation', title: 'Quotation', short: 'Quotation', family: 'items', docClass: 'finance', nameNoun: 'client', priced: true, numberLabel: 'Quote no.', partyLabel: 'Quoted to', dateLabel: 'Issued', dueLabel: 'Valid until', hint: 'A priced offer the client can accept.', numberCode: 'QUO', shows: { signature: true, words: true } },
  receipt: { kind: 'receipt', title: 'Receipt', short: 'Receipt', family: 'items', docClass: 'finance', nameNoun: 'client', priced: true, numberLabel: 'Receipt no.', partyLabel: 'Received from', dateLabel: 'Date', hint: 'Confirm that a payment was received.', numberCode: 'RCP', shows: { payment: true, signature: true, words: true, paidStamp: true } },
  donation_receipt: { kind: 'donation_receipt', title: 'Donation receipt', short: 'Donation', family: 'items', docClass: 'finance', nameNoun: 'client', priced: true, numberLabel: 'Receipt no.', partyLabel: 'Received from', dateLabel: 'Date', hint: 'Acknowledge a gift to a church, NGO or foundation.', numberCode: 'DON', shows: { payment: true, signature: true, words: true } },
  fee_receipt: { kind: 'fee_receipt', title: 'Fee receipt', short: 'Fee receipt', family: 'items', docClass: 'finance', nameNoun: 'client', priced: true, numberLabel: 'Receipt no.', partyLabel: 'Received from', dateLabel: 'Date', hint: 'Confirm school, training or membership fees paid.', numberCode: 'FEE', shows: { payment: true, signature: true, words: true, paidStamp: true } },
  credit_note: { kind: 'credit_note', title: 'Credit note', short: 'Credit note', family: 'items', docClass: 'finance', nameNoun: 'client', priced: true, numberLabel: 'Credit note no.', partyLabel: 'Credited to', dateLabel: 'Issued', hint: 'Reduce or cancel an invoice already issued.', numberCode: 'CRN', shows: { words: true } },
  delivery_note: { kind: 'delivery_note', title: 'Delivery note', short: 'Delivery note', family: 'items', docClass: 'finance', nameNoun: 'client', priced: false, numberLabel: 'Delivery no.', partyLabel: 'Delivered to', dateLabel: 'Delivered', hint: 'List what was delivered, with a signature on receipt.', numberCode: 'DLV', shows: { signature: true } },
  purchase_order: { kind: 'purchase_order', title: 'Purchase order', short: 'Purchase order', family: 'items', docClass: 'finance', nameNoun: 'client', priced: true, numberLabel: 'PO no.', partyLabel: 'Supplier', dateLabel: 'Ordered', dueLabel: 'Deliver by', hint: 'Order goods or services from a supplier.', numberCode: 'PO', shows: { signature: true, words: true } },
  payment_voucher: { kind: 'payment_voucher', title: 'Payment voucher', short: 'Voucher', family: 'items', docClass: 'finance', nameNoun: 'client', priced: true, numberLabel: 'Voucher no.', partyLabel: 'Paid to', dateLabel: 'Date', hint: 'Record a payment made, with approval signatures.', numberCode: 'PV', shows: { payment: true, signature: true, words: true } },
  statement: { kind: 'statement', title: 'Statement of account', short: 'Statement', family: 'statement', docClass: 'finance', nameNoun: 'client', priced: true, numberLabel: 'Statement no.', partyLabel: 'Account of', dateLabel: 'Statement date', hint: 'Show what a client has been billed, has paid and owes.', numberCode: 'STM', shows: {} },
  payment_reminder: { kind: 'payment_reminder', title: 'Payment reminder', short: 'Reminder', family: 'letter', docClass: 'finance', nameNoun: 'client', priced: false, numberLabel: 'Ref.', partyLabel: 'To', dateLabel: 'Date', hint: 'A courteous reminder about an overdue invoice.', numberCode: 'REM', shows: { signature: true } },
  acknowledgement: { kind: 'acknowledgement', title: 'Acknowledgement of receipt', short: 'Acknowledgement', family: 'letter', docClass: 'finance', nameNoun: 'client', priced: false, numberLabel: 'Ref.', partyLabel: 'To', dateLabel: 'Date', hint: 'Confirm that documents or a letter were received.', numberCode: 'ACK', shows: { signature: true } },
  offer_letter: { kind: 'offer_letter', title: 'Offer letter', short: 'Offer letter', family: 'letter', docClass: 'people', nameNoun: 'candidate', priced: false, numberLabel: 'Ref.', partyLabel: 'Offered to', dateLabel: 'Date', hint: 'Offer a post, with the key terms set out clearly.', numberCode: 'OFR', shows: { signature: true } },
  certificate: { kind: 'certificate', title: 'Certificate', short: 'Certificate', family: 'certificate', docClass: 'academic', nameNoun: 'recipient', priced: false, numberLabel: 'Certificate no.', partyLabel: 'Awarded to', dateLabel: 'Date', hint: 'Completion, achievement, membership or appreciation. Landscape A4.', numberCode: 'CRT', shows: { signature: true } },
  transcript: { kind: 'transcript', title: 'Academic transcript', short: 'Transcript', family: 'transcript', docClass: 'academic', nameNoun: 'student', priced: false, numberLabel: 'Transcript no.', partyLabel: 'Student', dateLabel: 'Date issued', hint: 'Courses, credits and grades by term, with GPA worked out for you.', numberCode: 'TRN', shows: { signature: true } },
  medical_certificate: { kind: 'medical_certificate', title: 'Medical certificate', short: 'Medical certificate', family: 'letter', docClass: 'clinical', nameNoun: 'patient', priced: false, numberLabel: 'Certificate no.', partyLabel: 'Patient', dateLabel: 'Date', hint: 'Certify illness, fitness or rest. For a licensed clinician to complete.', numberCode: 'MCT', shows: { signature: true } },
  referral_letter: { kind: 'referral_letter', title: 'Referral letter', short: 'Referral', family: 'letter', docClass: 'clinical', nameNoun: 'patient', priced: false, numberLabel: 'Ref.', partyLabel: 'Patient', dateLabel: 'Date', hint: 'Refer a patient to another clinician or service. For a licensed clinician to complete.', numberCode: 'REF', shows: { signature: true } },
  payslip: { kind: 'payslip', title: 'Payslip', short: 'Payslip', family: 'letter', docClass: 'people', nameNoun: 'employee', priced: false, numberLabel: 'Ref.', partyLabel: 'Employee', dateLabel: 'Pay date', hint: 'Earnings, deductions and net pay for one pay period. Amounts are never stored on the server.', numberCode: 'PSL', shows: { words: true } },
  leave_form: { kind: 'leave_form', title: 'Leave application', short: 'Leave form', family: 'letter', docClass: 'people', nameNoun: 'employee', priced: false, numberLabel: 'Ref.', partyLabel: 'Employee', dateLabel: 'Date', hint: 'A leave request with the dates and the approval lines for each officer who signs.', numberCode: 'LVE', shows: {} },
  employment_letter: { kind: 'employment_letter', title: 'Employment letter', short: 'Employment letter', family: 'letter', docClass: 'people', nameNoun: 'employee', priced: false, numberLabel: 'Ref.', partyLabel: 'Issued to', dateLabel: 'Date', hint: 'Confirmation of employment, experience or a reference.', numberCode: 'EMP', shows: { signature: true } },
  admission_letter: { kind: 'admission_letter', title: 'Admission letter', short: 'Admission letter', family: 'letter', docClass: 'academic', nameNoun: 'student', priced: false, numberLabel: 'Ref.', partyLabel: 'Admitted student', dateLabel: 'Date', hint: 'Offer a place on a programme, with the terms and the date to accept.', numberCode: 'ADM', shows: { signature: true } },
  honour_certificate: { kind: 'honour_certificate', title: 'Certificate of honour', short: 'Honour certificate', family: 'certificate', docClass: 'academic', nameNoun: 'recipient', priced: false, numberLabel: 'Certificate no.', partyLabel: 'Awarded to', dateLabel: 'Date', hint: 'Honour an award, long service or distinguished conduct. Landscape or portrait A4.', numberCode: 'HON', shows: { signature: true } },
  debit_note: { kind: 'debit_note', title: 'Debit note', short: 'Debit note', family: 'items', docClass: 'finance', nameNoun: 'client', priced: true, numberLabel: 'Debit note no.', partyLabel: 'Debited to', dateLabel: 'Issued', hint: 'Charge an upward adjustment or additional fee against an existing account.', numberCode: 'DBN', shows: { bank: true, words: true } },
  invitation: { kind: 'invitation', title: 'Formal invitation', short: 'Invitation', family: 'letter', docClass: 'people', nameNoun: 'guest', priced: false, numberLabel: 'Invite ref.', partyLabel: 'Invited', dateLabel: 'Date', hint: 'Invite stakeholders, guests, interviewees or committee members to an event or sitting.', numberCode: 'INVIT', shows: { signature: true } },
  memo: { kind: 'memo', title: 'Official memorandum', short: 'Memo', family: 'letter', docClass: 'people', nameNoun: 'recipient', priced: false, numberLabel: 'Memo ref.', partyLabel: 'To', dateLabel: 'Date', hint: 'Internal or cross-departmental official memorandum.', numberCode: 'MEMO', shows: { signature: true } },
  circular: { kind: 'circular', title: 'Circular / official notice', short: 'Circular', family: 'letter', docClass: 'people', nameNoun: 'recipient', priced: false, numberLabel: 'Circular no.', partyLabel: 'Distribution', dateLabel: 'Date', hint: 'Organisation-wide circular, directive or policy notice.', numberCode: 'CIR', shows: { signature: true } },
  meeting_notice: { kind: 'meeting_notice', title: 'Notice of meeting', short: 'Meeting notice', family: 'letter', docClass: 'people', nameNoun: 'member', priced: false, numberLabel: 'Notice ref.', partyLabel: 'To', dateLabel: 'Date', hint: 'Formal summons for a board, committee, council or management meeting with agenda.', numberCode: 'MTG', shows: { signature: true } },
  press_release: { kind: 'press_release', title: 'Official press release', short: 'Press release', family: 'letter', docClass: 'people', nameNoun: 'media outlet', priced: false, numberLabel: 'Release ref.', partyLabel: 'For release to', dateLabel: 'Date', hint: 'Approved public statement or media communication.', numberCode: 'PR', shows: { signature: true } },
  board_resolution: { kind: 'board_resolution', title: 'Board resolution', short: 'Resolution', family: 'letter', docClass: 'people', nameNoun: 'authority', priced: false, numberLabel: 'Resolution no.', partyLabel: 'Certified for', dateLabel: 'Date', hint: 'Certified extract of a board, council or executive resolution.', numberCode: 'RES', shows: { signature: true } },
  tender_notice: { kind: 'tender_notice', title: 'Request for proposal / tender notice', short: 'Tender notice', family: 'letter', docClass: 'finance', nameNoun: 'bidder', priced: false, numberLabel: 'Tender no.', partyLabel: 'Issued to', dateLabel: 'Date', dueLabel: 'Closing date', hint: 'Formal procurement invitation to tender or request for quotation.', numberCode: 'RFP', shows: { signature: true } },
  contract_award: { kind: 'contract_award', title: 'Letter of contract award', short: 'Award letter', family: 'letter', docClass: 'finance', nameNoun: 'contractor', priced: false, numberLabel: 'Award ref.', partyLabel: 'Awarded to', dateLabel: 'Date', hint: 'Official notification of successful tender and contract award.', numberCode: 'AWD', shows: { signature: true } },
  nda: { kind: 'nda', title: 'Non-disclosure agreement', short: 'NDA', family: 'letter', docClass: 'people', nameNoun: 'counterparty', priced: false, numberLabel: 'Ref.', partyLabel: 'Between / To', dateLabel: 'Date', hint: 'Confidentiality undertaking with dual sign-off lines.', numberCode: 'NDA', shows: { signature: true } },
  clearance_letter: { kind: 'clearance_letter', title: 'Clearance certificate / letter', short: 'Clearance', family: 'letter', docClass: 'people', nameNoun: 'person', priced: false, numberLabel: 'Clearance no.', partyLabel: 'Cleared', dateLabel: 'Date', hint: 'Confirm completion of departmental, asset or financial clearance.', numberCode: 'CLR', shows: { signature: true } },
  reference_letter: { kind: 'reference_letter', title: 'Reference & recommendation letter', short: 'Reference', family: 'letter', docClass: 'people', nameNoun: 'candidate', priced: false, numberLabel: 'Ref.', partyLabel: 'Regarding', dateLabel: 'Date', hint: 'Formal recommendation or character/employment reference.', numberCode: 'REC', shows: { signature: true } },
  quality_form: { kind: 'quality_form', title: 'Quality / inspection report', short: 'Quality form', family: 'letter', docClass: 'finance', nameNoun: 'supplier / unit', priced: false, numberLabel: 'QA ref.', partyLabel: 'Inspected', dateLabel: 'Date', hint: 'Goods inspection, compliance check or quality sign-off form.', numberCode: 'QA', shows: { signature: true } },
  discharge_summary: { kind: 'discharge_summary', title: 'Discharge summary', short: 'Discharge summary', family: 'letter', docClass: 'clinical', nameNoun: 'patient', priced: false, numberLabel: 'Summary no.', partyLabel: 'Patient', dateLabel: 'Discharge date', hint: 'Structured clinical discharge summary for a licensed clinician to complete.', numberCode: 'DSC', shows: { signature: true } },
};
export const KIND_LIST: KindInfo[] = Object.values(KINDS);
/** Receipts are small slips (A5). Every other document, certificates included, is A4. */
export type Paper = 'A5' | 'A4';
export const paperFor = (kind: DocKind): Paper => (kind === 'receipt' || kind === 'donation_receipt' || kind === 'fee_receipt' ? 'A5' : 'A4');
export type WatermarkStyle = 'none' | 'logo' | 'monogram' | 'text' | 'tile';
export interface Watermark { style: WatermarkStyle; text?: string; opacity?: number }
export const CLASS_LABEL: Record<DocClass, string> = { finance: 'Finance', people: 'People and HR', academic: 'Education and records', clinical: 'Clinical' };

export interface Party { name: string; address?: string[]; email?: string; phone?: string; taxId?: string }
export interface Line { description: string; detail?: string; qty: number; unit?: string; unitMinor: number }
export interface StatementRow { date: string; description: string; debitMinor: number; creditMinor: number }
export interface Currency { code: string; symbol: string }

export interface Issuer extends Party {
  monogram: string;                      // used when there is no logo image
  logo?: { bytes: Uint8Array; type: 'png' | 'jpg' };
  website?: string;
}

export interface DocInput {
  kind: DocKind;
  language?: string;                     // printed wording; the organisation's language unless overridden
  templateId: string;
  number: string;
  issueDate: string;                     // yyyy-mm-dd
  dueDate?: string;
  reference?: string;                    // client PO, invoice being credited, matter and so on
  currency: Currency;
  issuer: Issuer;
  accent?: string;                       // #rrggbb, defaults to the template's colour
  client: Party;
  lines: Line[];
  statementRows?: StatementRow[];
  discount?: { type: 'percent' | 'amount'; value: number };   // percent as 0 to 100, amount in minor units
  tax?: { label: string; ratePct: number; inclusive?: boolean };
  payment?: { method?: string; reference?: string; paidMinor?: number };
  bankLines?: string[];                   // "Bank: ...", "Account name: ...", "Account no.: ..."
  notes?: string;
  terms?: string;
  body?: string[];                       // paragraphs for letters
  subject?: string;                      // letter subject
  signatory?: { name?: string; title?: string; label?: string };
  watermark?: Watermark;                  // faint mark behind the content, set once in the administration settings
  footerNote?: string;                    // organisation line printed in every footer
  payslip?: { earnings: PayItem[]; deductions: PayItem[] };   // never stored on the server
  esign?: ESign;                                            // electronic signature stamp (not a certified digital signature)
  signoffs?: { label: string; name?: string }[];            // approval lines under a form: line manager, HR, director
  facts?: { label: string; value: string }[];     // key terms or particulars shown as a small table (offer, referral, medical certificate)
  certificate?: { orientation?: 'landscape' | 'portrait'; lead?: string; title: string; detail?: string; seal?: string; signatories: { name?: string; title?: string }[] };
  transcript?: { terms: TranscriptTerm[]; gradingKey?: string };
}
export interface ESign { name: string; title?: string; at: string; fingerprint: string; image?: { bytes: Uint8Array; type: 'png' | 'jpg' } }
export interface PayItem { label: string; amountMinor: number }
export function payslipTotals(p: { earnings: PayItem[]; deductions: PayItem[] }): { gross: number; deductions: number; net: number } {
  const g = p.earnings.reduce((a, i) => a + i.amountMinor, 0); const d = p.deductions.reduce((a, i) => a + i.amountMinor, 0); return { gross: g, deductions: d, net: g - d };
}
export interface CourseRow { code: string; title: string; credits: number; grade: string; points: number }
export interface TranscriptTerm { name: string; courses: CourseRow[] }

/** Grade point average for one term and cumulatively. Points are whatever scale the institution uses (4.0, 5.0, 10). */
export function transcriptStats(terms: TranscriptTerm[]): { perTerm: { credits: number; gpa: number }[]; credits: number; cgpa: number } {
  const calc = (cs: CourseRow[]) => { const cr = cs.reduce((a, c) => a + c.credits, 0); const q = cs.reduce((a, c) => a + c.credits * c.points, 0); return { credits: cr, gpa: cr > 0 ? Math.round((q / cr) * 100) / 100 : 0 }; };
  const all = calc(terms.flatMap((t) => t.courses));
  return { perTerm: terms.map((t) => calc(t.courses)), credits: all.credits, cgpa: all.gpa };
}

export interface Totals { subtotal: number; discount: number; taxable: number; tax: number; total: number; paid: number; balance: number }

const q3 = (n: number) => Math.round(n * 1000);
export const lineTotal = (l: Line): number => Math.round((q3(l.qty) * l.unitMinor) / 1000);

export function computeTotals(input: Pick<DocInput, 'lines' | 'discount' | 'tax' | 'payment'>): Totals {
  const subtotal = input.lines.reduce((s, l) => s + lineTotal(l), 0);
  let discount = 0;
  if (input.discount && input.discount.value > 0) {
    discount = input.discount.type === 'percent' ? Math.round((subtotal * Math.min(100, input.discount.value)) / 100) : Math.min(subtotal, Math.round(input.discount.value));
  }
  const afterDiscount = subtotal - discount;
  let tax = 0, total = afterDiscount, taxable = afterDiscount;
  const rate = input.tax && input.tax.ratePct > 0 ? input.tax.ratePct : 0;
  if (rate > 0) {
    if (input.tax!.inclusive) { taxable = Math.round(afterDiscount / (1 + rate / 100)); tax = afterDiscount - taxable; }
    else { tax = Math.round((afterDiscount * rate) / 100); total = afterDiscount + tax; }
  }
  const paid = Math.max(0, Math.round(input.payment?.paidMinor ?? 0));
  return { subtotal, discount, taxable, tax, total, paid, balance: total - paid };
}

/** Converts what a person types ("12,500.50") into minor units. Returns null for anything that is not a plain amount. */
export function parseMoney(text: string): number | null {
  const t = text.replace(/[,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [w, f = ''] = t.split('.');
  return Number(w) * 100 + Number((f + '00').slice(0, 2));
}

const SEP: Record<string, { group: string; dec: string; after: boolean }> = {
  en: { group: ',', dec: '.', after: false }, sw: { group: ',', dec: '.', after: false },
  fr: { group: ' ', dec: ',', after: true }, es: { group: '.', dec: ',', after: true }, pt: { group: '.', dec: ',', after: true }, de: { group: '.', dec: ',', after: true },
};
/** "₦12,500.50" in English, "12 500,50 ₦" in French. Separators are fixed per language so every device prints the same. */
export function formatMoney(minor: number, c: Currency, lang = 'en'): string {
  const f = SEP[lang.slice(0, 2)] ?? SEP.en; const neg = minor < 0; const a = Math.abs(minor);
  const whole = Math.floor(a / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, f.group);
  const num = `${whole}${f.dec}${String(a % 100).padStart(2, '0')}`;
  return f.after ? `${neg ? '-' : ''}${num} ${c.symbol}` : `${neg ? '-' : ''}${c.symbol}${num}`;
}

import { wordsEn } from './words.ts';
export const numberToWords = wordsEn;

interface CurName { major: [string, string]; minor: [string, string] }
const same = (x: string): [string, string] => [x, x];
const NAMES: Record<WordsLang, Record<string, CurName>> = {
  en: {
    NGN: { major: same('naira'), minor: same('kobo') }, GHS: { major: ['cedi', 'cedis'], minor: ['pesewa', 'pesewas'] }, KES: { major: ['shilling', 'shillings'], minor: ['cent', 'cents'] },
    UGX: { major: ['shilling', 'shillings'], minor: ['cent', 'cents'] }, TZS: { major: ['shilling', 'shillings'], minor: ['cent', 'cents'] }, ZAR: { major: same('rand'), minor: ['cent', 'cents'] },
    USD: { major: ['dollar', 'dollars'], minor: ['cent', 'cents'] }, GBP: { major: ['pound', 'pounds'], minor: ['penny', 'pence'] }, EUR: { major: ['euro', 'euros'], minor: ['cent', 'cents'] },
    XOF: { major: ['CFA franc', 'CFA francs'], minor: ['centime', 'centimes'] }, XAF: { major: ['CFA franc', 'CFA francs'], minor: ['centime', 'centimes'] },
  },
  fr: {
    NGN: { major: same('naira'), minor: same('kobo') }, GHS: { major: ['cedi', 'cedis'], minor: ['pesewa', 'pesewas'] }, EUR: { major: ['euro', 'euros'], minor: ['centime', 'centimes'] },
    USD: { major: ['dollar', 'dollars'], minor: ['cent', 'cents'] }, XOF: { major: ['franc CFA', 'francs CFA'], minor: ['centime', 'centimes'] }, XAF: { major: ['franc CFA', 'francs CFA'], minor: ['centime', 'centimes'] },
    ZAR: { major: same('rand'), minor: ['cent', 'cents'] }, GBP: { major: ['livre sterling', 'livres sterling'], minor: ['penny', 'pence'] }, CDF: { major: ['franc congolais', 'francs congolais'], minor: ['centime', 'centimes'] },
  },
  es: {
    EUR: { major: ['euro', 'euros'], minor: ['céntimo', 'céntimos'] }, USD: { major: ['dólar', 'dólares'], minor: ['centavo', 'centavos'] }, NGN: { major: same('naira'), minor: same('kobo') },
    MXN: { major: ['peso', 'pesos'], minor: ['centavo', 'centavos'] },
  },
  pt: {
    EUR: { major: ['euro', 'euros'], minor: ['cêntimo', 'cêntimos'] }, BRL: { major: ['real', 'reais'], minor: ['centavo', 'centavos'] }, USD: { major: ['dólar', 'dólares'], minor: ['centavo', 'centavos'] },
    NGN: { major: same('naira'), minor: same('kobo') }, MZN: { major: ['metical', 'meticais'], minor: ['centavo', 'centavos'] }, AOA: { major: ['kwanza', 'kwanzas'], minor: ['cêntimo', 'cêntimos'] },
  },
};
const JOIN: Record<WordsLang, { and: string; only: string }> = { en: { and: 'and', only: 'only' }, fr: { and: 'et', only: '' }, es: { and: 'con', only: '' }, pt: { and: 'e', only: '' } };

/** "Twelve thousand, five hundred naira only" for an amount in minor units. Null when the language has no tested wording. */
export function amountInWordsFor(minor: number, c: Currency, lang = 'en'): string | null {
  const l = lang.slice(0, 2); if (!hasWords(l)) return null;
  const a = Math.abs(Math.round(minor)); const w = Math.floor(a / 100), f = a % 100;
  const nm = NAMES[l][c.code] ?? { major: same(c.code), minor: same(l === 'en' ? 'minor units' : '') };
  const unit = (n: number, pair: [string, string]) => (n === 1 ? pair[0] : pair[1]);
  /* French and Spanish say "un euro", "un dólar"; "millions of" takes "de" in French and Spanish */
  const deWord = (l === 'fr' || l === 'es' || l === 'pt') && w >= 1000000 && w % 1000000 === 0 ? ' de' : '';
  const maj = `${wordsFor(l, w)}${deWord} ${unit(w, nm.major)}`;
  const text = f ? `${maj} ${JOIN[l].and} ${wordsFor(l, f)} ${nm.minor[0] ? unit(f, nm.minor) : ''}`.trim() : maj;
  const cap = `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
  return JOIN[l].only ? `${cap} ${JOIN[l].only}` : cap;
}
export const amountInWords = (minor: number, c: Currency): string => amountInWordsFor(minor, c, 'en')!;

/** Problems that stop a document being issued. Empty means it can be produced. */
export function validateInput(d: DocInput): string[] {
  const e: string[] = []; const info = KINDS[d.kind];
  if (!d.number.trim()) e.push(`${info.numberLabel} is required.`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.issueDate)) e.push('The date is not valid.');
  if (!d.client.name.trim()) e.push(`The ${info.nameNoun} name is required.`);
  if (!d.issuer.name.trim()) e.push('The organisation name is required.');
  if (info.family === 'items') {
    if (!d.lines.length) e.push('Add at least one line.');
    d.lines.forEach((l, i) => {
      if (!l.description.trim()) e.push(`Line ${i + 1} needs a description.`);
      if (!(l.qty > 0)) e.push(`Line ${i + 1} needs a quantity above zero.`);
      if (!Number.isFinite(l.unitMinor) || l.unitMinor < 0) e.push(`Line ${i + 1} has an invalid price.`);
    });
    if (d.tax && (d.tax.ratePct < 0 || d.tax.ratePct > 100)) e.push('The tax rate must be between 0 and 100.');
    if (d.discount && d.discount.type === 'percent' && (d.discount.value < 0 || d.discount.value > 100)) e.push('The discount must be between 0 and 100 per cent.');
  }
  if (info.family === 'statement' && !(d.statementRows?.length)) e.push('Add at least one statement row.');
  if (info.family === 'letter' && d.kind !== 'payslip' && !(d.body?.some((p) => p.trim()))) e.push('The letter needs some text.');
  if (d.kind === 'payslip') {
    if (!d.payslip?.earnings.some((i) => i.label.trim() && i.amountMinor > 0)) e.push('Add at least one earning.');
    for (const i of [...(d.payslip?.earnings ?? []), ...(d.payslip?.deductions ?? [])]) if (!Number.isFinite(i.amountMinor) || i.amountMinor < 0) e.push(`"${i.label || 'An item'}" has an invalid amount.`);
    if (d.payslip && payslipTotals(d.payslip).net < 0) e.push('Deductions are larger than earnings.');
  }
  if (info.family === 'certificate') {
    if (!d.certificate?.title.trim()) e.push('The certificate needs a title line, for example the programme or achievement.');
    if (!d.certificate?.signatories.some((x) => x.name?.trim())) e.push('Add at least one signatory.');
  }
  if (info.family === 'transcript') {
    const cs = d.transcript?.terms.flatMap((t) => t.courses) ?? [];
    if (!cs.length) e.push('Add at least one course.');
    cs.forEach((c, i) => { if (!c.title.trim()) e.push(`Course ${i + 1} needs a title.`); if (!(c.credits >= 0) || !Number.isFinite(c.credits)) e.push(`Course ${i + 1} has invalid credits.`); if (!Number.isFinite(c.points) || c.points < 0) e.push(`Course ${i + 1} has invalid grade points.`); });
  }
  if (d.accent && !/^#[0-9a-fA-F]{6}$/.test(d.accent)) e.push('The accent colour must look like #0B2A5B.');
  return e;
}

const SETTLED_KINDS: DocKind[] = ['receipt', 'donation_receipt', 'fee_receipt', 'payment_voucher'];
/** Totals as printed. A receipt or voucher with no stated payment is taken as paid in full. */
export function resolveTotals(d: DocInput): Totals {
  const t = computeTotals(d);
  if (SETTLED_KINDS.includes(d.kind) && d.payment?.paidMinor === undefined) return { ...t, paid: t.total, balance: 0 };
  return t;
}
