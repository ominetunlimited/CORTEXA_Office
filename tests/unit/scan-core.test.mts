import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SIZES, sheetFor, fitInSheet } from '../../src/scan/sizes.ts';
import { applyFilter, applyAdjust, type Pixels } from '../../src/scan/filters.ts';
import { homography, warpQuad, cropRect, isConvex, quadSize } from '../../src/scan/geometry.ts';
import { buildPdf } from '../../src/scan/pdf.ts';
import { NO_ADJUST, FILTERS } from '../../src/scan/model.ts';

const mk = (w: number, h: number, f: (x: number, y: number) => [number, number, number]): Pixels => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = f(x, y); const i = (y * w + x) * 4; data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255; }
  return { data, width: w, height: h };
};
const px = (p: Pixels, x: number, y: number) => Array.from(p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 3));

test('every size keeps all of the content inside the sheet, uncropped and unstretched', () => {
  for (const s of SIZES) for (const o of ['portrait', 'landscape'] as const) for (const c of [{ w: 3000, h: 4000 }, { w: 4000, h: 1000 }, { w: 500, h: 500 }]) {
    const sheet = sheetFor(s.id, o, c, { wmm: 120, hmm: 80 });
    const p = fitInSheet(c, sheet);
    assert.ok(p.x >= -1e-6 && p.y >= -1e-6 && p.x + p.w <= sheet.wmm + 1e-6 && p.y + p.h <= sheet.hmm + 1e-6, `${s.id} ${o} overflows`);
    assert.ok(Math.abs(p.w / p.h - c.w / c.h) < 1e-6, `${s.id} ${o} changes aspect ratio`);
  }
});
test('A4 portrait and landscape', () => {
  assert.deepEqual(sheetFor('a4', 'portrait', { w: 1, h: 1 }), { wmm: 210, hmm: 297 });
  assert.deepEqual(sheetFor('a4', 'landscape', { w: 1, h: 1 }), { wmm: 297, hmm: 210 });
});
test('original filter leaves every pixel untouched', () => {
  const p = mk(40, 30, (x, y) => [x * 6, y * 8, (x * y) % 255]); const before = p.data.slice();
  applyFilter(p, 'original'); assert.deepEqual(p.data, before);
  applyAdjust(p, NO_ADJUST); assert.deepEqual(p.data, before);
});
test('perfect whitens a shadowed page but leaves a dark desk alone', () => {
  // Left half dark desk, right half page in uneven light with one ink line.
  const p = mk(240, 160, (x, y) => (x < 80 ? [28, 24, 22] : (y === 80 && x > 100 && x < 220 ? [40, 40, 45] : [Math.round(235 - (x - 80) * 0.5), Math.round(225 - (x - 80) * 0.5), Math.round(195 - (x - 80) * 0.5)])));
  applyFilter(p, 'perfect');
  const desk = px(p, 20, 80), paper = px(p, 200, 40), ink = px(p, 160, 80);
  assert.ok(desk.every((v) => v < 60), `desk stayed dark ${desk}`);
  assert.ok(paper.every((v) => v > 225), `paper whitened ${paper}`);
  assert.ok(ink.every((v) => v < 120), `ink kept ${ink}`);
});
test('b&w2 keeps dark desk solid and paper white', () => {
  const p = mk(240, 160, (x) => (x < 80 ? [30, 30, 30] : [210, 205, 195]));
  applyFilter(p, 'bw2');
  assert.deepEqual(px(p, 20, 80), [0, 0, 0]); assert.deepEqual(px(p, 200, 80), [255, 255, 255]);
});
test('b&w3 keeps faint strokes as grey, b&w drops them', () => {
  const mkp = () => mk(200, 120, (x, y) => (y === 60 && x > 30 && x < 170 ? [185, 185, 185] : [235, 235, 235])); // faint pencil on paper
  const soft = mkp(); applyFilter(soft, 'bw3'); const v = px(soft, 100, 60)[0];
  assert.ok(v > 10 && v < 245, `faint stroke kept as grey (${v})`);
  const hard = mkp(); applyFilter(hard, 'bw'); assert.ok(px(hard, 100, 60)[0] === 255 || px(hard, 100, 60)[0] === 0);
});
test('all filters run on a small image without error and keep its size', () => {
  for (const f of FILTERS) { const p = mk(64, 48, (x, y) => [x * 4, y * 5, 120]); applyFilter(p, f.id); assert.equal(p.data.length, 64 * 48 * 4); }
});
test('homography maps corners and warp straightens a tilted rectangle', () => {
  const q = [{ x: 30, y: 10 }, { x: 170, y: 30 }, { x: 150, y: 130 }, { x: 10, y: 110 }] as [any, any, any, any];
  assert.ok(isConvex(q));
  const H = homography([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], q);
  const m = (x: number, y: number) => { const d = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / d, (H[3] * x + H[4] * y + H[5]) / d]; };
  const c = m(100, 0); assert.ok(Math.abs(c[0] - 170) < 1e-6 && Math.abs(c[1] - 30) < 1e-6);
  const src = mk(200, 140, (x, y) => (x > 60 && x < 100 ? [0, 0, 0] : [255, 255, 255]));
  const { w, h } = quadSize(q); const out = warpQuad(src, q, w, h); assert.equal(out.width, w); assert.equal(out.height, h);
});
test('crop rectangle rounds outward and never trims short', () => {
  const p = mk(10, 10, () => [1, 2, 3]); const c = cropRect(p, 2.2, 2.2, 7.1, 7.1); assert.equal(c.width, 6); assert.equal(c.height, 6);
});
test('pdf keeps sheet size and has a valid cross-reference table', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const sheet = { wmm: 210, hmm: 297 }; const pdf = buildPdf([{ jpeg, pxW: 10, pxH: 10, sheet, place: { x: 0, y: 43.5, w: 210, h: 210 } }, { jpeg, pxW: 10, pxH: 10, sheet, place: { x: 0, y: 43.5, w: 210, h: 210 } }], { title: 'T (1)' });
  const text = Buffer.from(pdf).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4')); assert.ok(text.includes('/Count 2')); assert.ok(text.includes('/MediaBox [0 0 595.276 841.89]'));
  const start = Number(/startxref\n(\d+)/.exec(text)![1]); assert.ok(text.slice(start).startsWith('xref'));
  const entries = text.slice(start).split('\n').filter((l) => /^\d{10} 00000 n/.test(l));
  entries.forEach((e, i) => { const off = Number(e.slice(0, 10)); assert.ok(text.slice(off).startsWith(`${i + 1} 0 obj`), `object ${i + 1} offset`); });
});

// A page with text on a dark desk, as an untrimmed photograph: desk outside x 200..500, y 60..340.
const deskPhoto = () => mk(700, 400, (x, y) => {
  const onPage = x >= 200 && x < 500 && y >= 60 && y < 340;
  if (!onPage) return [38, 28, 22];
  const text = y % 24 >= 10 && y % 24 < 13 && x > 230 && x < 470;           // dark text lines
  return text ? [30, 30, 40] : [Math.round(238 - (x - 200) * 0.06), Math.round(234 - (x - 200) * 0.06), 226];
});
test('perfect leaves no halo on the desk right beside the page edge', () => {
  const p = deskPhoto(); applyFilter(p, 'perfect');
  for (const [x, y] of [[190, 200], [194, 200], [510, 200], [350, 52], [350, 348], [150, 200], [20, 20]]) {
    const v = px(p, x, y); assert.ok(Math.max(...v) < 45, `desk pixel (${x},${y}) stayed dark, got ${v}`);
  }
  assert.ok(Math.min(...px(p, 480, 300)) > 235, 'paper inside the page is white');
  assert.ok(Math.max(...px(p, 300, 82)) < 120, 'text is kept');
});
test('global b&w keeps text black and paper white on a photo with a dark desk', () => {
  const p = deskPhoto(); applyFilter(p, 'bw');
  assert.deepEqual(px(p, 300, 82), [0, 0, 0]); assert.deepEqual(px(p, 300, 92), [255, 255, 255]); assert.deepEqual(px(p, 100, 200), [0, 0, 0]);
});
test('adaptive and soft b&w keep text and a solid desk on the same photo', () => {
  for (const f of ['bw2', 'bw3'] as const) {
    const p = deskPhoto(); applyFilter(p, f);
    assert.ok(px(p, 300, 82)[0] < 60, `${f} keeps the text`); assert.ok(px(p, 300, 92)[0] > 200, `${f} keeps paper white`); assert.deepEqual(px(p, 100, 200), [0, 0, 0]);
  }
});
test('a dark desk around a lit page is not reported as a dark capture, but a dim page is', async () => {
  const { qualityWarnings } = await import('../../src/scan/quality.ts');
  assert.ok(!qualityWarnings(deskPhoto(), 3000, 2000).some((w) => /dark/i.test(w)));
  const dim = mk(700, 400, () => [60, 60, 58]);
  assert.ok(qualityWarnings(dim, 3000, 2000).some((w) => /dark/i.test(w)));
});
