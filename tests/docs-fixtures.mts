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
