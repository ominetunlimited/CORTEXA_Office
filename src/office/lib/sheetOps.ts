/* Structural edits to a workbook: inserting and deleting rows and columns, and moving formulas with what they point
   at. Pure functions, no screen, so every rule can be tested on its own. Indexes are 0-based. */
import type { SheetData, WorkbookPayload } from '../types/office';

export interface Cell { col: number; row: number }
export interface Range { c1: number; r1: number; c2: number; r2: number }
export type Axis = 'row' | 'col';

export const letters = (idx: number): string => (idx >= 26 ? letters(Math.floor(idx / 26) - 1) : '') + String.fromCharCode(65 + (idx % 26));
const index = (l: string) => [...l.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
export const refOf = (col: number, row: number) => `${letters(col)}${row + 1}`;
const parse = (ref: string): Cell | null => { const m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref); return m ? { col: index(m[1]), row: Number(m[2]) - 1 } : null; };

export const rangeOf = (a: Cell, b: Cell): Range => ({ c1: Math.min(a.col, b.col), r1: Math.min(a.row, b.row), c2: Math.max(a.col, b.col), r2: Math.max(a.row, b.row) });
export const inRange = (r: Range, col: number, row: number) => col >= r.c1 && col <= r.c2 && row >= r.r1 && row <= r.r2;
export const rangeName = (r: Range) => (r.c1 === r.c2 && r.r1 === r.r2 ? refOf(r.c1, r.r1) : `${refOf(r.c1, r.r1)}:${refOf(r.c2, r.r2)}`);
export const sizeOf = (r: Range) => (r.c2 - r.c1 + 1) * (r.r2 - r.r1 + 1);

/* ── References inside formulas ─────────────────────────────────────────── */
const SHEET = String.raw`(?:'[^']*'|[A-Za-z_][A-Za-z0-9_.]*)!`;
const ONE = String.raw`\$?[A-Za-z]{1,3}\$?\d+`;
/* a text in quotes, or a reference (perhaps a range, perhaps on another sheet) that is not part of a longer word */
const TOKEN = new RegExp(String.raw`("(?:[^"]|"")*"?)|(?<![A-Za-z0-9_.$'])(${SHEET})?(${ONE})(?::(${ONE}))?(?![A-Za-z0-9_(!])`, 'g');

interface Part { col: number; row: number; absCol: boolean; absRow: boolean }
const part = (s: string): Part => { const m = /^(\$?)([A-Za-z]+)(\$?)(\d+)$/.exec(s)!; return { absCol: !!m[1], col: index(m[2]), absRow: !!m[3], row: Number(m[4]) - 1 }; };
const text = (p: Part) => `${p.absCol ? '$' : ''}${letters(p.col)}${p.absRow ? '$' : ''}${p.row + 1}`;

function eachRef(formula: string, change: (sheet: string | undefined, a: Part, b: Part | null) => [Part, Part | null] | null): string {
  if (!formula.startsWith('=')) return formula;
  return formula.replace(TOKEN, (whole, quoted: string | undefined, prefix: string | undefined, first: string, second: string | undefined) => {
    if (quoted !== undefined) return whole;
    const name = prefix?.slice(0, -1).replace(/^'|'$/g, '');
    const out = change(name, part(first), second ? part(second) : null);
    if (!out) return `${prefix ?? ''}#REF!`;
    return `${prefix ?? ''}${text(out[0])}${out[1] ? `:${text(out[1])}` : ''}`;
  });
}

/** A formula copied from one cell to another: relative references travel with it, $ ones stay. */
export function moveFormula(formula: string, dCol: number, dRow: number): string {
  const move = (p: Part): Part | null => {
    const q = { ...p, col: p.absCol ? p.col : p.col + dCol, row: p.absRow ? p.row : p.row + dRow };
    return q.col < 0 || q.row < 0 ? null : q;
  };
  return eachRef(formula, (_, a, b) => {
    const x = move(a), y = b ? move(b) : null;
    return x && (!b || y) ? [x, y] : null;
  });
}

/** Where a row or column number ends up after `count` are inserted (count > 0) or deleted (count < 0) at `at`. */
function shiftSpan(lo: number, hi: number, at: number, count: number): [number, number] | null {
  if (count > 0) return [lo >= at ? lo + count : lo, hi >= at ? hi + count : hi];
  const gone = -count, end = at + gone - 1;
  if (lo >= at && hi <= end) return null;
  const a = lo < at ? lo : lo > end ? lo - gone : at;
  const b = hi < at ? hi : hi > end ? hi - gone : at - 1;
  return [a, b];
}

function shiftParts(a: Part, b: Part | null, axis: Axis, at: number, count: number): [Part, Part | null] | null {
  const k = axis === 'row' ? 'row' : 'col';
  const second = b ?? a;
  const span = shiftSpan(Math.min(a[k], second[k]), Math.max(a[k], second[k]), at, count);
  if (!span) return null;
  const forward = a[k] <= second[k];
  return [{ ...a, [k]: forward ? span[0] : span[1] }, b ? { ...b, [k]: forward ? span[1] : span[0] } : null];
}

/** A plain "A1" or "A1:B4" (optionally "Sheet!…") moved the same way; null when everything in it was deleted. */
function shiftAddress(address: string, axis: Axis, at: number, count: number): string | null {
  const m = new RegExp(String.raw`^(${SHEET})?(${ONE})(?::(${ONE}))?$`).exec(address.trim());
  if (!m) return address;
  const out = shiftParts(part(m[2]), m[3] ? part(m[3]) : null, axis, at, count);
  return out ? `${m[1] ?? ''}${text(out[0])}${out[1] ? `:${text(out[1])}` : ''}` : null;
}

const sameSheet = (s: SheetData, name: string) => s.name.toLowerCase() === name.toLowerCase() || s.id === name;

/**
 * Inserts (count > 0) or deletes (count < 0) whole rows or columns of one sheet. Contents, formats, notes, merges,
 * rules, charts and every formula in the workbook that points at the sheet move together.
 */
export function shiftSheet(wb: WorkbookPayload, sheetId: string, axis: Axis, at: number, count: number): WorkbookPayload {
  const target = wb.sheets.find((s) => s.id === sheetId);
  if (!target || !count) return wb;
  const moveRef = (ref: string): string | null => {
    const c = parse(ref);
    if (!c) return ref;
    const n = axis === 'row' ? c.row : c.col;
    const span = shiftSpan(n, n, at, count);
    if (!span) return null;
    return axis === 'row' ? refOf(c.col, span[0]) : refOf(span[0], c.row);
  };
  const moveKeys = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).flatMap(([k, v]) => { const to = moveRef(k); return to ? [[to, v]] : []; }));
  const formulas = (s: SheetData) => Object.fromEntries(Object.entries(s.cells).map(([k, v]) => [k, eachRef(v, (name, a, b) => {
    const points = name ? sameSheet(target, name) : s.id === sheetId;
    return points ? shiftParts(a, b, axis, at, count) : [a, b];
  })]));
  const list = <T,>(items: T[], get: (t: T) => string, set: (t: T, v: string) => T) =>
    items.flatMap((t) => { const to = shiftAddress(get(t), axis, at, count); return to ? [set(t, to)] : []; });

  const sheets = wb.sheets.map((s) => {
    const cells = formulas(s);
    if (s.id !== sheetId) return { ...s, cells };
    const charts = s.charts.flatMap((ch) => {
      if (axis === 'row') {
        const span = shiftSpan(ch.startRow - 1, ch.endRow - 1, at, count);
        return span ? [{ ...ch, startRow: span[0] + 1, endRow: span[1] + 1 }] : [];
      }
      const col = (n: number) => shiftSpan(n, n, at, count)?.[0];
      const labelCol = col(ch.labelCol), valueCols = ch.valueCols.flatMap((n) => { const x = col(n); return x === undefined ? [] : [x]; });
      return labelCol === undefined || !valueCols.length ? [] : [{ ...ch, labelCol, valueCols }];
    });
    const colWidths = axis === 'col'
      ? Object.fromEntries(Object.entries(s.colWidths).flatMap(([k, v]) => { const x = shiftSpan(Number(k), Number(k), at, count); return x ? [[x[0], v]] : []; }))
      : s.colWidths;
    return {
      ...s, cells: moveKeys(cells), styles: moveKeys(s.styles), comments: moveKeys(s.comments), colWidths, charts,
      merges: list(s.merges ?? [], (m) => m, (_, v) => v).filter((m) => { const [a, b] = m.split(':'); return !!b && a !== b; }),
      conditionalRules: list(s.conditionalRules, (r) => r.range, (r, range) => ({ ...r, range })),
      validations: list(s.validations, (r) => r.cellRef, (r, cellRef) => ({ ...r, cellRef })),
    };
  });
  const namedRanges = Object.fromEntries(Object.entries(wb.namedRanges).flatMap(([k, v]) => {
    const name = /^(.*)!/.exec(v)?.[1]?.replace(/^'|'$/g, '');
    const points = name ? sameSheet(target, name) : wb.sheets[0]?.id === sheetId;
    if (!points) return [[k, v]];
    const to = shiftAddress(v, axis, at, count);
    return to ? [[k, to]] : [];
  }));
  return { ...wb, sheets, namedRanges };
}

/* ── Blocks of cells ────────────────────────────────────────────────────── */

/** The selection as tab-separated text, the form spreadsheets exchange. */
export const toText = (s: SheetData, r: Range) =>
  Array.from({ length: r.r2 - r.r1 + 1 }, (_, i) => Array.from({ length: r.c2 - r.c1 + 1 }, (_, j) => s.cells[refOf(r.c1 + j, r.r1 + i)] ?? '').join('\t')).join('\n');

export const fromText = (t: string) => t.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((row) => row.split('\t'));

/** Empties the unprotected cells of a range. Formats stay, as in other spreadsheets. */
export function clearContents(s: SheetData, r: Range): SheetData {
  const cells = Object.fromEntries(Object.entries(s.cells).filter(([k]) => { const c = parse(k); return !c || !inRange(r, c.col, c.row) || s.styles[k]?.locked; }));
  return { ...s, cells };
}

export function clearFormats(s: SheetData, r: Range): SheetData {
  const styles = Object.fromEntries(Object.entries(s.styles).filter(([k]) => { const c = parse(k); return !c || !inRange(r, c.col, c.row) || s.styles[k]?.locked; }));
  return { ...s, styles };
}

export interface Clip { text: string; from: Cell; cells: string[][] }

/**
 * Pastes text at the selection. When it is the text this sheet itself just copied, formulas move with it.
 * A single copied cell fills the whole selection. Protected cells are left as they are.
 */
export function paste(s: SheetData, to: Range, value: string, own: Clip | null): { sheet: SheetData; range: Range } {
  const mine = own && own.text === value.replace(/\r/g, '') ? own : null;
  const block = (mine ? mine.cells : fromText(value)).slice(0, 2000).map((r) => r.slice(0, 200));
  const fill = block.length === 1 && block[0].length === 1;
  const rows = fill ? to.r2 - to.r1 + 1 : block.length, cols = fill ? to.c2 - to.c1 + 1 : Math.max(...block.map((r) => r.length));
  const cells = { ...s.cells };
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const ref = refOf(to.c1 + j, to.r1 + i);
    if (s.styles[ref]?.locked) continue;
    let v = (fill ? block[0][0] : block[i]?.[j]) ?? '';
    if (mine) v = moveFormula(v, fill ? to.c1 + j - mine.from.col : to.c1 - mine.from.col, fill ? to.r1 + i - mine.from.row : to.r1 - mine.from.row);
    if (v === '') delete cells[ref]; else cells[ref] = v;
  }
  return { sheet: { ...s, cells }, range: { c1: to.c1, r1: to.r1, c2: to.c1 + cols - 1, r2: to.r1 + rows - 1 } };
}

export const clipOf = (s: SheetData, r: Range): Clip => ({ text: toText(s, r), from: { col: r.c1, row: r.r1 }, cells: fromText(toText(s, r)) });
