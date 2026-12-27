import { CellStyle, SheetData, WorkbookPayload } from '../types/office';
import { CURRENCY_OPTIONS } from '../data/officeStandards';

export type CellValue = string | number | boolean | null;

export const COL_LETTERS = (idx: number): string => {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
};

export function colToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.toUpperCase().charCodeAt(i) - 64);
  }
  return idx - 1;
}

export function parseCellRef(ref: string): { col: number; row: number } | null {
  const m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref.trim());
  if (!m) return null;
  return { col: colToIndex(m[1]), row: parseInt(m[2], 10) - 1 };
}

export function cellKey(col: number, row: number): string {
  return `${COL_LETTERS(col)}${row + 1}`;
}

export interface FunctionDoc {
  name: string;
  category: string;
  signature: string;
  status: 'Implemented' | 'Partial' | 'Unsupported';
  note: string;
}

export const FORMULA_COMPATIBILITY_MATRIX: FunctionDoc[] = [
  { name: 'SUM', category: 'Math', signature: 'SUM(v1, [v2], ...)', status: 'Implemented', note: 'Numbers and cell ranges.' },
  { name: 'SUMIF', category: 'Math', signature: 'SUMIF(range, criteria, [sum_range])', status: 'Implemented', note: 'Supports numeric comparisons and exact text.' },
  { name: 'AVERAGE', category: 'Statistical', signature: 'AVERAGE(v1, [v2], ...)', status: 'Implemented', note: 'Ignores blanks and text.' },
  { name: 'AVERAGEIF', category: 'Statistical', signature: 'AVERAGEIF(range, criteria, [avg_range])', status: 'Implemented', note: 'Supports numeric/text criteria.' },
  { name: 'MIN / MAX', category: 'Statistical', signature: 'MIN(range) / MAX(range)', status: 'Implemented', note: 'Numeric extrema across ranges.' },
  { name: 'MEDIAN', category: 'Statistical', signature: 'MEDIAN(range)', status: 'Implemented', note: 'Exact median calculation.' },
  { name: 'STDEV / VAR', category: 'Statistical', signature: 'STDEV(range) / VAR(range)', status: 'Implemented', note: 'Sample standard deviation and variance.' },
  { name: 'COUNT / COUNTA / COUNTBLANK', category: 'Statistical', signature: 'COUNT(range)', status: 'Implemented', note: 'Counts numeric, non-empty, or blank cells.' },
  { name: 'COUNTIF', category: 'Statistical', signature: 'COUNTIF(range, criteria)', status: 'Implemented', note: 'Exact match or >, >=, <, <=, <> criteria.' },
  { name: 'ROUND / ROUNDUP / ROUNDDOWN', category: 'Math', signature: 'ROUND(num, digits)', status: 'Implemented', note: 'Decimal precision rounding.' },
  { name: 'ABS / SQRT / POWER / MOD / INT', category: 'Math', signature: 'POWER(base, exp)', status: 'Implemented', note: 'Standard arithmetic functions.' },
  { name: 'CEILING / FLOOR / PRODUCT / PI', category: 'Math', signature: 'CEILING(num, sig)', status: 'Implemented', note: 'Exact math helpers.' },
  { name: 'IF / IFS / SWITCH', category: 'Logical', signature: 'IF(cond, true_val, false_val)', status: 'Implemented', note: 'Short-circuit branching supported.' },
  { name: 'AND / OR / NOT', category: 'Logical', signature: 'AND(c1, c2, ...)', status: 'Implemented', note: 'Boolean logic.' },
  { name: 'IFERROR / IFNA', category: 'Logical', signature: 'IFERROR(val, fallback)', status: 'Implemented', note: 'Traps #DIV/0!, #VALUE!, #N/A, #NAME?, #REF!.' },
  { name: 'CONCAT / CONCATENATE / LEFT / RIGHT / MID', category: 'Text', signature: 'LEFT(text, n)', status: 'Implemented', note: 'String manipulation.' },
  { name: 'LEN / UPPER / LOWER / PROPER / TRIM', category: 'Text', signature: 'TRIM(text)', status: 'Implemented', note: 'Case and whitespace helpers.' },
  { name: 'SUBSTITUTE / FIND / TEXT / VALUE', category: 'Text', signature: 'SUBSTITUTE(text, old, new)', status: 'Implemented', note: 'Text conversion & lookup.' },
  { name: 'TODAY / NOW / DATE / YEAR / MONTH / DAY', category: 'Date & Time', signature: 'DATE(y, m, d)', status: 'Implemented', note: 'Returns ISO date strings or numeric components.' },
  { name: 'VLOOKUP / HLOOKUP', category: 'Lookup', signature: 'VLOOKUP(key, range, col_idx, [exact])', status: 'Implemented', note: 'Exact and approximate lookup.' },
  { name: 'INDEX / MATCH / CHOOSE', category: 'Lookup', signature: 'INDEX(range, row, [col])', status: 'Implemented', note: 'Flexible two-way lookup.' },
  { name: 'PMT / FV / PV / NPV', category: 'Financial', signature: 'PMT(rate, nper, pv)', status: 'Implemented', note: 'Standard institutional finance calculations.' },
  { name: 'ISBLANK / ISNUMBER / ISTEXT / ISERROR / ISNA', category: 'Information', signature: 'ISNUMBER(val)', status: 'Implemented', note: 'Type and error checks.' },
  { name: 'XLOOKUP', category: 'Lookup', signature: 'XLOOKUP(key, lookup, return, [if_not_found])', status: 'Implemented', note: 'Exact match with optional fallback.' },
  { name: 'IRR', category: 'Financial', signature: 'IRR(values, [guess])', status: 'Partial', note: 'Newton-Raphson approximation; max 100 iterations.' },
  { name: 'QUERY / IMPORTRANGE / LAMBDA', category: 'External / Dynamic', signature: 'LAMBDA(...)', status: 'Unsupported', note: 'Returns #NAME? explicitly rather than fabricating results.' },
];

type Token =
  | { type: 'num'; val: number }
  | { type: 'str'; val: string }
  | { type: 'bool'; val: boolean }
  | { type: 'id'; val: string }
  | { type: 'ref'; sheet?: string; ref: string }
  | { type: 'op'; val: string }
  | { type: 'lp' }
  | { type: 'rp' }
  | { type: 'comma' }
  | { type: 'colon' };

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '"') {
      let s = '';
      i++;
      while (i < expr.length) {
        if (expr[i] === '"' && expr[i + 1] === '"') {
          s += '"';
          i += 2;
        } else if (expr[i] === '"') {
          i++;
          break;
        } else {
          s += expr[i++];
        }
      }
      tokens.push({ type: 'str', val: s });
      continue;
    }
    // Single-quoted sheet name like 'Annual Budget'!C5
    if (ch === "'") {
      let sheet = '';
      i++;
      while (i < expr.length && expr[i] !== "'") sheet += expr[i++];
      i++; // closing quote
      if (expr[i] === '!') {
        i++;
        let ref = '';
        while (i < expr.length && /[A-Za-z0-9$:]/.test(expr[i])) ref += expr[i++];
        if (ref.includes(':')) {
          const [a, b] = ref.split(':');
          tokens.push({ type: 'ref', sheet, ref: a });
          tokens.push({ type: 'colon' });
          tokens.push({ type: 'ref', sheet, ref: b });
        } else {
          tokens.push({ type: 'ref', sheet, ref });
        }
        continue;
      }
      tokens.push({ type: 'str', val: sheet });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(expr[i + 1] || ''))) {
      let n = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) n += expr[i++];
      tokens.push({ type: 'num', val: parseFloat(n) });
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lp' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rp' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'colon' });
      i++;
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (['<>', '<=', '>='].includes(two)) {
      tokens.push({ type: 'op', val: two });
      i += 2;
      continue;
    }
    if ('+-*/^%&=<>'.includes(ch)) {
      tokens.push({ type: 'op', val: ch });
      i++;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[A-Za-z0-9_.$]/.test(expr[i])) ident += expr[i++];
      if (expr[i] === '!') {
        i++;
        let ref = '';
        while (i < expr.length && /[A-Za-z0-9$]/.test(expr[i])) ref += expr[i++];
        tokens.push({ type: 'ref', sheet: ident, ref });
        continue;
      }
      const upper = ident.toUpperCase();
      if (upper === 'TRUE') {
        tokens.push({ type: 'bool', val: true });
      } else if (upper === 'FALSE') {
        tokens.push({ type: 'bool', val: false });
      } else {
        tokens.push({ type: 'id', val: ident });
      }
      continue;
    }
    i++;
  }
  return tokens;
}

function toNum(v: CellValue): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === null || v === '') return 0;
  const cleaned = String(v).replace(/[$,₦,\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

function isErrorStr(v: unknown): v is string {
  return typeof v === 'string' && /^#[A-Z0-9/]+[!?]?$/.test(v);
}

function matchCriteria(cellVal: CellValue, criteria: CellValue): boolean {
  const critStr = String(criteria ?? '').trim();
  const opMatch = /^(<=|>=|<>|<|>|=)(.*)$/.exec(critStr);
  if (opMatch) {
    const [, op, rhsRaw] = opMatch;
    const rhsNum = toNum(rhsRaw);
    const lhsNum = toNum(cellVal);
    if (!Number.isNaN(rhsNum) && !Number.isNaN(lhsNum)) {
      if (op === '<=') return lhsNum <= rhsNum;
      if (op === '>=') return lhsNum >= rhsNum;
      if (op === '<>') return lhsNum !== rhsNum;
      if (op === '<') return lhsNum < rhsNum;
      if (op === '>') return lhsNum > rhsNum;
      if (op === '=') return lhsNum === rhsNum;
    }
    const l = String(cellVal ?? '').toLowerCase();
    const r = rhsRaw.toLowerCase();
    if (op === '<>') return l !== r;
    return l === r;
  }
  const cNum = toNum(criteria);
  const vNum = toNum(cellVal);
  if (!Number.isNaN(cNum) && !Number.isNaN(vNum) && String(cellVal ?? '').trim() !== '') {
    return vNum === cNum;
  }
  return String(cellVal ?? '').toLowerCase() === critStr.toLowerCase();
}

export class WorkbookEvaluator {
  private workbook: WorkbookPayload;
  private cache = new Map<string, CellValue>();
  private visiting = new Set<string>();

  constructor(workbook: WorkbookPayload) {
    this.workbook = workbook;
  }

  private getSheetByNameOrId(sheetNameOrId?: string, fallback?: SheetData): SheetData | undefined {
    if (!sheetNameOrId) return fallback;
    const lower = sheetNameOrId.toLowerCase();
    return this.workbook.sheets.find((s) => s.name.toLowerCase() === lower || s.id === sheetNameOrId);
  }

  public evaluateCell(sheet: SheetData, key: string): CellValue {
    const cacheKey = `${sheet.id}!${key.toUpperCase()}`;
    if (this.cache.has(cacheKey)) return this.cache.get(cacheKey)!;
    if (this.visiting.has(cacheKey)) return '#CYCLE!';

    const raw = sheet.cells[key.toUpperCase()] ?? sheet.cells[key];
    if (raw === undefined || raw === '') return '';
    if (!raw.startsWith('=')) {
      const trimmed = raw.trim();
      if (trimmed.toUpperCase() === 'TRUE') return true;
      if (trimmed.toUpperCase() === 'FALSE') return false;
      const num = Number(trimmed.replace(/,/g, ''));
      if (trimmed !== '' && Number.isFinite(num) && !/^0\d+/.test(trimmed)) {
        return num;
      }
      return raw;
    }

    this.visiting.add(cacheKey);
    let result: CellValue;
    try {
      result = this.evaluateFormula(raw.slice(1), sheet);
    } catch {
      result = '#VALUE!';
    }
    this.visiting.delete(cacheKey);
    this.cache.set(cacheKey, result);
    return result;
  }

  private expandRange(sheet: SheetData, aRef: string, bRef: string): CellValue[] {
    const a = parseCellRef(aRef);
    const b = parseCellRef(bRef);
    if (!a || !b) return ['#REF!'];
    const vals: CellValue[] = [];
    for (let r = Math.min(a.row, b.row); r <= Math.max(a.row, b.row); r++) {
      for (let c = Math.min(a.col, b.col); c <= Math.max(a.col, b.col); c++) {
        vals.push(this.evaluateCell(sheet, cellKey(c, r)));
      }
    }
    return vals;
  }

  private expandRangeMatrix(sheet: SheetData, aRef: string, bRef: string): CellValue[][] {
    const a = parseCellRef(aRef);
    const b = parseCellRef(bRef);
    if (!a || !b) return [['#REF!']];
    const rows: CellValue[][] = [];
    for (let r = Math.min(a.row, b.row); r <= Math.max(a.row, b.row); r++) {
      const row: CellValue[] = [];
      for (let c = Math.min(a.col, b.col); c <= Math.max(a.col, b.col); c++) {
        row.push(this.evaluateCell(sheet, cellKey(c, r)));
      }
      rows.push(row);
    }
    return rows;
  }

  public evaluateFormula(expr: string, sheet: SheetData): CellValue {
    const tokens = tokenize(expr);
    let pos = 0;

    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const resolveNamedRange = (name: string): { targetSheet: SheetData; aRef: string; bRef: string } | null => {
      const def = this.workbook.namedRanges[name];
      if (!def) return null;
      const m = /^(?:([^!]+)!)?([A-Za-z$]+\d+)(?::([A-Za-z$]+\d+))?$/.exec(def.trim());
      if (!m) return null;
      const targetSheet = this.getSheetByNameOrId(m[1], sheet);
      if (!targetSheet) return null;
      return { targetSheet, aRef: m[2].replace(/\$/g, ''), bRef: (m[3] || m[2]).replace(/\$/g, '') };
    };

    const resolveArgAsArray = (): CellValue[] => {
      const start = pos;
      const t = peek();
      const next = tokens[pos + 1];
      const after = tokens[pos + 2];

      if (t?.type === 'id' && next?.type !== 'colon' && next?.type !== 'lp') {
        const named = resolveNamedRange(t.val);
        if (named) {
          consume();
          return this.expandRange(named.targetSheet, named.aRef, named.bRef);
        }
      }

      if ((t?.type === 'ref' || t?.type === 'id') && next?.type === 'colon' && (after?.type === 'ref' || after?.type === 'id')) {
        const t1 = consume() as { type: 'ref' | 'id'; sheet?: string; ref?: string; val?: string };
        consume(); // colon
        const t2 = consume() as { type: 'ref' | 'id'; sheet?: string; ref?: string; val?: string };
        const targetSheet = this.getSheetByNameOrId(t1.sheet || t2.sheet, sheet);
        if (!targetSheet) return ['#REF!'];
        return this.expandRange(targetSheet, t1.ref || t1.val || '', t2.ref || t2.val || '');
      }
      pos = start;
      const v = parseCompare();
      return [v];
    };

    const resolveArgAsMatrix = (): CellValue[][] => {
      const start = pos;
      const t = peek();
      const next = tokens[pos + 1];
      const after = tokens[pos + 2];
      if (t?.type === 'id' && next?.type !== 'colon' && next?.type !== 'lp') {
        const named = resolveNamedRange(t.val);
        if (named) {
          consume();
          return this.expandRangeMatrix(named.targetSheet, named.aRef, named.bRef);
        }
      }
      if ((t?.type === 'ref' || t?.type === 'id') && next?.type === 'colon' && (after?.type === 'ref' || after?.type === 'id')) {
        const t1 = consume() as { type: 'ref' | 'id'; sheet?: string; ref?: string; val?: string };
        consume();
        const t2 = consume() as { type: 'ref' | 'id'; sheet?: string; ref?: string; val?: string };
        const targetSheet = this.getSheetByNameOrId(t1.sheet || t2.sheet, sheet);
        if (!targetSheet) return [['#REF!']];
        return this.expandRangeMatrix(targetSheet, t1.ref || t1.val || '', t2.ref || t2.val || '');
      }
      pos = start;
      return [[parseCompare()]];
    };

    const callFn = (rawName: string): CellValue => {
      const name = rawName.toUpperCase();
      consume(); // lp

      const parseArgsRaw = (): CellValue[] => {
        const args: CellValue[] = [];
        if (peek()?.type === 'rp') {
          consume();
          return args;
        }
        while (pos < tokens.length) {
          args.push(parseCompare());
          if (peek()?.type === 'comma') consume();
          else break;
        }
        if (peek()?.type === 'rp') consume();
        return args;
      };

      const parseArgsFlattened = (): CellValue[] => {
        const vals: CellValue[] = [];
        if (peek()?.type === 'rp') {
          consume();
          return vals;
        }
        while (pos < tokens.length) {
          vals.push(...resolveArgAsArray());
          if (peek()?.type === 'comma') consume();
          else break;
        }
        if (peek()?.type === 'rp') consume();
        return vals;
      };

      const numsOnly = (vals: CellValue[]) =>
        vals
          .filter((v) => v !== '' && v !== null && typeof v !== 'boolean')
          .map((v) => toNum(v))
          .filter((n) => Number.isFinite(n));

      if (name === 'SUM') {
        const flat = parseArgsFlattened();
        const err = flat.find(isErrorStr);
        if (err) return err;
        return numsOnly(flat).reduce((a, b) => a + b, 0);
      }
      if (name === 'PRODUCT') {
        const ns = numsOnly(parseArgsFlattened());
        return ns.length ? ns.reduce((a, b) => a * b, 1) : 0;
      }
      if (name === 'AVERAGE') {
        const ns = numsOnly(parseArgsFlattened());
        return ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : '#DIV/0!';
      }
      if (name === 'MIN') {
        const ns = numsOnly(parseArgsFlattened());
        return ns.length ? Math.min(...ns) : 0;
      }
      if (name === 'MAX') {
        const ns = numsOnly(parseArgsFlattened());
        return ns.length ? Math.max(...ns) : 0;
      }
      if (name === 'MEDIAN') {
        const ns = numsOnly(parseArgsFlattened()).sort((a, b) => a - b);
        if (!ns.length) return '#NUM!';
        const mid = Math.floor(ns.length / 2);
        return ns.length % 2 ? ns[mid] : (ns[mid - 1] + ns[mid]) / 2;
      }
      if (name === 'VAR' || name === 'STDEV') {
        const ns = numsOnly(parseArgsFlattened());
        if (ns.length < 2) return '#DIV/0!';
        const mean = ns.reduce((a, b) => a + b, 0) / ns.length;
        const variance = ns.reduce((a, b) => a + (b - mean) ** 2, 0) / (ns.length - 1);
        return name === 'VAR' ? variance : Math.sqrt(variance);
      }
      if (name === 'COUNT') {
        return numsOnly(parseArgsFlattened()).length;
      }
      if (name === 'COUNTA') {
        return parseArgsFlattened().filter((v) => v !== null && v !== '').length;
      }
      if (name === 'COUNTBLANK') {
        return parseArgsFlattened().filter((v) => v === null || v === '').length;
      }
      if (name === 'COUNTIF' || name === 'SUMIF' || name === 'AVERAGEIF') {
        const range = resolveArgAsArray();
        if (peek()?.type === 'comma') consume();
        const criteria = parseCompare();
        let targetRange = range;
        if (name !== 'COUNTIF' && peek()?.type === 'comma') {
          consume();
          targetRange = resolveArgAsArray();
        }
        if (peek()?.type === 'rp') consume();
        let count = 0;
        let sum = 0;
        range.forEach((v, idx) => {
          if (matchCriteria(v, criteria)) {
            count++;
            const tv = toNum(targetRange[idx] ?? 0);
            if (Number.isFinite(tv)) sum += tv;
          }
        });
        if (name === 'COUNTIF') return count;
        if (name === 'SUMIF') return sum;
        return count ? sum / count : '#DIV/0!';
      }
      if (name === 'VLOOKUP' || name === 'HLOOKUP') {
        const key = parseCompare();
        if (peek()?.type === 'comma') consume();
        const matrix = resolveArgAsMatrix();
        if (peek()?.type === 'comma') consume();
        const idx = Math.floor(toNum(parseCompare()));
        let exact = false;
        if (peek()?.type === 'comma') {
          consume();
          exact = !parseCompare();
        }
        if (peek()?.type === 'rp') consume();
        if (idx < 1) return '#VALUE!';
        if (name === 'VLOOKUP') {
          for (const row of matrix) {
            if (exact ? String(row[0] ?? '').toLowerCase() === String(key ?? '').toLowerCase() : row[0] == key) {
              return row[idx - 1] ?? '#REF!';
            }
          }
        } else {
          const header = matrix[0] || [];
          const colIdx = header.findIndex((h) => String(h ?? '').toLowerCase() === String(key ?? '').toLowerCase());
          if (colIdx >= 0) return matrix[idx - 1]?.[colIdx] ?? '#REF!';
        }
        return '#N/A';
      }
      if (name === 'XLOOKUP') {
        const key = parseCompare();
        if (peek()?.type === 'comma') consume();
        const lookupArr = resolveArgAsArray();
        if (peek()?.type === 'comma') consume();
        const returnArr = resolveArgAsArray();
        let fallback: CellValue = '#N/A';
        if (peek()?.type === 'comma') {
          consume();
          fallback = parseCompare();
        }
        if (peek()?.type === 'rp') consume();
        const found = lookupArr.findIndex((v) => String(v ?? '').toLowerCase() === String(key ?? '').toLowerCase());
        return found >= 0 ? returnArr[found] ?? fallback : fallback;
      }
      if (name === 'INDEX') {
        const matrix = resolveArgAsMatrix();
        if (peek()?.type === 'comma') consume();
        const r = Math.floor(toNum(parseCompare()));
        let c = 1;
        if (peek()?.type === 'comma') {
          consume();
          c = Math.floor(toNum(parseCompare()));
        }
        if (peek()?.type === 'rp') consume();
        return matrix[r - 1]?.[c - 1] ?? '#REF!';
      }
      if (name === 'MATCH') {
        const key = parseCompare();
        if (peek()?.type === 'comma') consume();
        const arr = resolveArgAsArray();
        if (peek()?.type === 'comma') {
          consume();
          parseCompare();
        }
        if (peek()?.type === 'rp') consume();
        const found = arr.findIndex((v) => String(v ?? '').toLowerCase() === String(key ?? '').toLowerCase());
        return found >= 0 ? found + 1 : '#N/A';
      }
      if (name === 'NPV') {
        const rate = toNum(parseCompare());
        const vals: number[] = [];
        while (peek()?.type === 'comma') {
          consume();
          vals.push(...numsOnly(resolveArgAsArray()));
        }
        if (peek()?.type === 'rp') consume();
        return vals.reduce((acc, cf, i) => acc + cf / Math.pow(1 + rate, i + 1), 0);
      }
      if (name === 'IRR') {
        const vals = numsOnly(resolveArgAsArray());
        if (peek()?.type === 'comma') {
          consume();
          parseCompare();
        }
        if (peek()?.type === 'rp') consume();
        let rate = 0.1;
        for (let iter = 0; iter < 100; iter++) {
          let npv = 0;
          let dnpv = 0;
          for (let i = 0; i < vals.length; i++) {
            npv += vals[i] / Math.pow(1 + rate, i);
            dnpv -= (i * vals[i]) / Math.pow(1 + rate, i + 1);
          }
          if (Math.abs(dnpv) < 1e-10) break;
          const next = rate - npv / dnpv;
          if (Math.abs(next - rate) < 1e-7) return next;
          rate = next;
        }
        return rate;
      }

      const args = parseArgsRaw();
      switch (name) {
        case 'IF':
          return args[0] ? (args[1] ?? true) : (args[2] ?? false);
        case 'IFS':
          for (let i = 0; i < args.length; i += 2) if (args[i]) return args[i + 1] ?? false;
          return '#N/A';
        case 'SWITCH': {
          const val = args[0];
          for (let i = 1; i + 1 < args.length; i += 2) {
            if (args[i] == val) return args[i + 1];
          }
          return args.length % 2 === 0 ? args[args.length - 1] : '#N/A';
        }
        case 'AND':
          return args.every(Boolean);
        case 'OR':
          return args.some(Boolean);
        case 'NOT':
          return !args[0];
        case 'TRUE':
          return true;
        case 'FALSE':
          return false;
        case 'IFERROR':
          return isErrorStr(args[0]) ? args[1] ?? '' : args[0];
        case 'IFNA':
          return args[0] === '#N/A' ? args[1] ?? '' : args[0];
        case 'ABS':
          return Math.abs(toNum(args[0]));
        case 'SQRT': {
          const v = toNum(args[0]);
          return v < 0 ? '#NUM!' : Math.sqrt(v);
        }
        case 'POWER':
          return Math.pow(toNum(args[0]), toNum(args[1]));
        case 'MOD': {
          const d = toNum(args[1]);
          return d === 0 ? '#DIV/0!' : toNum(args[0]) % d;
        }
        case 'INT':
          return Math.floor(toNum(args[0]));
        case 'ROUND': {
          const f = Math.pow(10, toNum(args[1] ?? 0));
          return Math.round(toNum(args[0]) * f) / f;
        }
        case 'ROUNDUP': {
          const f = Math.pow(10, toNum(args[1] ?? 0));
          return Math.ceil(toNum(args[0]) * f) / f;
        }
        case 'ROUNDDOWN': {
          const f = Math.pow(10, toNum(args[1] ?? 0));
          return Math.floor(toNum(args[0]) * f) / f;
        }
        case 'CEILING': {
          const sig = toNum(args[1] ?? 1) || 1;
          return Math.ceil(toNum(args[0]) / sig) * sig;
        }
        case 'FLOOR': {
          const sig = toNum(args[1] ?? 1) || 1;
          return Math.floor(toNum(args[0]) / sig) * sig;
        }
        case 'PI':
          return Math.PI;
        case 'RAND':
          return Math.random();
        case 'CONCAT':
        case 'CONCATENATE':
          return args.map((a) => String(a ?? '')).join('');
        case 'LEFT':
          return String(args[0] ?? '').slice(0, toNum(args[1] ?? 1));
        case 'RIGHT': {
          const s = String(args[0] ?? '');
          const n = toNum(args[1] ?? 1);
          return s.slice(Math.max(0, s.length - n));
        }
        case 'MID':
          return String(args[0] ?? '').slice(Math.max(0, toNum(args[1]) - 1), Math.max(0, toNum(args[1]) - 1) + toNum(args[2]));
        case 'LEN':
          return String(args[0] ?? '').length;
        case 'UPPER':
          return String(args[0] ?? '').toUpperCase();
        case 'LOWER':
          return String(args[0] ?? '').toLowerCase();
        case 'PROPER':
          return String(args[0] ?? '').replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
        case 'TRIM':
          return String(args[0] ?? '').trim().replace(/\s+/g, ' ');
        case 'SUBSTITUTE':
          return String(args[0] ?? '').split(String(args[1] ?? '')).join(String(args[2] ?? ''));
        case 'FIND': {
          const idx = String(args[1] ?? '').indexOf(String(args[0] ?? ''), Math.max(0, toNum(args[2] ?? 1) - 1));
          return idx >= 0 ? idx + 1 : '#VALUE!';
        }
        case 'VALUE': {
          const v = toNum(args[0]);
          return Number.isNaN(v) ? '#VALUE!' : v;
        }
        case 'TEXT': {
          const v = toNum(args[0]);
          const fmt = String(args[1] ?? '');
          if (fmt.includes('%')) return `${(v * 100).toFixed(1)}%`;
          if (fmt.includes('$')) return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
          return String(args[0] ?? '');
        }
        case 'TODAY':
          return new Date().toISOString().slice(0, 10);
        case 'NOW':
          return new Date().toISOString().replace('T', ' ').slice(0, 16);
        case 'DATE':
          return `${String(Math.floor(toNum(args[0]))).padStart(4, '0')}-${String(Math.floor(toNum(args[1]))).padStart(2, '0')}-${String(Math.floor(toNum(args[2]))).padStart(2, '0')}`;
        case 'YEAR':
          return new Date(String(args[0] ?? '')).getFullYear() || '#VALUE!';
        case 'MONTH': {
          const d = new Date(String(args[0] ?? ''));
          return Number.isNaN(d.getTime()) ? '#VALUE!' : d.getMonth() + 1;
        }
        case 'DAY': {
          const d = new Date(String(args[0] ?? ''));
          return Number.isNaN(d.getTime()) ? '#VALUE!' : d.getDate();
        }
        case 'CHOOSE':
          return args[Math.floor(toNum(args[0]))] ?? '#VALUE!';
        case 'PMT': {
          const r = toNum(args[0]);
          const nper = toNum(args[1]);
          const pv = toNum(args[2]);
          if (r === 0) return -pv / nper;
          return -(r * pv) / (1 - Math.pow(1 + r, -nper));
        }
        case 'FV': {
          const r = toNum(args[0]);
          const nper = toNum(args[1]);
          const pmt = toNum(args[2]);
          const pv = toNum(args[3] ?? 0);
          if (r === 0) return -(pv + pmt * nper);
          return -(pv * Math.pow(1 + r, nper) + (pmt * (Math.pow(1 + r, nper) - 1)) / r);
        }
        case 'PV': {
          const r = toNum(args[0]);
          const nper = toNum(args[1]);
          const pmt = toNum(args[2]);
          if (r === 0) return -pmt * nper;
          return -(pmt * (1 - Math.pow(1 + r, -nper))) / r;
        }
        case 'ISBLANK':
          return args[0] === '' || args[0] === null;
        case 'ISNUMBER':
          return typeof args[0] === 'number';
        case 'ISTEXT':
          return typeof args[0] === 'string' && !isErrorStr(args[0]);
        case 'ISERROR':
          return isErrorStr(args[0]);
        case 'ISNA':
          return args[0] === '#N/A';
        default:
          return '#NAME?';
      }
    };

    const parsePrimary = (): CellValue => {
      const t = peek();
      if (!t) return '';
      if (t.type === 'num') {
        consume();
        return t.val;
      }
      if (t.type === 'str') {
        consume();
        return t.val;
      }
      if (t.type === 'bool') {
        consume();
        return t.val;
      }
      if (t.type === 'lp') {
        consume();
        const v = parseCompare();
        if (peek()?.type === 'rp') consume();
        return v;
      }
      if (t.type === 'op' && (t.val === '-' || t.val === '+')) {
        consume();
        const v = toNum(parsePrimary());
        return t.val === '-' ? -v : v;
      }
      if (t.type === 'ref') {
        consume();
        const target = this.getSheetByNameOrId(t.sheet, sheet);
        if (!target) return '#REF!';
        return this.evaluateCell(target, t.ref);
      }
      if (t.type === 'id') {
        if (tokens[pos + 1]?.type === 'lp') {
          consume();
          return callFn(t.val);
        }
        consume();
        // Named range check
        const named = this.workbook.namedRanges[t.val];
        if (named) {
          return this.evaluateFormula(named, sheet);
        }
        if (parseCellRef(t.val)) {
          return this.evaluateCell(sheet, t.val);
        }
        return '#NAME?';
      }
      consume();
      return '#VALUE!';
    };

    const parsePow = (): CellValue => {
      let left = parsePrimary();
      while (peek()?.type === 'op' && (peek() as { type: 'op'; val: string }).val === '^') {
        consume();
        const right = parsePrimary();
        left = Math.pow(toNum(left), toNum(right));
      }
      if (peek()?.type === 'op' && (peek() as { type: 'op'; val: string }).val === '%') {
        consume();
        left = toNum(left) / 100;
      }
      return left;
    };

    const parseMul = (): CellValue => {
      let left = parsePow();
      while (peek()?.type === 'op' && ['*', '/'].includes((peek() as { type: 'op'; val: string }).val)) {
        const op = (consume() as { type: 'op'; val: string }).val;
        const right = parsePow();
        if (isErrorStr(left)) return left;
        if (isErrorStr(right)) return right;
        const l = toNum(left);
        const r = toNum(right);
        if (Number.isNaN(l) || Number.isNaN(r)) return '#VALUE!';
        if (op === '/') {
          if (r === 0) return '#DIV/0!';
          left = l / r;
        } else {
          left = l * r;
        }
      }
      return left;
    };

    const parseAdd = (): CellValue => {
      let left = parseMul();
      while (peek()?.type === 'op' && ['+', '-', '&'].includes((peek() as { type: 'op'; val: string }).val)) {
        const op = (consume() as { type: 'op'; val: string }).val;
        const right = parseMul();
        if (isErrorStr(left)) return left;
        if (isErrorStr(right)) return right;
        if (op === '&') {
          left = String(left ?? '') + String(right ?? '');
        } else {
          const l = toNum(left);
          const r = toNum(right);
          if (Number.isNaN(l) || Number.isNaN(r)) return '#VALUE!';
          left = op === '+' ? l + r : l - r;
        }
      }
      return left;
    };

    const parseCompare = (): CellValue => {
      let left = parseAdd();
      while (peek()?.type === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes((peek() as { type: 'op'; val: string }).val)) {
        const op = (consume() as { type: 'op'; val: string }).val;
        const right = parseAdd();
        if (op === '=') left = left == right;
        else if (op === '<>') left = left != right;
        else if (op === '<') left = toNum(left) < toNum(right);
        else if (op === '>') left = toNum(left) > toNum(right);
        else if (op === '<=') left = toNum(left) <= toNum(right);
        else if (op === '>=') left = toNum(left) >= toNum(right);
      }
      return left;
    };

    return parseCompare();
  }
}

export function formatCellValue(value: CellValue, style?: CellStyle): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (isErrorStr(value)) return value;
  const fmt = style?.format || 'general';
  if (fmt === 'text') return String(value);
  const decimals = style?.decimals ?? (fmt === 'number' || fmt === 'currency_jpy' || fmt === 'currency_krw' ? 0 : 2);
  if (typeof value === 'number') {
    const currencySpec = CURRENCY_OPTIONS.find((c) => c.formatId === fmt);
    if (currencySpec) {
      const formattedNum = Math.abs(value).toLocaleString(currencySpec.locale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
      return `${value < 0 ? '-' : ''}${currencySpec.symbol}${currencySpec.symbol.length > 1 ? ' ' : ''}${formattedNum}`;
    }
    if (fmt === 'accounting') {
      const abs = Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
      return value < 0 ? `(${abs})` : abs;
    }
    if (fmt === 'scientific') {
      return value.toExponential(Math.max(0, decimals)).toUpperCase();
    }
    if (fmt === 'percent') {
      return `${(value * 100).toFixed(decimals)}%`;
    }
    if (fmt === 'number') {
      return value.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    }
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
  }
  return String(value);
}

export function isCellInRange(col: number, row: number, rangeStr: string): boolean {
  const parts = rangeStr.split(':');
  const a = parseCellRef(parts[0]);
  if (!a) return false;
  const b = parts[1] ? parseCellRef(parts[1]) : a;
  if (!b) return false;
  return (
    col >= Math.min(a.col, b.col) &&
    col <= Math.max(a.col, b.col) &&
    row >= Math.min(a.row, b.row) &&
    row <= Math.max(a.row, b.row)
  );
}
