import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearContents, clipOf, moveFormula, paste, rangeOf, shiftSheet } from '../../src/office/lib/sheetOps.ts';

const sheet = (id: string, name: string, cells: Record<string, string>, extra: Record<string, unknown> = {}) =>
  ({ id, name, cells, styles: {}, colWidths: {}, freezeRow: 0, freezeCol: 0, comments: {}, conditionalRules: [], validations: [], charts: [], ...extra });
const book = (...sheets: ReturnType<typeof sheet>[]) => ({ sheets, activeSheetId: sheets[0].id, namedRanges: {} as Record<string, string> });

test('a copied formula moves its relative references and keeps the $ ones', () => {
  assert.equal(moveFormula('=A1+$B$2+C$3+$D4', 1, 2), '=B3+$B$2+D$3+$D6');
  assert.equal(moveFormula('=SUM(A1:A3)&" A1 stays"', 1, 0), '=SUM(B1:B3)&" A1 stays"');
  assert.equal(moveFormula('=LOG10(A2)', 0, 1), '=LOG10(A3)');
  assert.equal(moveFormula('=A1', 0, -1), '=#REF!');
  assert.equal(moveFormula('A1 is a label', 1, 1), 'A1 is a label');
});

test('inserting a row pushes cells, notes and formulas down, and widens a sum around it', () => {
  const wb = book(sheet('s1', 'Budget', { A1: '1', A2: '2', A3: '=SUM(A1:A2)' }, { comments: { A2: 'note' } }), sheet('s2', 'Other', { A1: '=Budget!A2+A2', B1: "='Budget'!A1:A2" }));
  const out = shiftSheet(wb, 's1', 'row', 1, 1);
  assert.deepEqual(out.sheets[0].cells, { A1: '1', A3: '2', A4: '=SUM(A1:A3)' });
  assert.deepEqual(out.sheets[0].comments, { A3: 'note' });
  assert.equal(out.sheets[1].cells.A1, '=Budget!A3+A2');
  assert.equal(out.sheets[1].cells.B1, "='Budget'!A1:A3");
});

test('deleting rows shrinks ranges and says #REF! only for what is really gone', () => {
  const wb = book(sheet('s1', 'S', { A1: '1', A2: '2', A3: '3', B1: '=SUM(A1:A3)', B5: '=A2', C5: '=A3', D5: '=SUM(A2:A3)' }, {
    validations: [{ id: 'v', cellRef: 'A2', type: 'dropdown' }], merges: ['C1:C2'],
    charts: [{ id: 'c', title: 't', type: 'bar', labelCol: 0, valueCols: [1], startRow: 1, endRow: 3 }],
  }));
  const s = shiftSheet(wb, 's1', 'row', 1, -1).sheets[0];
  assert.equal(s.cells.B1, '=SUM(A1:A2)');
  assert.equal(s.cells.B4, '=#REF!');
  assert.equal(s.cells.C4, '=A2');
  assert.equal(s.cells.D4, '=SUM(A2:A2)');
  assert.equal(s.validations.length, 0);
  assert.deepEqual(s.merges, []);
  assert.equal(s.charts[0].endRow, 2);
});

test('inserting and deleting columns moves widths, rules, charts and named ranges', () => {
  const wb = book(sheet('s1', 'S', { A1: 'x', B1: '5', C1: '=B1*2' }, {
    colWidths: { 1: 200 }, conditionalRules: [{ id: 'r', range: 'B1:B9' }], charts: [{ id: 'c', title: 't', type: 'bar', labelCol: 0, valueCols: [1], startRow: 1, endRow: 1 }],
  }));
  wb.namedRanges = { total: 'S!B1' };
  const wider = shiftSheet(wb, 's1', 'col', 1, 1);
  assert.deepEqual(wider.sheets[0].cells, { A1: 'x', C1: '5', D1: '=C1*2' });
  assert.deepEqual(wider.sheets[0].colWidths, { 2: 200 });
  assert.equal(wider.sheets[0].conditionalRules[0].range, 'C1:C9');
  assert.deepEqual(wider.sheets[0].charts[0].valueCols, [2]);
  assert.equal(wider.namedRanges.total, 'S!C1');
  const gone = shiftSheet(wb, 's1', 'col', 1, -1);
  assert.equal(gone.sheets[0].cells.B1, '=#REF!*2');
  assert.equal(gone.sheets[0].charts.length, 0);
  assert.equal(gone.namedRanges.total, undefined);
});

test('pasting its own copy moves formulas; outside text is taken as it is; protected cells are kept', () => {
  const s = sheet('s1', 'S', { A1: '2', B1: '=A1*2' }, { styles: { B3: { locked: true } } });
  const clip = clipOf(s, rangeOf({ col: 0, row: 0 }, { col: 1, row: 0 }));
  const own = paste(s, rangeOf({ col: 0, row: 1 }, { col: 0, row: 1 }), clip.text, clip).sheet;
  assert.equal(own.cells.B2, '=A2*2');
  const outside = paste(s, rangeOf({ col: 0, row: 1 }, { col: 0, row: 1 }), '7\t=A1', clip).sheet;
  assert.equal(outside.cells.B2, '=A1');
  assert.equal(paste(s, rangeOf({ col: 0, row: 2 }, { col: 0, row: 2 }), '1\t9', null).sheet.cells.B3, undefined);
  const one = clipOf(s, rangeOf({ col: 1, row: 0 }, { col: 1, row: 0 }));
  const filled = paste(s, rangeOf({ col: 1, row: 3 }, { col: 1, row: 4 }), one.text, one).sheet;
  assert.deepEqual([filled.cells.B4, filled.cells.B5], ['=A4*2', '=A5*2']);
  assert.deepEqual(clearContents(s, rangeOf({ col: 0, row: 0 }, { col: 1, row: 0 })).cells, {});
});
