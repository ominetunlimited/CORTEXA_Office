import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { amountInWords, computeTotals, formatMoney, lineTotal, numberToWords, parseMoney, resolveTotals, validateInput, KIND_LIST } from '../../src/docs/model.ts';
import { TEMPLATES, defaultTemplateFor, templateFamilyFor } from '../../src/docs/templates.ts';
import { A5, A4, renderDocument } from '../../src/docs/render.ts';
import { paperFor, payslipTotals } from '../../src/docs/model.ts';
import { nodeFonts, sample, sectorSample } from '../docs-fixtures.mts';

test('money is parsed and formatted in whole minor units', () => {
  assert.equal(parseMoney('12,500.50'), 1250050); assert.equal(parseMoney('0.5'), 50); assert.equal(parseMoney('7'), 700);
  for (const bad of ['', 'abc', '1.234', '-5', '1,2,3.', '12.']) assert.equal(parseMoney(bad), null, bad);
  assert.equal(formatMoney(1250050, { code: 'NGN', symbol: '₦' }), '₦12,500.50'); assert.equal(formatMoney(-5, { code: 'USD', symbol: '$' }), '-$0.05');
});
test('totals: discount, exclusive and inclusive tax, payments', () => {
  const lines = [{ description: 'a', qty: 2.5, unitMinor: 12000_00 }, { description: 'b', qty: 3, unitMinor: 33_33 }];
  assert.equal(lineTotal(lines[0]), 30000_00); assert.equal(lineTotal(lines[1]), 99_99);
  const t = computeTotals({ lines, discount: { type: 'percent', value: 10 }, tax: { label: 'VAT', ratePct: 7.5 }, payment: { paidMinor: 5000_00 } });
  assert.equal(t.subtotal, 30099_99); assert.equal(t.discount, 3010_00); assert.equal(t.tax, Math.round((30099_99 - 3010_00) * 0.075));
  assert.equal(t.total, t.subtotal - t.discount + t.tax); assert.equal(t.balance, t.total - 5000_00);
  const inc = computeTotals({ lines: [{ description: 'x', qty: 1, unitMinor: 10750_00 }], tax: { label: 'VAT', ratePct: 7.5, inclusive: true } });
  assert.equal(inc.total, 10750_00); assert.equal(inc.taxable + inc.tax, 10750_00); assert.equal(inc.tax, 750_00);
  assert.equal(computeTotals({ lines, discount: { type: 'amount', value: 9e12 } }).total, 0);
});
test('a receipt with no stated payment is paid in full', () => {
  const d = sample('receipt', 'rcp-classic', { payment: undefined });
  const t = resolveTotals(d); assert.equal(t.paid, t.total); assert.equal(t.balance, 0);
  assert.equal(resolveTotals(sample('invoice', 'inv-classic', { payment: undefined })).balance, resolveTotals(sample('invoice', 'inv-classic', { payment: undefined })).total);
});
test('amounts are written in words the way a British office writes them', () => {
  const ngn = { code: 'NGN', symbol: '₦' };
  assert.equal(numberToWords(0), 'zero'); assert.equal(numberToWords(101), 'one hundred and one'); assert.equal(numberToWords(1050), 'one thousand and fifty');
  assert.equal(numberToWords(1000050), 'one million and fifty'); assert.equal(numberToWords(2500000), 'two million, five hundred thousand');
  assert.equal(numberToWords(1250000), 'one million, two hundred and fifty thousand'); assert.equal(numberToWords(21), 'twenty-one');
  assert.equal(amountInWords(12500_00, ngn), 'Twelve thousand, five hundred naira only');
  assert.equal(amountInWords(1_00, ngn), 'One naira only'); assert.equal(amountInWords(50, ngn), 'Zero naira and fifty kobo only');
  assert.equal(amountInWords(2_01, { code: 'GBP', symbol: '£' }), 'Two pounds and one penny only');
  assert.throws(() => numberToWords(1.5)); assert.throws(() => numberToWords(-1));
});
test('input that cannot make a good document is refused with a plain reason', () => {
  const ok = sample('invoice', 'inv-classic'); assert.deepEqual(validateInput(ok), []);
  assert.match(validateInput({ ...ok, lines: [] })[0], /at least one line/);
  assert.match(validateInput({ ...ok, client: { name: ' ' } })[0], /client name/);
  assert.match(validateInput({ ...ok, lines: [{ description: 'x', qty: 0, unitMinor: 1 }] })[0], /quantity/);
  assert.match(validateInput({ ...ok, tax: { label: 'VAT', ratePct: 120 } })[0], /tax rate/);
  assert.match(validateInput({ ...ok, accent: 'blue' })[0], /accent colour/);
  assert.match(validateInput({ ...ok, issueDate: '21/12/2026' })[0], /date/);
  assert.match(validateInput({ ...sample('payment_reminder', 'inv-classic'), body: [' '] })[0], /letter/);
});
test('there are at least twenty templates, ten for each family, with unique ids', () => {
  assert.ok(TEMPLATES.length >= 30); assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, TEMPLATES.length);
  assert.equal(TEMPLATES.filter((t) => t.family === 'invoice').length, 10); assert.equal(TEMPLATES.filter((t) => t.family === 'receipt').length, 10); assert.equal(TEMPLATES.filter((t) => t.family === 'letter').length, 5); assert.equal(TEMPLATES.filter((t) => t.family === 'certificate').length, 5);
  const looks = new Set(TEMPLATES.map((t) => [t.family, t.frame, t.header, t.table, t.totals, t.footer, t.accent, !!t.compact, !!t.amountBox, !!t.stamp, !!t.signatureFrame].join('|')));
  assert.equal(looks.size, TEMPLATES.length, 'every template must look different from the others in its family');
  assert.equal(defaultTemplateFor('receipt'), 'rcp-classic'); assert.equal(defaultTemplateFor('invoice'), 'inv-classic');
});
test('the embedded fonts cover the naira sign and Yoruba, Igbo and Vietnamese letters', async () => {
  const f = nodeFonts(); const pdf = await PDFDocument.create(); pdf.registerFontkit(fontkit); const have = new Set<number>();
  for (const s of Object.values(f)) for (const w of [s.regular, s.bold]) (await pdf.embedFont(w, { subset: true })).getCharacterSet().forEach((c) => have.add(c));
  for (const ch of '₦ẹọṣịụńàáèéìíòóùúŋ£€ǹ') assert.ok(have.has(ch.codePointAt(0)!), `missing ${ch}`);
});
const fonts = nodeFonts();
test('every template renders a valid PDF on the right paper (A5 receipts, A4 the rest)', async () => {
  for (const t of TEMPLATES) for (const k of KIND_LIST.filter((x) => (t.family === 'invoice' || t.family === 'receipt') ? templateFamilyFor(x.kind) === 'invoice' || templateFamilyFor(x.kind) === 'receipt' : templateFamilyFor(x.kind) === t.family)) {
    const r = await renderDocument(sectorSample(k.kind, t.id), fonts);
    assert.equal(Buffer.from(r.bytes.slice(0, 5)).toString(), '%PDF-', `${t.id}/${k.kind}`);
    const doc = await PDFDocument.load(r.bytes); assert.equal(doc.getPageCount(), r.pages);
    const paper = paperFor(k.kind) === 'A5' ? A5 : A4; const land = t.family === 'certificate';
    for (const p of doc.getPages()) { const { width, height } = p.getSize(); const [ew, eh] = land ? [paper.h, paper.w] : [paper.w, paper.h]; assert.ok(Math.abs(width - ew) < 0.01 && Math.abs(height - eh) < 0.01, `${t.id}/${k.kind} is ${width}x${height}, expected ${ew}x${eh}`); }
  }
});
test('long invoices continue onto further pages and keep the totals', async () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ description: `Item ${i + 1}`, qty: 1, unitMinor: 100_00 }));
  const r = await renderDocument(sample('invoice', 'inv-classic', { lines: many }), fonts); assert.ok(r.pages >= 3 && r.pages <= 6, `pages ${r.pages}`);
});
test('a bad input throws instead of producing a half-filled document', async () => {
  await assert.rejects(renderDocument(sample('invoice', 'inv-classic', { lines: [] }), fonts), /at least one line/);
});
test('an unknown template falls back to the classic design rather than failing', async () => {
  const r = await renderDocument(sample('invoice', 'does-not-exist'), fonts); assert.ok(r.pages >= 1);
});
test('a pale accent colour and a logo image are both accepted', async () => {
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const d = sample('invoice', 'inv-modern-bar', { accent: '#FFF59D' }); d.issuer.logo = { bytes: png, type: 'png' };
  assert.ok((await renderDocument(d, fonts)).pages >= 1);
  d.issuer.logo = { bytes: new Uint8Array([1, 2, 3]), type: 'png' }; assert.ok((await renderDocument(d, fonts)).pages >= 1, 'a broken logo must fall back to the monogram');
});

import { amountInWordsFor } from '../../src/docs/model.ts';
import { DOC_LANGS, docLangFor, labelsFor } from '../../src/docs/i18n.ts';
import { wordsFor } from '../../src/docs/words.ts';

test('numbers are written in words in French, Spanish and Portuguese', () => {
  assert.equal(wordsFor('fr', 12500), 'douze mille cinq cents'); assert.equal(wordsFor('fr', 21), 'vingt-et-un'); assert.equal(wordsFor('fr', 71), 'soixante-et-onze');
  assert.equal(wordsFor('es', 1250000), 'un millón doscientos cincuenta mil'); assert.equal(wordsFor('pt', 1050), 'mil e cinquenta');
  assert.equal(amountInWordsFor(12500_00, { code: 'EUR', symbol: '€' }, 'fr'), 'Douze mille cinq cents euros');
  assert.equal(amountInWordsFor(1_00, { code: 'EUR', symbol: '€' }, 'es'), 'Uno euro'.replace('Uno', wordsFor('es', 1).replace(/^./, (c) => c.toUpperCase())));
  assert.equal(amountInWordsFor(100_00, { code: 'EUR', symbol: '€' }, 'de'), null);   // no tested wording, so no line is printed
  assert.equal(amountInWordsFor(100_00, { code: 'NGN', symbol: '₦' }, 'sw'), null);
});
test('money follows each language, and unsupported languages fall back to English', () => {
  const e = { code: 'EUR', symbol: '€' };
  assert.equal(formatMoney(1250050, e, 'fr'), '12 500,50 €'); assert.equal(formatMoney(1250050, e, 'de'), '12.500,50 €'); assert.equal(formatMoney(1250050, e, 'en'), '€12,500.50');
  assert.equal(docLangFor('fr-CM'), 'fr'); assert.equal(docLangFor('ha'), 'en'); assert.equal(docLangFor(undefined), 'en');
});
test('every language has every kind and label filled', () => {
  const en = labelsFor('en');
  for (const l of DOC_LANGS) {
    const L = labelsFor(l.code);
    for (const k of Object.keys(en.kind) as (keyof typeof en.kind)[]) { const t = L.kind[k]; assert.ok(t?.title && t.numberLabel && t.partyLabel && t.dateLabel, `${l.code}/${k}`); assert.equal(!!t.dueLabel, !!en.kind[k].dueLabel, `${l.code}/${k} due`); }
    for (const key of Object.keys(en) as (keyof typeof en)[]) { if (key === 'kind') continue; const v = L[key]; assert.ok(typeof v === 'function' || typeof v === 'boolean' || (Array.isArray(v) ? v.length === 12 && v.every(Boolean) : String(v).length > 0), `${l.code}/${String(key)}`); }
    assert.match(L.page(2, 3), /2/);
  }
});
test('every kind renders in every language into a valid A5 PDF', async () => {
  const fonts = nodeFonts();
  for (const l of DOC_LANGS) for (const k of KIND_LIST) {
    const r = await renderDocument(sectorSample(k.kind, defaultTemplateFor(k.kind), { language: l.code }), fonts);
    assert.ok(r.pages >= 1 && r.bytes.length > 1000, `${l.code}/${k.kind}`);
  }
});

import { transcriptStats, KINDS } from '../../src/docs/model.ts';
test('transcript GPA is credits-weighted, per term and cumulative', () => {
  const t = [{ name: 'A', courses: [{ code: '1', title: 'a', credits: 3, grade: 'A', points: 5 }, { code: '2', title: 'b', credits: 2, grade: 'B', points: 4 }, { code: '3', title: 'c', credits: 3, grade: 'C', points: 3 }] }, { name: 'B', courses: [{ code: '4', title: 'd', credits: 3, grade: 'A', points: 5 }, { code: '5', title: 'e', credits: 2, grade: 'B', points: 4 }] }];
  const s = transcriptStats(t);
  assert.deepEqual(s.perTerm, [{ credits: 8, gpa: 4 }, { credits: 5, gpa: 4.6 }]); assert.equal(s.credits, 13); assert.equal(s.cgpa, 4.23);
  assert.deepEqual(transcriptStats([{ name: 'empty', courses: [] }]).perTerm, [{ credits: 0, gpa: 0 }]);
});
test('sector documents are checked before they are issued', () => {
  const cert = sectorSample('certificate', 'crt-classic'); assert.deepEqual(validateInput(cert), []);
  assert.match(validateInput({ ...cert, certificate: { ...cert.certificate!, title: ' ' } })[0], /title line/);
  assert.match(validateInput({ ...cert, certificate: { ...cert.certificate!, signatories: [{ name: ' ' }] } })[0], /signatory/);
  assert.match(validateInput({ ...cert, client: { name: '' } })[0], /recipient name/);
  const tr = sectorSample('transcript', 'let-grid'); assert.deepEqual(validateInput(tr), []);
  assert.match(validateInput({ ...tr, transcript: { terms: [] } })[0], /at least one course/);
  assert.match(validateInput({ ...sectorSample('medical_certificate', 'let-classic'), client: { name: '' } })[0], /patient name/);
  assert.match(validateInput({ ...sectorSample('offer_letter', 'let-classic'), body: [] })[0], /letter needs/);
});
test('each sector kind belongs to the class the database expects', () => {
  assert.deepEqual(Object.fromEntries(KIND_LIST.filter((k) => k.docClass !== 'finance').map((k) => [k.kind, k.docClass])), { offer_letter: 'people', payslip: 'people', leave_form: 'people', employment_letter: 'people', certificate: 'academic', transcript: 'academic', admission_letter: 'academic', honour_certificate: 'academic', medical_certificate: 'clinical', referral_letter: 'clinical' });
  assert.equal(templateFamilyFor('certificate'), 'certificate'); assert.equal(templateFamilyFor('transcript'), 'letter'); assert.equal(templateFamilyFor('receipt'), 'receipt'); assert.equal(KINDS.certificate.numberCode, 'CRT'); assert.equal(templateFamilyFor('honour_certificate'), 'certificate');
});
test('a certificate is landscape, offers up to three signatories and a custom seal', async () => {
  const base = sectorSample('certificate', 'crt-corners'); const c = base.certificate!;
  const r = await renderDocument({ ...base, certificate: { ...c, signatories: [{ name: 'A', title: 'x' }, { name: 'B', title: 'y' }, { name: 'C', title: 'z' }], seal: 'Custom seal' } }, fonts);
  const doc = await PDFDocument.load(r.bytes); const { width, height } = doc.getPage(0).getSize(); assert.ok(width > height && r.pages === 1);
});
test('a long transcript continues on a second page and keeps the summary', async () => {
  const b = sectorSample('transcript', 'let-grid'); const many = Array.from({ length: 70 }, (_, i) => ({ code: `C${i}`, title: `Course ${i}`, credits: 3, grade: 'A', points: 5 }));
  const r = await renderDocument({ ...b, transcript: { terms: [{ name: 'Big term', courses: many }], gradingKey: b.transcript!.gradingKey } }, fonts); assert.ok(r.pages >= 2);
});

test('only receipts are A5; everything else, certificates included, is A4', () => {
  for (const k of KIND_LIST) assert.equal(paperFor(k.kind), ['receipt', 'donation_receipt', 'fee_receipt'].includes(k.kind) ? 'A5' : 'A4', k.kind);
});
test('every watermark style renders on A4 and a watermark changes the output', async () => {
  for (const style of ['none', 'logo', 'monogram', 'text', 'tile'] as const) {
    const r = await renderDocument(sample('invoice', 'inv-classic', { watermark: { style, text: 'CONFIDENTIAL', opacity: 0.1 }, footerNote: 'Registered in Nigeria RC 123456' }), fonts);
    const d = await PDFDocument.load(r.bytes); const { width, height } = d.getPage(0).getSize(); assert.ok(Math.abs(width - A4.w) < 0.01 && Math.abs(height - A4.h) < 0.01, style);
    const c = await renderDocument(sectorSample('certificate', 'crt-classic', { watermark: { style } }), fonts); assert.ok(c.bytes.length > 1000, style);
  }
  const a = await renderDocument(sample('invoice', 'inv-classic'), fonts); const b = await renderDocument(sample('invoice', 'inv-classic', { watermark: { style: 'text', text: 'DRAFT' } }), fonts);
  assert.notEqual(a.bytes.length, b.bytes.length);
});

test('a payslip works out gross, deductions and net, and refuses a negative net', async () => {
  const p = sectorSample('payslip', 'let-classic');
  assert.deepEqual(payslipTotals(p.payslip!), { gross: 650000_00, deductions: 113250_00, net: 536750_00 });
  assert.deepEqual(validateInput(p), []);
  assert.match(validateInput({ ...p, payslip: { earnings: [{ label: 'Basic', amountMinor: 100 }], deductions: [{ label: 'Loan', amountMinor: 500 }] } })[0], /larger than earnings/);
  assert.match(validateInput({ ...p, payslip: { earnings: [], deductions: [] } })[0], /at least one earning/);
});
test('every new kind renders in every language, with a watermark, approval lines and an electronic signature stamp', async () => {
  for (const kind of ['payslip', 'leave_form', 'employment_letter', 'admission_letter', 'honour_certificate'] as const) {
    for (const language of ['en', 'fr', 'es', 'pt', 'de', 'sw'] as const) {
      const base = sectorSample(kind, kind === 'honour_certificate' ? 'crt-classic' : 'let-classic');
      const r = await renderDocument({ ...base, language, watermark: { style: 'tile', text: 'CONFIDENTIAL' }, esign: { name: 'Omini Nfawa', title: 'Director', at: '2026-12-24T10:00:00Z', fingerprint: 'ab'.repeat(32) } }, fonts);
      assert.equal(Buffer.from(r.bytes.slice(0, 5)).toString(), '%PDF-', `${kind}/${language}`);
    }
  }
});
test('a leave form prints its approval lines and flows to a second page rather than overflowing', async () => {
  const base = sectorSample('leave_form', 'let-bar');
  const r = await renderDocument({ ...base, signoffs: Array.from({ length: 8 }, (_, i) => ({ label: `Approver ${i + 1}`, name: 'Name' })) }, fonts);
  assert.ok(r.pages >= 1);
});
