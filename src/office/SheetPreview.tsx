/* A workbook's values as they stand, for reading only. */
import { useMemo, useRef, useState } from 'react';
import { cellKey, COL_LETTERS, formatCellValue, parseCellRef, WorkbookEvaluator } from './lib/formulaEngine';
import type { WorkbookPayload } from './types/office';
import { usePinchZoom } from './usePinchZoom';

const MAX_ROWS = 500, MAX_COLS = 52;

export default function SheetPreview({ body }: { body: string }) {
  const book = useMemo<WorkbookPayload>(() => JSON.parse(body), [body]);
  const [tab, setTab] = useState(0);
  const sheet = book.sheets[tab] ?? book.sheets[0];
  const values = useMemo(() => new WorkbookEvaluator(book), [book]);
  const used = Object.keys(sheet.cells).filter((k) => sheet.cells[k] !== '').map(parseCellRef).filter((c) => !!c);
  const lastRow = used.reduce((m, c) => Math.max(m, c!.row), 0), lastCol = used.reduce((m, c) => Math.max(m, c!.col), 0);
  const rows = Math.min(MAX_ROWS, lastRow + 1), cols = Math.min(MAX_COLS, lastCol + 1);
  const table = useRef<HTMLTableElement>(null), zoom = useRef(1);
  const pinch = usePinchZoom({ value: () => zoom.current, preview: (z) => { if (table.current) table.current.style.zoom = String(z); }, commit: (z) => { zoom.current = z; }, content: () => table.current, min: 0.4 });
  return (
    <div className="flex h-full flex-col bg-white text-slate-900">
      <div ref={pinch} tabIndex={0} aria-label={`Sheet ${sheet.name}`} data-testid="preview-sheet" className="min-h-0 flex-1 overflow-auto">
        <table ref={table} className="w-max border-collapse text-[12px]">
          <thead><tr><th className="sticky top-0 w-10 border border-slate-200 bg-slate-100" />{Array.from({ length: cols }, (_, c) => <th key={c} className="sticky top-0 min-w-20 border border-slate-200 bg-slate-100 px-2 font-normal text-slate-500">{COL_LETTERS(c)}</th>)}</tr></thead>
          <tbody>{Array.from({ length: rows }, (_, r) => (
            <tr key={r}><th className="border border-slate-200 bg-slate-100 px-2 font-normal text-slate-500">{r + 1}</th>
              {Array.from({ length: cols }, (_, c) => {
                const key = cellKey(c, r), style = sheet.styles?.[key], v = values.evaluateCell(sheet, key);
                return <td key={c} className="border border-slate-200 px-2 py-0.5 whitespace-pre" style={{ fontWeight: style?.bold ? 700 : undefined, fontStyle: style?.italic ? 'italic' : undefined, textAlign: style?.align ?? (typeof v === 'number' ? 'right' : 'left'), background: style?.bgColor, color: style?.textColor }}>{formatCellValue(v, style)}</td>;
              })}
            </tr>
          ))}</tbody>
        </table>
        {(lastRow >= MAX_ROWS || lastCol >= MAX_COLS) && <p className="p-2 text-[12px] text-slate-600">The preview stops at {MAX_ROWS} rows and {MAX_COLS} columns. Open the workbook to see the rest.</p>}
      </div>
      {book.sheets.length > 1 && <div role="tablist" aria-label="Sheets" className="flex gap-1 overflow-x-auto border-t border-slate-200 p-1">{book.sheets.map((s, i) => <button key={s.id} role="tab" aria-selected={i === tab} onClick={() => setTab(i)} className={`rounded px-2 py-1 text-[12px] whitespace-nowrap ${i === tab ? 'bg-slate-900 text-white' : 'text-slate-700'}`}>{s.name}</button>)}</div>}
    </div>
  );
}
