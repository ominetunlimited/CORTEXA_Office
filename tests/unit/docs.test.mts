import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { amountInWords, computeTotals, formatMoney, lineTotal, numberToWords, parseMoney, resolveTotals, validateInput, KIND_LIST } from '../../src/docs/model.ts';
import { TEMPLATES, defaultTemplateFor } from '../../src/docs/templates.ts';
import { A5, renderDocument } from '../../src/docs/render.ts';
import { nodeFonts, sample } from '../docs-fixtures.mts';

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
  assert.ok(TEMPLATES.length >= 20); assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, TEMPLATES.length);
  assert.equal(TEMPLATES.filter((t) => t.family === 'invoice').length, 10); assert.equal(TEMPLATES.filter((t) => t.family === 'receipt').length, 10);
  const looks = new Set(TEMPLATES.map((t) => [t.header, t.table, t.totals, t.footer, t.accent, !!t.compact, !!t.amountBox, !!t.stamp, !!t.signatureFrame].join('|')));
  assert.equal(looks.size, TEMPLATES.length, 'every template must look different from the others');
  assert.equal(defaultTemplateFor('receipt'), 'rcp-classic'); assert.equal(defaultTemplateFor('invoice'), 'inv-classic');
});
test('the embedded fonts cover the naira sign and Yoruba, Igbo and Vietnamese letters', async () => {
  const f = nodeFonts(); const pdf = await PDFDocument.create(); pdf.registerFontkit(fontkit); const have = new Set<number>();
  for (const s of Object.values(f)) for (const w of [s.regular, s.bold]) (await pdf.embedFont(w, { subset: true })).getCharacterSet().forEach((c) => have.add(c));
  for (const ch of '₦ẹọṣịụńàáèéìíòóùúŋ£€ǹ') assert.ok(have.has(ch.codePointAt(0)!), `missing ${ch}`);
});
const fonts = nodeFonts();
test('every template renders a valid A5 PDF for every kind of document', async () => {
  for (const t of TEMPLATES) for (const k of KIND_LIST) {
    const r = await renderDocument(sample(k.kind, t.id), fonts);
    assert.equal(Buffer.from(r.bytes.slice(0, 5)).toString(), '%PDF-', `${t.id}/${k.kind}`);
    const doc = await PDFDocument.load(r.bytes); assert.equal(doc.getPageCount(), r.pages);
    for (const p of doc.getPages()) { const { width, height } = p.getSize(); assert.ok(Math.abs(width - A5.w) < 0.01 && Math.abs(height - A5.h) < 0.01, `${t.id}/${k.kind} is not A5`); }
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
