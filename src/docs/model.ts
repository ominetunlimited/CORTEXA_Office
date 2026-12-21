/* CORTEXA issued documents: the data model, money arithmetic and amount in words.
   Everything here is pure (no browser, no PDF library), so it is tested directly.
   All money is held as whole minor units (kobo, cents) to avoid floating point errors. */

export type DocKind =
  | 'invoice' | 'proforma' | 'quotation' | 'receipt' | 'donation_receipt' | 'fee_receipt'
  | 'credit_note' | 'delivery_note' | 'purchase_order' | 'payment_voucher'
  | 'statement' | 'payment_reminder' | 'acknowledgement';

export interface KindInfo {
  kind: DocKind; title: string; short: string; family: 'items' | 'statement' | 'letter';
  priced: boolean;                       // shows prices and totals
  numberLabel: string;                   // "Invoice no."
  partyLabel: string;                    // heading above the client block
  dateLabel: string; dueLabel?: string;
  hint: string;                          // one line for the picker
  numberCode: string;                    // used in suggested numbers
  shows: { payment?: boolean; bank?: boolean; signature?: boolean; words?: boolean; paidStamp?: boolean };
}

export const KINDS: Record<DocKind, KindInfo> = {
  invoice: { kind: 'invoice', title: 'Invoice', short: 'Invoice', family: 'items', priced: true, numberLabel: 'Invoice no.', partyLabel: 'Billed to', dateLabel: 'Issued', dueLabel: 'Due', hint: 'Request payment for goods or services.', numberCode: 'INV', shows: { bank: true, words: true } },
  proforma: { kind: 'proforma', title: 'Proforma invoice', short: 'Proforma', family: 'items', priced: true, numberLabel: 'Proforma no.', partyLabel: 'Prepared for', dateLabel: 'Issued', dueLabel: 'Valid until', hint: 'A preliminary invoice before the sale is confirmed.', numberCode: 'PRO', shows: { bank: true, words: true } },
  quotation: { kind: 'quotation', title: 'Quotation', short: 'Quotation', family: 'items', priced: true, numberLabel: 'Quote no.', partyLabel: 'Quoted to', dateLabel: 'Issued', dueLabel: 'Valid until', hint: 'A priced offer the client can accept.', numberCode: 'QUO', shows: { signature: true, words: true } },
  receipt: { kind: 'receipt', title: 'Receipt', short: 'Receipt', family: 'items', priced: true, numberLabel: 'Receipt no.', partyLabel: 'Received from', dateLabel: 'Date', hint: 'Confirm that a payment was received.', numberCode: 'RCP', shows: { payment: true, signature: true, words: true, paidStamp: true } },
  donation_receipt: { kind: 'donation_receipt', title: 'Donation receipt', short: 'Donation', family: 'items', priced: true, numberLabel: 'Receipt no.', partyLabel: 'Received from', dateLabel: 'Date', hint: 'Acknowledge a gift to a church, NGO or foundation.', numberCode: 'DON', shows: { payment: true, signature: true, words: true } },
  fee_receipt: { kind: 'fee_receipt', title: 'Fee receipt', short: 'Fee receipt', family: 'items', priced: true, numberLabel: 'Receipt no.', partyLabel: 'Received from', dateLabel: 'Date', hint: 'Confirm school, training or membership fees paid.', numberCode: 'FEE', shows: { payment: true, signature: true, words: true, paidStamp: true } },
  credit_note: { kind: 'credit_note', title: 'Credit note', short: 'Credit note', family: 'items', priced: true, numberLabel: 'Credit note no.', partyLabel: 'Credited to', dateLabel: 'Issued', hint: 'Reduce or cancel an invoice already issued.', numberCode: 'CRN', shows: { words: true } },
  delivery_note: { kind: 'delivery_note', title: 'Delivery note', short: 'Delivery note', family: 'items', priced: false, numberLabel: 'Delivery no.', partyLabel: 'Delivered to', dateLabel: 'Delivered', hint: 'List what was delivered, with a signature on receipt.', numberCode: 'DLV', shows: { signature: true } },
  purchase_order: { kind: 'purchase_order', title: 'Purchase order', short: 'Purchase order', family: 'items', priced: true, numberLabel: 'PO no.', partyLabel: 'Supplier', dateLabel: 'Ordered', dueLabel: 'Deliver by', hint: 'Order goods or services from a supplier.', numberCode: 'PO', shows: { signature: true, words: true } },
  payment_voucher: { kind: 'payment_voucher', title: 'Payment voucher', short: 'Voucher', family: 'items', priced: true, numberLabel: 'Voucher no.', partyLabel: 'Paid to', dateLabel: 'Date', hint: 'Record a payment made, with approval signatures.', numberCode: 'PV', shows: { payment: true, signature: true, words: true } },
  statement: { kind: 'statement', title: 'Statement of account', short: 'Statement', family: 'statement', priced: true, numberLabel: 'Statement no.', partyLabel: 'Account of', dateLabel: 'Statement date', hint: 'Show what a client has been billed, has paid and owes.', numberCode: 'STM', shows: {} },
  payment_reminder: { kind: 'payment_reminder', title: 'Payment reminder', short: 'Reminder', family: 'letter', priced: false, numberLabel: 'Ref.', partyLabel: 'To', dateLabel: 'Date', hint: 'A courteous reminder about an overdue invoice.', numberCode: 'REM', shows: { signature: true } },
  acknowledgement: { kind: 'acknowledgement', title: 'Acknowledgement of receipt', short: 'Acknowledgement', family: 'letter', priced: false, numberLabel: 'Ref.', partyLabel: 'To', dateLabel: 'Date', hint: 'Confirm that documents or a letter were received.', numberCode: 'ACK', shows: { signature: true } },
};
export const KIND_LIST: KindInfo[] = Object.values(KINDS);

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

export function formatMoney(minor: number, c: Currency): string {
  const neg = minor < 0; const a = Math.abs(minor);
  const whole = Math.floor(a / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${c.symbol}${whole}.${String(a % 100).padStart(2, '0')}`;
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion'];
function below1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100; const parts: string[] = [];
  if (h) parts.push(`${ONES[h]} hundred`);
  if (r) {
    const t = r < 20 ? ONES[r] : TENS[Math.floor(r / 10)] + (r % 10 ? `-${ONES[r % 10]}` : '');
    parts.push(h ? `and ${t}` : t);
  }
  return parts.join(' ');
}
export function numberToWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n >= 1e15) throw new RangeError('Amount is outside the range that can be written in words.');
  if (n === 0) return 'zero';
  const groups: string[] = []; let i = 0; let rest = n;
  while (rest > 0) { const g = rest % 1000; if (g) groups.unshift(`${below1000(g)}${SCALES[i] ? ' ' + SCALES[i] : ''}`); rest = Math.floor(rest / 1000); i++; }
  /* British usage: "one thousand and fifty" when the last group has no hundreds */
  return groups.map((g, k) => (k === groups.length - 1 && groups.length > 1 && !/hundred/.test(g) && !/^and /.test(g) ? `and ${g}` : g)).join(', ').replace(', and ', ' and ');
}

const NAMES: Record<string, { major: [string, string]; minor: [string, string] }> = {
  NGN: { major: ['naira', 'naira'], minor: ['kobo', 'kobo'] },
  GHS: { major: ['cedi', 'cedis'], minor: ['pesewa', 'pesewas'] },
  KES: { major: ['shilling', 'shillings'], minor: ['cent', 'cents'] },
  UGX: { major: ['shilling', 'shillings'], minor: ['cent', 'cents'] },
  TZS: { major: ['shilling', 'shillings'], minor: ['cent', 'cents'] },
  ZAR: { major: ['rand', 'rand'], minor: ['cent', 'cents'] },
  USD: { major: ['dollar', 'dollars'], minor: ['cent', 'cents'] },
  GBP: { major: ['pound', 'pounds'], minor: ['penny', 'pence'] },
  EUR: { major: ['euro', 'euros'], minor: ['cent', 'cents'] },
  XOF: { major: ['CFA franc', 'CFA francs'], minor: ['centime', 'centimes'] },
  XAF: { major: ['CFA franc', 'CFA francs'], minor: ['centime', 'centimes'] },
};
/** "Twelve thousand, five hundred naira and fifty kobo only" for an amount in minor units. */
export function amountInWords(minor: number, c: Currency): string {
  const a = Math.abs(Math.round(minor)); const w = Math.floor(a / 100), f = a % 100;
  const nm = NAMES[c.code] ?? { major: [c.code, c.code], minor: ['minor unit', 'minor units'] };
  const maj = `${numberToWords(w)} ${w === 1 ? nm.major[0] : nm.major[1]}`;
  const text = f ? `${maj} and ${numberToWords(f)} ${f === 1 ? nm.minor[0] : nm.minor[1]}` : maj;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} only`;
}

/** Problems that stop a document being issued. Empty means it can be produced. */
export function validateInput(d: DocInput): string[] {
  const e: string[] = []; const info = KINDS[d.kind];
  if (!d.number.trim()) e.push(`${info.numberLabel} is required.`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.issueDate)) e.push('The date is not valid.');
  if (!d.client.name.trim()) e.push('The client name is required.');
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
  if (info.family === 'letter' && !(d.body?.some((p) => p.trim()))) e.push('The letter needs some text.');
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
