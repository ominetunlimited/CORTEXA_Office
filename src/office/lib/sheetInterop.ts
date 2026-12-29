import * as XLSX from 'xlsx';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { SheetData, WorkbookPayload } from '../types/office';
import { cellKey, COL_LETTERS, formatCellValue, WorkbookEvaluator } from './formulaEngine';
import { hexToRgb01, resolvePaperDimensions } from '../data/officeStandards';

export async function importWorkbookFile(file: File): Promise<{ workbook: WorkbookPayload; warnings: string[] }> {
  const warnings: string[] = [];
  const name = file.name.toLowerCase();
  const data = await file.arrayBuffer();
  if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) return (await import('./xlsxStyled')).importXlsx(data);
  const wb = XLSX.read(data, { type: 'array', cellFormula: true });

  if (!wb.SheetNames.length) {
    throw new Error('No worksheets found in the uploaded file.');
  }

  if (wb.SheetNames.length > 12 || wb.SheetNames.some((n) => { const r = XLSX.utils.decode_range(wb.Sheets[n]['!ref'] || 'A1'); return r.e.r >= 2000 || r.e.c >= 60; }))
    throw new Error('This file is too large to edit here. Download it and use a desktop program.');

  const sheets: SheetData[] = wb.SheetNames.map((sheetName, idx) => {
    const ws = wb.Sheets[sheetName];
    const cells: Record<string, string> = {};
    const range = XLSX.utils.decode_range(ws['!ref'] || 'A1:A1');
    const maxR = range.e.r;
    const maxC = range.e.c;

    for (let r = 0; r <= maxR; r++) {
      for (let c = 0; c <= maxC; c++) {
        const ref = cellKey(c, r);
        const cell = ws[ref];
        if (!cell) continue;
        if (cell.f) {
          cells[ref] = `=${cell.f}`;
        } else if (cell.v !== undefined && cell.v !== null) {
          cells[ref] = String(cell.v);
        }
      }
    }

    return {
      id: `sheet-${idx + 1}-${Date.now().toString(36)}`,
      name: sheetName,
      cells,
      styles: {},
      colWidths: {},
      freezeRow: 1,
      freezeCol: 0,
      comments: {},
      conditionalRules: [],
      validations: [],
      charts: [],
    };
  });

  if (name.endsWith('.csv') || name.endsWith('.tsv')) {
    warnings.push('CSV/TSV imports do not preserve formulas, styles, charts, or multiple worksheets.');
  } else {
    warnings.push('Visual formatting, embedded charts, and pivot caches from external XLSX/ODS files may require review after import.');
  }

  return {
    workbook: {
      sheets,
      activeSheetId: sheets[0].id,
      namedRanges: {},
    },
    warnings,
  };
}

export function exportWorkbookFile(
  workbook: WorkbookPayload,
  title: string,
  format: 'xlsx' | 'ods' | 'csv' | 'tsv',
): { blob: Blob; filename: string; warnings: string[] } {
  const warnings: string[] = [];
  const wb = XLSX.utils.book_new();
  const evaluator = new WorkbookEvaluator(workbook);

  workbook.sheets.forEach((sheet) => {
    const ws: XLSX.WorkSheet = {};
    let maxR = 0;
    let maxC = 0;

    Object.entries(sheet.cells).forEach(([ref, raw]) => {
      const m = /^([A-Z]+)(\d+)$/.exec(ref.toUpperCase());
      if (!m) return;
      let c = 0;
      for (let i = 0; i < m[1].length; i++) c = c * 26 + (m[1].charCodeAt(i) - 64);
      c -= 1;
      const r = parseInt(m[2], 10) - 1;
      if (r > maxR) maxR = r;
      if (c > maxC) maxC = c;

      if (raw.startsWith('=')) {
        const val = evaluator.evaluateCell(sheet, ref);
        ws[ref] =
          format === 'xlsx' || format === 'ods'
            ? { t: typeof val === 'number' ? 'n' : 's', v: val ?? '', f: raw.slice(1) }
            : { t: typeof val === 'number' ? 'n' : 's', v: val ?? '' };
      } else {
        const num = Number(raw);
        ws[ref] = raw !== '' && Number.isFinite(num) ? { t: 'n', v: num } : { t: 's', v: raw };
      }
    });

    ws['!ref'] = `A1:${COL_LETTERS(maxC)}${maxR + 1}`;
    ws['!cols'] = Array.from({ length: maxC + 1 }, (_, i) => ({
      wpx: sheet.colWidths[i] || 130,
    }));
    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31));
  });

  if (format === 'csv' || format === 'tsv') {
    if (workbook.sheets.length > 1) warnings.push('CSV/TSV exports only the active worksheet.');
    warnings.push('Formulas are exported as calculated values in CSV/TSV.');
    const active = workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0];
    const ws = wb.Sheets[active.name.slice(0, 31)];
    const txt = XLSX.utils.sheet_to_csv(ws, { FS: format === 'tsv' ? '\t' : ',' });
    const mime = format === 'tsv' ? 'text/tab-separated-values' : 'text/csv';
    return { blob: new Blob([txt], { type: mime }), filename: `${title}.${format}`, warnings };
  }

  const out = XLSX.write(wb, { bookType: format, type: 'array' });
  const mime =
    format === 'ods'
      ? 'application/vnd.oasis.opendocument.spreadsheet'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  return { blob: new Blob([out], { type: mime }), filename: `${title}.${format}`, warnings };
}

export async function exportWorkbookToPdfBytes(workbook: WorkbookPayload, title: string): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(title);
  pdfDoc.setCreator('CORTEXA Office · CORTEXA Sheet');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const evaluator = new WorkbookEvaluator(workbook);
  const printSetup = workbook.printSetup || {
    paperSize: 'A4',
    orientation: 'landscape',
    margins: 'normal',
    showGridlines: true,
    fitToWidth: true,
  };
  const dim = resolvePaperDimensions(printSetup.paperSize, printSetup.orientation);

  for (const sheet of workbook.sheets) {
    const page = pdfDoc.addPage([dim.ptW, dim.ptH]);
    const { width, height } = page.getSize();
    const mmToPt = 2.83464567;
    const cm = printSetup.customMarginsMm;
    const marginFallback = printSetup.margins === 'narrow' ? 24 : printSetup.margins === 'wide' ? 54 : 36;
    const marginLeft = cm ? Math.max(12, Math.min(120, cm.left * mmToPt)) : marginFallback;
    const marginRight = cm ? Math.max(12, Math.min(120, cm.right * mmToPt)) : marginFallback;
    const marginTop = cm ? Math.max(12, Math.min(120, cm.top * mmToPt)) : marginFallback;
    const marginBottom = cm ? Math.max(12, Math.min(120, cm.bottom * mmToPt)) : marginFallback;
    const margin = marginLeft;

    page.drawText(`${printSetup.headerText || title}  —  ${sheet.name}`.replace(/[^\x20-\x7E]/g, ' '), {
      x: marginLeft,
      y: height - marginTop,
      size: 13,
      font: fontBold,
      color: rgb(0.09, 0.06, 0.26),
    });

    const cols = printSetup.fitToWidth ? 8 : 6;
    const rows = printSetup.orientation === 'portrait' ? 30 : 20;
    const colW = (width - marginLeft - marginRight) / cols;
    const rowH = 22;
    let y = height - marginTop - 26;

    for (let r = 0; r < rows; r++) {
      let hasData = false;
      for (let c = 0; c < cols; c++) {
        if (sheet.cells[cellKey(c, r)]) {
          hasData = true;
          break;
        }
      }
      if (r > 0 && !hasData) continue;
      if (y < marginBottom + 22) break;

      for (let c = 0; c < cols; c++) {
        const ref = cellKey(c, r);
        const st = sheet.styles[ref];
        const val = evaluator.evaluateCell(sheet, ref);
        const formatted = formatCellValue(val, st).replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
        const x = margin + c * colW;

        if (r === 0 || st?.bgColor) {
          const fill = r === 0 && !st?.bgColor ? [0.09, 0.06, 0.26] : hexToRgb01(st?.bgColor, [1, 1, 1]);
          page.drawRectangle({
            x,
            y: y - rowH + 6,
            width: colW,
            height: rowH,
            color: rgb(fill[0], fill[1], fill[2]),
            borderColor: printSetup.showGridlines ? rgb(0.84, 0.86, 0.9) : undefined,
            borderWidth: printSetup.showGridlines ? 0.5 : 0,
          });
        } else if (printSetup.showGridlines) {
          page.drawRectangle({ x, y: y - rowH + 6, width: colW, height: rowH, borderColor: rgb(0.84, 0.86, 0.9), borderWidth: 0.5 });
        }

        if (formatted) {
          const txtRgb = r === 0 && !st?.textColor ? [0.96, 0.95, 0.91] : hexToRgb01(st?.textColor, [0.14, 0.14, 0.2]);
          page.drawText(formatted.slice(0, 20), {
            x: x + 4,
            y: y - 10,
            size: 8,
            font: r === 0 || st?.bold ? fontBold : fontRegular,
            color: rgb(txtRgb[0], txtRgb[1], txtRgb[2]),
          });
        }
      }
      y -= rowH;
    }

    if (printSetup.footerText) {
      page.drawText(printSetup.footerText.replace(/[^\x20-\x7E]/g, ' ').slice(0, 96), {
        x: margin,
        y: 18,
        size: 7.5,
        font: fontRegular,
        color: rgb(0.45, 0.48, 0.55),
      });
    }
  }

  return pdfDoc.save();
}

/** The one way out for every screen: .xlsx keeps its formatting and .ods formulas are written as LibreOffice reads them. */
export async function exportSheetFile(workbook: WorkbookPayload, title: string, format: 'xlsx' | 'ods' | 'csv' | 'tsv') {
  if (format === 'xlsx') return { blob: await (await import('./xlsxStyled')).exportXlsx(workbook), filename: `${title}.xlsx`, warnings: [] as string[] };
  const res = exportWorkbookFile(workbook, title, format);
  if (format !== 'ods') return res;
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(await res.blob.arrayBuffer());
  const xml = await zip.file('content.xml')!.async('string');
  zip.file('content.xml', xml.replace(/table:formula="([^"]*)"/g, (_, f: string) => `table:formula="${fixOdsFormula(f)}"`));
  return { ...res, blob: await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.oasis.opendocument.spreadsheet' }) };
}

/** TRUE and FALSE are functions in OpenDocument, and another sheet is written [$Name.A1]. Text in quotes is left alone. */
export const fixOdsFormula = (formula: string) => formula.split('&quot;').map((part, i) => (i % 2 ? part : part
  .replace(/\b(TRUE|FALSE)\b(?!\()/g, '$1()')
  .replace(/(&apos;[^\]]+?&apos;|[A-Za-z_][\w]*)!\[\.(\$?[A-Z]+\$?\d+)(?::\.(\$?[A-Z]+\$?\d+))?\]/g, (_, sheet: string, a: string, b?: string) => `[$${sheet}.${a}${b ? `:.${b}` : ''}]`))).join('&quot;');
