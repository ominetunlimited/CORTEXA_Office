/* .xlsx in and out with formatting kept: fonts, fills, borders, alignment, widths, merges, number formats. */
import ExcelJS from 'exceljs';
import type { CellStyle, SheetData, WorkbookPayload } from '../types/office';

export const MAX_ROWS = 2000, MAX_COLS = 60, MAX_SHEETS = 12;
const letters = (n: number): string => (n >= 26 ? letters(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26));
const hex = (argb?: string) => (argb && argb.length >= 6 ? `#${argb.slice(-6)}` : undefined);
const argb = (c: string) => `FF${c.replace('#', '')}`;

export async function importXlsx(data: ArrayBuffer): Promise<{ workbook: WorkbookPayload; warnings: string[] }> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data);
  if (!wb.worksheets.length) throw new Error('No worksheets found in the file.');
  // Refuse rather than cut: a saved copy must never silently lose rows or sheets.
  if (wb.worksheets.length > MAX_SHEETS || wb.worksheets.some((w) => w.rowCount > MAX_ROWS || w.columnCount > MAX_COLS))
    throw new Error(`This workbook is too large to edit here (limit ${MAX_SHEETS} sheets, ${MAX_ROWS} rows, ${MAX_COLS} columns). Download it and use a desktop program.`);
  let themed = false;
  const sheets = wb.worksheets.map((ws, i) => {
    const sheet: SheetData = { id: `sheet-${i + 1}`, name: ws.name, cells: {}, styles: {}, colWidths: {}, freezeRow: ws.views?.[0]?.state === 'frozen' ? ws.views[0].ySplit ?? 0 : 0, freezeCol: ws.views?.[0]?.state === 'frozen' ? ws.views[0].xSplit ?? 0 : 0, comments: {}, conditionalRules: [], validations: [], charts: [], merges: (ws.model as { merges?: string[] }).merges ?? [] };
    for (let c = 1; c <= ws.columnCount; c++) { const w = ws.getColumn(c).width; if (w) sheet.colWidths[c - 1] = Math.round(w * 7 + 5); }
    ws.eachRow((row) => row.eachCell({ includeEmpty: true }, (cell) => {
      if (cell.isMerged && cell.master.address !== cell.address) return;
      const ref = cell.address, v = cell.value;
      if (cell.formula) sheet.cells[ref] = `=${cell.formula}`;
      else if (v instanceof Date) sheet.cells[ref] = v.toISOString().slice(0, 10);
      else if (v !== null && v !== undefined) sheet.cells[ref] = cell.type === ExcelJS.ValueType.Number ? String(v) : cell.text;
      const f = cell.font ?? {}, a = cell.alignment ?? {}, b = cell.border ?? {}, fmt = cell.numFmt ?? '';
      const fill = cell.fill?.type === 'pattern' && cell.fill.pattern === 'solid' ? cell.fill.fgColor : undefined;
      if (f.color?.theme !== undefined || fill?.theme !== undefined) themed = true;
      const st: CellStyle = {
        fontFamily: f.name, fontSize: f.size ? Math.round(f.size * 4 / 3) : undefined, bold: f.bold, italic: f.italic, underline: !!f.underline, strike: f.strike,
        textColor: hex(f.color?.argb), bgColor: hex(fill?.argb), wrap: a.wrapText,
        align: a.horizontal === 'left' || a.horizontal === 'center' || a.horizontal === 'right' ? a.horizontal : undefined,
        valign: a.vertical === 'top' || a.vertical === 'middle' || a.vertical === 'bottom' ? a.vertical : undefined,
        borderTop: !!b.top?.style, borderBottom: !!b.bottom?.style, borderLeft: !!b.left?.style, borderRight: !!b.right?.style,
      };
      const decimals = /\.(0+)/.exec(fmt)?.[1].length ?? 0;
      if (fmt.includes('%')) Object.assign(st, { format: 'percent', decimals });
      else if (/[₦$£€]/.test(fmt)) Object.assign(st, { format: fmt.includes('₦') ? 'currency_ngn' : fmt.includes('£') ? 'currency_gbp' : fmt.includes('€') ? 'currency_eur' : 'currency_usd', decimals });
      else if (/#,##0/.test(fmt)) Object.assign(st, { format: 'number', decimals });
      sheet.styles[ref] = st;
    }));
    const rules = (ws as unknown as { dataValidations: { model: Record<string, { type: string; formulae?: (string | number)[] }> } }).dataValidations?.model ?? {};
    Object.entries(rules).forEach(([ref, v], n) => {
      const first = String(v.formulae?.[0] ?? '');
      if (v.type === 'list' && first.startsWith('"')) sheet.validations.push({ id: `val-${n}`, cellRef: ref, type: 'dropdown', options: first.replace(/^"|"$/g, '').split(',') });
      else if (v.type === 'decimal' || v.type === 'whole') sheet.validations.push({ id: `val-${n}`, cellRef: ref, type: 'number_range', min: Number(v.formulae?.[0]), max: Number(v.formulae?.[1]) });
    });
    const joined: typeof sheet.validations = [];
    for (const v of sheet.validations) {
      const last = joined[joined.length - 1];
      const [, from, fromRow, toCol, toRow] = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(last?.cellRef ?? '') ?? [];
      const [, col, row] = /^([A-Z]+)(\d+)$/.exec(v.cellRef) ?? [];
      const same = last && from && col === from && (toCol ?? from) === col && Number(row) === Number(toRow ?? fromRow) + 1 && JSON.stringify([v.type, v.options, v.min, v.max]) === JSON.stringify([last.type, last.options, last.min, last.max]);
      if (same) last.cellRef = `${from}${fromRow}:${col}${row}`; else joined.push(v);
    }
    sheet.validations = joined;
    const conditional = (ws as unknown as { conditionalFormattings?: { ref: string; rules: { type: string; text?: string; formulae?: string[]; style?: { fill?: { bgColor?: { argb?: string } }; font?: { color?: { argb?: string } } } }[] }[] }).conditionalFormattings ?? [];
    conditional.forEach((c, n) => c.rules.forEach((r, m) => {
      const cmp = /^\$?[A-Z]+\$?\d+\s*([<>=])\s*"?(.*?)"?$/.exec(r.formulae?.[0] ?? '');
      const operator = r.type === 'containsText' ? 'contains' : cmp?.[1] === '>' ? 'gt' : cmp?.[1] === '<' ? 'lt' : cmp ? 'eq' : null;
      const value = r.type === 'containsText' ? r.text ?? /SEARCH\("(.*?)"/.exec(r.formulae?.[0] ?? '')?.[1] ?? '' : cmp?.[2] ?? '';
      if (operator) sheet.conditionalRules.push({ id: `cond-${n}-${m}`, range: c.ref, operator, value, bgColor: hex(r.style?.fill?.bgColor?.argb) ?? '#FFF3A8', textColor: hex(r.style?.font?.color?.argb) ?? '#111111' });
    }));
    return sheet;
  });
  const namedRanges: Record<string, string> = {};
  for (const d of (wb.definedNames.model ?? []) as { name: string; ranges: string[] }[]) {
    if (d.name.startsWith('_') || !d.ranges[0]) continue; // print areas and filters are not names people typed
    const [sheet, range] = d.ranges[0].replace(/\$/g, '').split('!');
    const bare = sheet.replace(/^'|'$/g, '');
    namedRanges[d.name] = bare === sheets[0].name ? range : `${bare}!${range}`;
  }
  return { workbook: { sheets, activeSheetId: sheets[0].id, namedRanges }, warnings: themed ? ['Some theme colours could not be read. The original file is unchanged in the version history.'] : [] };
}

export async function exportXlsx(workbook: WorkbookPayload): Promise<Blob> {
  const wb = new ExcelJS.Workbook();
  for (const s of workbook.sheets) {
    const ws = wb.addWorksheet(s.name, s.freezeRow || s.freezeCol ? { views: [{ state: 'frozen', ySplit: s.freezeRow, xSplit: s.freezeCol }] } : {});
    Object.entries(s.colWidths).forEach(([c, w]) => { ws.getColumn(Number(c) + 1).width = Math.max(2, (w - 5) / 7); });
    const refs = new Set([...Object.keys(s.cells), ...Object.keys(s.styles)]);
    refs.forEach((ref) => {
      const cell = ws.getCell(ref), raw = s.cells[ref], st = s.styles[ref] ?? {};
      if (raw !== undefined && raw !== '') cell.value = raw.startsWith('=') ? { formula: raw.slice(1) } : /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(raw) ? Number(raw) : raw;
      cell.font = { name: st.fontFamily?.split(',')[0], size: st.fontSize ? st.fontSize * 0.75 : undefined, bold: st.bold, italic: st.italic, underline: st.underline, strike: st.strike, color: st.textColor ? { argb: argb(st.textColor) } : undefined };
      if (st.bgColor) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(st.bgColor) } };
      cell.alignment = { horizontal: st.align, vertical: st.valign, wrapText: st.wrap };
      const line = { style: 'thin' as const };
      cell.border = { top: st.border || st.borderTop ? line : undefined, bottom: st.borderDoubleBottom ? { style: 'double' } : st.border || st.borderBottom ? line : undefined, left: st.border || st.borderLeft ? line : undefined, right: st.border || st.borderRight ? line : undefined };
      const dp = st.decimals ? `.${'0'.repeat(st.decimals)}` : '';
      if (st.format === 'percent') cell.numFmt = `0${dp}%`;
      else if (st.format?.startsWith('currency')) cell.numFmt = `"${({ currency_ngn: '₦', currency_gbp: '£', currency_eur: '€' } as Record<string, string>)[st.format] ?? '$'}"#,##0${dp}`;
      else if (st.format === 'number') cell.numFmt = `#,##0${dp}`;
    });
    s.merges?.forEach((m) => ws.mergeCells(m));
    // Dropdown and number rules, and highlight rules, travel with the file.
    for (const v of s.validations ?? []) {
      const rule = v.type === 'dropdown'
        ? { type: 'list' as const, allowBlank: true, showErrorMessage: true, formulae: [`"${(v.options ?? []).join(',')}"`] }
        : { type: 'decimal' as const, allowBlank: true, showErrorMessage: true, operator: 'between' as const, formulae: [v.min ?? -1e307, v.max ?? 1e307] };
      (ws as unknown as { dataValidations: { add(ref: string, r: unknown): void } }).dataValidations.add(v.cellRef, rule);
    }
    (s.conditionalRules ?? []).forEach((r, priority) => {
      const style = { fill: { type: 'pattern' as const, pattern: 'solid' as const, bgColor: { argb: argb(r.bgColor) } }, font: { color: { argb: argb(r.textColor) } } };
      const first = r.range.split(':')[0];
      const rule = r.operator === 'contains'
        ? { type: 'containsText' as const, operator: 'containsText' as const, text: r.value, priority: priority + 1, style }
        : { type: 'expression' as const, priority: priority + 1, style, formulae: [`${first}${r.operator === 'gt' ? '>' : r.operator === 'lt' ? '<' : '='}${Number.isFinite(Number(r.value)) && r.value.trim() ? r.value : `"${r.value.replace(/"/g, '""')}"`}`] };
      ws.addConditionalFormatting({ ref: r.range, rules: [rule] });
    });
  }
  // Named ranges, so formulas that use them still work in Excel and LibreOffice.
  for (const [name, ref] of Object.entries(workbook.namedRanges ?? {})) {
    const [sheet, range] = ref.includes('!') ? ref.split('!') : [workbook.sheets[0].name, ref];
    wb.definedNames.add(`'${sheet.replace(/'/g, '')}'!${range.replace(/\$/g, '').replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}`, name);
  }
  return new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
