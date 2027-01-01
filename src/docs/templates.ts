/* The template catalogue. Twenty designs, ten for invoices and the invoice family, ten for receipts and
   the receipt family. They are different layouts (header, table, totals and footer treatments), all drawn
   by one engine so every one of them handles long tables, page breaks, any currency and any alphabet. */
import type { DocKind } from './model.ts';

export type HeaderStyle = 'classic' | 'bar' | 'centered' | 'split' | 'sidebar' | 'boxed';
export type TableStyle = 'underline' | 'filled' | 'grid' | 'zebra' | 'plain';
export type TotalsStyle = 'right' | 'box' | 'band';
export type FooterStyle = 'rule' | 'band' | 'none';

export type TemplateFamily = 'invoice' | 'receipt' | 'letter' | 'certificate';
export type CertFrame = 'double' | 'corners' | 'band' | 'seal' | 'thin';
export interface TemplateStyle {
  id: string; name: string; family: TemplateFamily; description: string;
  header: HeaderStyle; table: TableStyle; totals: TotalsStyle; footer: FooterStyle;
  accent: string; compact?: boolean; amountBox?: boolean; stamp?: boolean; signatureFrame?: boolean;
  frame?: CertFrame;                     // certificates only
}

export const TEMPLATES: TemplateStyle[] = [
  { id: 'inv-classic', name: 'Classic', family: 'invoice', description: 'Logo left, title right, ruled table. Safe for any office.', header: 'classic', table: 'underline', totals: 'right', footer: 'rule', accent: '#0B2A5B' },
  { id: 'inv-modern-bar', name: 'Modern bar', family: 'invoice', description: 'A full-width colour band carries the title.', header: 'bar', table: 'filled', totals: 'right', footer: 'rule', accent: '#0B3D91' },
  { id: 'inv-minimal', name: 'Minimal', family: 'invoice', description: 'Quiet and spare, no fills. Prints well in black and white.', header: 'classic', table: 'plain', totals: 'right', footer: 'none', accent: '#1F2937' },
  { id: 'inv-boxed', name: 'Boxed grid', family: 'invoice', description: 'Every cell ruled, like a traditional trade invoice.', header: 'boxed', table: 'grid', totals: 'box', footer: 'rule', accent: '#0B2A5B' },
  { id: 'inv-ledger', name: 'Ledger', family: 'invoice', description: 'Banded rows that are easy to follow across a long list.', header: 'classic', table: 'zebra', totals: 'right', footer: 'rule', accent: '#0F5C4D' },
  { id: 'inv-split', name: 'Split header', family: 'invoice', description: 'Organisation on the left, a large invoice number on the right.', header: 'split', table: 'underline', totals: 'box', footer: 'rule', accent: '#4A2C7A' },
  { id: 'inv-sidebar', name: 'Side stripe', family: 'invoice', description: 'A slim colour stripe down the left edge.', header: 'sidebar', table: 'underline', totals: 'right', footer: 'none', accent: '#0A6C8B' },
  { id: 'inv-compact', name: 'Compact', family: 'invoice', description: 'Smaller type and tighter rows for invoices with many lines.', header: 'classic', table: 'zebra', totals: 'right', footer: 'rule', accent: '#0B2A5B', compact: true },
  { id: 'inv-letterhead', name: 'Letterhead', family: 'invoice', description: 'Centred organisation block, like official stationery.', header: 'centered', table: 'underline', totals: 'right', footer: 'rule', accent: '#7A1F2B' },
  { id: 'inv-bold-total', name: 'Bold total', family: 'invoice', description: 'The amount due sits in a solid colour band.', header: 'bar', table: 'plain', totals: 'band', footer: 'band', accent: '#B4531A' },

  { id: 'rcp-classic', name: 'Classic receipt', family: 'receipt', description: 'Clear receipt with amount in words and a signature line.', header: 'classic', table: 'underline', totals: 'right', footer: 'rule', accent: '#0B2A5B', amountBox: true },
  { id: 'rcp-paid', name: 'Paid stamp', family: 'receipt', description: 'A PAID mark across the receipt.', header: 'classic', table: 'plain', totals: 'right', footer: 'rule', accent: '#0F5C4D', stamp: true },
  { id: 'rcp-bar', name: 'Modern bar', family: 'receipt', description: 'Colour band header with the amount received highlighted.', header: 'bar', table: 'filled', totals: 'box', footer: 'rule', accent: '#0B3D91', amountBox: true },
  { id: 'rcp-boxed', name: 'Boxed', family: 'receipt', description: 'Ruled grid with a signature frame.', header: 'boxed', table: 'grid', totals: 'box', footer: 'rule', accent: '#0B2A5B', signatureFrame: true },
  { id: 'rcp-minimal', name: 'Minimal receipt', family: 'receipt', description: 'Plain and economical, ideal for thermal-style counters.', header: 'centered', table: 'plain', totals: 'right', footer: 'none', accent: '#1F2937', compact: true },
  { id: 'rcp-ledger', name: 'Ledger receipt', family: 'receipt', description: 'Banded rows and a highlighted amount received.', header: 'classic', table: 'zebra', totals: 'right', footer: 'rule', accent: '#0F5C4D', amountBox: true },
  { id: 'rcp-split', name: 'Split receipt', family: 'receipt', description: 'Large receipt number on the right, amount box below.', header: 'split', table: 'underline', totals: 'box', footer: 'rule', accent: '#4A2C7A', amountBox: true },
  { id: 'rcp-sidebar', name: 'Side stripe', family: 'receipt', description: 'Slim colour stripe with a paid stamp.', header: 'sidebar', table: 'underline', totals: 'right', footer: 'none', accent: '#0A6C8B', stamp: true },
  { id: 'rcp-letterhead', name: 'Letterhead receipt', family: 'receipt', description: 'Centred stationery style for churches, schools and foundations.', header: 'centered', table: 'underline', totals: 'right', footer: 'rule', accent: '#7A1F2B', amountBox: true, signatureFrame: true },
  { id: 'rcp-bold', name: 'Bold amount', family: 'receipt', description: 'The amount received sits in a solid colour band.', header: 'bar', table: 'plain', totals: 'band', footer: 'band', accent: '#B4531A', amountBox: true },
  /* letters, offers, transcripts and clinical forms */
  { id: 'let-classic', name: 'Classic letter', family: 'letter', description: 'Logo left, title right, ruled tables. Suits offers, transcripts and clinical letters.', header: 'classic', table: 'underline', totals: 'right', footer: 'rule', accent: '#0B2A5B' },
  { id: 'let-bar', name: 'Colour band', family: 'letter', description: 'A full-width band carries the organisation and document title.', header: 'bar', table: 'filled', totals: 'right', footer: 'rule', accent: '#0B2A5B' },
  { id: 'let-letterhead', name: 'Letterhead', family: 'letter', description: 'Centred organisation block, like official stationery.', header: 'centered', table: 'underline', totals: 'right', footer: 'rule', accent: '#0F5C4D' },
  { id: 'let-minimal', name: 'Minimal letter', family: 'letter', description: 'Quiet and spare. Prints well in black and white.', header: 'classic', table: 'plain', totals: 'right', footer: 'none', accent: '#1F2937' },
  { id: 'let-grid', name: 'Ruled grid', family: 'letter', description: 'Every cell ruled, the usual look for transcripts and registers.', header: 'boxed', table: 'grid', totals: 'box', footer: 'rule', accent: '#0B2A5B' },
  /* certificates are landscape A4 */
  { id: 'crt-classic', name: 'Double border', family: 'certificate', description: 'A formal double rule around the page.', header: 'centered', table: 'plain', totals: 'right', footer: 'none', accent: '#0B2A5B', frame: 'double' },
  { id: 'crt-corners', name: 'Corner brackets', family: 'certificate', description: 'Gold-toned corner brackets for awards and appreciation.', header: 'centered', table: 'plain', totals: 'right', footer: 'none', accent: '#8A6A1F', frame: 'corners' },
  { id: 'crt-band', name: 'Side band', family: 'certificate', description: 'A deep colour band down the left edge.', header: 'sidebar', table: 'plain', totals: 'right', footer: 'none', accent: '#0F5C4D', frame: 'band' },
  { id: 'crt-seal', name: 'Seal', family: 'certificate', description: 'A circular seal at the foot, with the organisation stamp text.', header: 'centered', table: 'plain', totals: 'right', footer: 'none', accent: '#7A1F2B', frame: 'seal' },
  { id: 'crt-minimal', name: 'Minimal', family: 'certificate', description: 'One thin rule. Quiet, and cheap to print.', header: 'centered', table: 'plain', totals: 'right', footer: 'none', accent: '#1F2937', frame: 'thin' },
];

export const templateById = (id: string): TemplateStyle | undefined => TEMPLATES.find((t) => t.id === id);

export const RECEIPT_KINDS: DocKind[] = ['receipt', 'donation_receipt', 'fee_receipt', 'payment_voucher'];
/** Which family of designs a kind of document is offered. */
export function templateFamilyFor(kind: DocKind): TemplateFamily {
  if (RECEIPT_KINDS.includes(kind)) return 'receipt';
  if (kind === 'certificate' || kind === 'honour_certificate') return 'certificate';
  if ([
    'offer_letter', 'transcript', 'medical_certificate', 'referral_letter', 'discharge_summary',
    'payslip', 'leave_form', 'employment_letter', 'admission_letter',
    'invitation', 'memo', 'circular', 'meeting_notice', 'press_release',
    'board_resolution', 'tender_notice', 'contract_award', 'nda',
    'clearance_letter', 'reference_letter', 'quality_form',
  ].includes(kind)) return 'letter';
  return 'invoice';
}
/** The design a new document starts with. */
export function defaultTemplateFor(kind: DocKind): string {
  const f = templateFamilyFor(kind);
  return f === 'receipt' ? 'rcp-classic' : f === 'certificate' ? 'crt-classic' : f === 'letter' ? 'let-classic' : 'inv-classic';
}
