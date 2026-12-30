import { usePinchZoom } from '../../usePinchZoom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { contextMenu, openMenu, type MenuEntry } from '../../../components/ContextMenu';
import { clearContents, clearFormats, clipOf, inRange, paste as pasteInto, rangeName, rangeOf, shiftSheet, toText, type Axis, type Cell as CellAt, type Clip, type Range } from '../../lib/sheetOps';
import { OcrCaptureModal } from '../shared/OcrCaptureModal';
import { printPdfBytes } from '../../print';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  ArrowDownAZ,
  ArrowUpZA,
  BarChart3,
  Bold,
  Calculator,
  Copy,
  Download,
  FileOutput,
  FileUp,
  Filter,
  Grid,
  Italic,
  Lock,
  MessageSquarePlus,
  PaintBucket,
  Paintbrush,
  PanelRightOpen,
  Plus,
  Printer,
  Redo2,
  RectangleHorizontal,
  RectangleVertical,
  Save,
  ScanText,
  ShieldCheck,
  Snowflake,
  Strikethrough,
  TableProperties,
  Trash2,
  Type,
  Underline,
  Undo2,
  Volume2,
  VolumeX,
  WrapText,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CellFormatType,
  CellStyle,
  OfficeDocument,
  Organisation,
  SessionActor,
  SheetChartConfig,
  SheetData,
  SheetPrintSetup,
  WorkbookPayload,
} from '../../types/office';
import {
  CURRENCY_OPTIONS,
  HIGHLIGHT_QUICK_SWATCHES,
  MARGIN_PRESETS_MM,
  MarginPresetId,
  OFFICIAL_FONT_FAMILIES,
  PAPER_SIZE_LIST,
  PaperSizeId,
  resolveFontOption,
  resolvePaperDimensions,
} from '../../data/officeStandards';
import {
  cellKey,
  COL_LETTERS,
  formatCellValue,
  FORMULA_COMPATIBILITY_MATRIX,
  isCellInRange,
  WorkbookEvaluator,
} from '../../lib/formulaEngine';
import { exportSheetFile, exportWorkbookToPdfBytes, importWorkbookFile } from '../../lib/sheetInterop';
import { triggerDownload } from '../../lib/wordInterop';
import { logAuditEvent, saveDocumentContent } from '../../services/documentService';
import { DocumentEngine } from '../../services/documentEngine';
import { ColorPalettePopover } from '../shared/ColorPalettePopover';
import { SaveAsModal } from '../shared/SaveAsModal';
import { speakText, stopSpeaking } from '../../data/wpsExtras';

interface Props {
  actor: SessionActor;
  org: Organisation;
  doc: OfficeDocument;
  onDocUpdated: (next: OfficeDocument) => void;
  onDocCreated: (next: OfficeDocument, openInPdf?: boolean) => void;
  onToast: (msg: string) => void;
}

const MIN_ROWS = 32;
const MIN_COLS = 12;

/** The grid is as large as the data, never smaller, so nothing imported is hidden. */
function gridSize(sheet: { cells: Record<string, string>; styles: Record<string, unknown> }) {
  let rows = MIN_ROWS, cols = MIN_COLS;
  for (const ref of [...Object.keys(sheet.cells), ...Object.keys(sheet.styles)]) {
    const m = /^([A-Z]+)(\d+)$/.exec(ref);
    if (!m) continue;
    rows = Math.max(rows, Number(m[2]) + 5);
    cols = Math.max(cols, [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) + 2);
  }
  return { rows, cols };
}

/** Which cell spans what, and which cells are hidden underneath. */
function mergeMap(merges: string[] = []) {
  const span = new Map<string, { colSpan: number; rowSpan: number }>(), hidden = new Set<string>();
  const at = (ref: string) => { const m = /^([A-Z]+)(\d+)$/.exec(ref)!; return [[...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1, Number(m[2]) - 1]; };
  const name = (c: number): string => (c >= 26 ? name(Math.floor(c / 26) - 1) : '') + String.fromCharCode(65 + (c % 26));
  for (const range of merges) {
    const [a, b] = range.split(':'); if (!b) continue;
    const [c1, r1] = at(a), [c2, r2] = at(b);
    span.set(a, { colSpan: c2 - c1 + 1, rowSpan: r2 - r1 + 1 });
    for (let c = c1; c <= c2; c++) for (let r = r1; r <= r2; r++) if (c !== c1 || r !== r1) hidden.add(`${name(c)}${r + 1}`);
  }
  return { span, hidden };
}
const CHART_COLORS = ['#0B8CD0', '#170F42', '#05E1F7', '#0F766E', '#D97706', '#6366F1'];

function makeEmptySheet(id: string, name: string): SheetData {
  return {
    id,
    name,
    cells: {},
    styles: {},
    colWidths: { 0: 120, 1: 180, 2: 130, 3: 130, 4: 130, 5: 130 },
    freezeRow: 1,
    freezeCol: 0,
    comments: {},
    conditionalRules: [],
    validations: [],
    charts: [],
  };
}

function parseWorkbook(raw: string): WorkbookPayload {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.sheets) && parsed.sheets.length > 0) {
      return parsed as WorkbookPayload;
    }
  } catch {
    // fallback
  }
  const sheet = makeEmptySheet('sheet-1', 'Sheet1');
  return { sheets: [sheet], activeSheetId: sheet.id, namedRanges: {} };
}

export function CortexaSheet({ actor, org, doc, onDocUpdated, onDocCreated, onToast }: Props) {
  const [workbook, setWorkbook] = useState<WorkbookPayload>(() => parseWorkbook(doc.bodyContent));
  const [history, setHistory] = useState<WorkbookPayload[]>([]);
  const [future, setFuture] = useState<WorkbookPayload[]>([]);
  const [title, setTitle] = useState(doc.title);
  const [selected, setActive] = useState<CellAt>({ col: 0, row: 0 });
  /* the far corner of a selection of several cells; any plain move drops it */
  const [extent, setExtent] = useState<CellAt | null>(null);
  const setSelected: typeof setActive = (v) => { setExtent(null); setActive(v); };
  const sel = rangeOf(selected, extent ?? selected);
  const drag = useRef<{ from: CellAt | null; moved: boolean }>({ from: null, moved: false });
  const clip = useRef<Clip | null>(null);
  const [editing, setEditing] = useState(false);
  const [formulaInput, setFormulaInput] = useState('');
  const [dirty, setDirty] = useState(false);
  const [showOcrModal, setShowOcrModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [showFilter, setShowFilter] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showSaveAs, setShowSaveAs] = useState(false);
  const [showCharts, setShowCharts] = useState(() => window.innerWidth >= 768);
  const [showPivot, setShowPivot] = useState(false);
  const [showFunctions, setShowFunctions] = useState(false);
  const [showNamedRanges, setShowNamedRanges] = useState(false);
  const [showConditional, setShowConditional] = useState(false);
  const [showPrintSetup, setShowPrintSetup] = useState(false);
  const [showBorderMenu, setShowBorderMenu] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [funcSearch, setFuncSearch] = useState('');
  const [newRangeName, setNewRangeName] = useState('');
  const [newRangeRef, setNewRangeRef] = useState('A1:C5');
  const [condRange, setCondRange] = useState('C2:C10');
  const [condOp, setCondOp] = useState<'gt' | 'lt' | 'eq' | 'contains'>('lt');
  const [condVal, setCondVal] = useState('0');
  const [pivotGroupCol, setPivotGroupCol] = useState(1);
  const [pivotValCol, setPivotValCol] = useState(2);
  const [pivotAgg, setPivotAgg] = useState<'SUM' | 'AVERAGE' | 'COUNT' | 'MIN' | 'MAX'>('SUM');
  const [ribbonTab, setRibbonTab] = useState<'home' | 'insert' | 'layout' | 'formulas' | 'data' | 'review' | 'view'>('home');
  const [copiedStyle, setCopiedStyle] = useState<CellStyle | null>(null);
  const [gridZoom, setGridZoom] = useState<number>(100);
  const gridZoomNow = useRef(gridZoom); gridZoomNow.current = gridZoom;
  const gridPinch = usePinchZoom({
    value: () => gridZoomNow.current / 100,
    preview: (z) => { const t = gridRef.current?.querySelector('table'); if (t) t.style.zoom = String(z); },
    commit: (z) => setGridZoom(Math.round(z * 100)),
    content: (surface) => surface.querySelector('table'),
    min: 0.4,
  });
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [quickCurrencyIdx, setQuickCurrencyIdx] = useState(0);
  const [showValidationModal, setShowValidationModal] = useState(false);
  const [valRange, setValRange] = useState('A2:A10');
  const [valType, setValType] = useState<'dropdown' | 'number_range'>('dropdown');
  const [valOptions, setValOptions] = useState('Approved, Pending, Returned');
  const [valMin, setValMin] = useState('0');
  const [valMax, setValMax] = useState('1000000');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const readOnly = doc.isArchived || doc.isLocked;

  useEffect(() => {
    setWorkbook(parseWorkbook(doc.bodyContent));
    setTitle(doc.title);
    setHistory([]);
    setFuture([]);
    setDirty(false);
    setWarnings([]);
    setSelected({ col: 0, row: 0 });
    setEditing(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);

  const activeSheet = useMemo(
    () => workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0],
    [workbook],
  );

  const selectedRef = cellKey(selected.col, selected.row);
  const selectedRaw = activeSheet.cells[selectedRef] ?? '';
  const selectedStyle = activeSheet.styles[selectedRef] || {};

  useEffect(() => {
    if (!editing) {
      setFormulaInput(selectedRaw);
    }
  }, [selectedRef, selectedRaw, editing]);

  useEffect(() => {
    if (!dirty || readOnly) return;
    const t = setTimeout(() => {
    }, 1200);
    return () => clearTimeout(t);
  }, [dirty, workbook, title, doc.id, doc.versionNumber, readOnly]);

  const evaluator = useMemo(() => new WorkbookEvaluator(workbook), [workbook]);
  const shown = workbook.sheets.find((s) => s.id === workbook.activeSheetId) ?? workbook.sheets[0];
  const { rows: DEFAULT_ROWS, cols: DEFAULT_COLS } = useMemo(() => gridSize(shown), [shown]);
  const merged = useMemo(() => mergeMap(shown.merges), [shown.merges]);

  const mutateWorkbook = (updater: (wb: WorkbookPayload) => WorkbookPayload) => {
    if (readOnly) return;
    setHistory((h) => [...h.slice(-24), workbook]);
    setFuture([]);
    setWorkbook((prev) => updater(prev));
    setDirty(true);
  };

  const commitCell = (ref: string, rawValue: string) => {
    if (readOnly) return;
    if (activeSheet.styles[ref]?.locked) {
      onToast(`Cell ${ref} is protected.`);
      return;
    }
    // Check numeric range validation
    for (const v of activeSheet.validations) {
      if (v.type === 'number_range') {
        const [a, b] = v.cellRef.split(':');
        const range = b ? `${a}:${b}` : a;
        const m = /^([A-Z]+)(\d+)$/.exec(ref);
        if (m) {
          const col = m[1].charCodeAt(0) - 65;
          const row = parseInt(m[2], 10) - 1;
          if (isCellInRange(col, row, range) && rawValue !== '' && !rawValue.startsWith('=')) {
            const num = Number(rawValue);
            if (!Number.isFinite(num) || (v.min !== undefined && num < v.min) || (v.max !== undefined && num > v.max)) {
              onToast(`Validation rule on ${range}: enter a number between ${v.min ?? '-∞'} and ${v.max ?? '∞'}.`);
              return;
            }
          }
        }
      }
    }

    mutateWorkbook((prev) => ({
      ...prev,
      sheets: prev.sheets.map((s) =>
        s.id === activeSheet.id
          ? {
              ...s,
              cells: rawValue === '' ? Object.fromEntries(Object.entries(s.cells).filter(([k]) => k !== ref)) : { ...s.cells, [ref]: rawValue },
            }
          : s,
      ),
    }));
    setEditing(false);
  };

  const updateStyle = (patch: Partial<CellStyle>, on: Range = sel) => {
    mutateWorkbook((prev) => ({
      ...prev,
      sheets: prev.sheets.map((s) => {
        if (s.id !== activeSheet.id) return s;
        const styles = { ...s.styles };
        for (let r = on.r1; r <= on.r2; r++) for (let c = on.c1; c <= on.c2; c++) styles[cellKey(c, r)] = { ...(styles[cellKey(c, r)] || {}), ...patch };
        return { ...s, styles };
      }),
    }));
  };

  const printSetup: SheetPrintSetup = workbook.printSetup || {
    paperSize: 'A4',
    orientation: 'landscape',
    margins: 'normal',
    showGridlines: true,
    fitToWidth: true,
    headerText: title,
    footerText: 'CORTEXA Office · Official Workbook',
  };

  const updatePrintSetup = (patch: Partial<SheetPrintSetup>) => {
    mutateWorkbook((prev) => ({
      ...prev,
      printSetup: { ...printSetup, ...patch },
    }));
  };

  const applyBorderPreset = (preset: 'all' | 'outer' | 'top' | 'bottom' | 'left' | 'right' | 'double_bottom' | 'none') => {
    setShowBorderMenu(false);
    if (preset === 'none') {
      updateStyle({
        border: false,
        borderTop: false,
        borderBottom: false,
        borderLeft: false,
        borderRight: false,
        borderDoubleBottom: false,
      });
    } else if (preset === 'all' || preset === 'outer') {
      updateStyle({
        border: true,
        borderTop: true,
        borderBottom: true,
        borderLeft: true,
        borderRight: true,
        borderDoubleBottom: false,
      });
    } else if (preset === 'top') {
      updateStyle({ borderTop: !selectedStyle.borderTop });
    } else if (preset === 'bottom') {
      updateStyle({ borderBottom: !selectedStyle.borderBottom, borderDoubleBottom: false });
    } else if (preset === 'left') {
      updateStyle({ borderLeft: !selectedStyle.borderLeft });
    } else if (preset === 'right') {
      updateStyle({ borderRight: !selectedStyle.borderRight });
    } else if (preset === 'double_bottom') {
      updateStyle({ borderTop: true, borderDoubleBottom: true, borderBottom: false });
    }
  };

  const adjustDecimals = (delta: number) => {
    const current = selectedStyle.decimals ?? 2;
    const next = Math.max(0, Math.min(6, current + delta));
    updateStyle({
      decimals: next,
      format: selectedStyle.format && selectedStyle.format !== 'general' ? selectedStyle.format : 'number',
    });
  };

  const applyMarginPreset = (preset: MarginPresetId) => {
    const m = preset === 'custom' ? null : MARGIN_PRESETS_MM[preset];
    updatePrintSetup({
      margins: preset,
      customMarginsMm: m ? { top: m.top, bottom: m.bottom, left: m.left, right: m.right } : printSetup.customMarginsMm,
    });
  };

  const updateCustomMarginMm = (side: 'top' | 'bottom' | 'left' | 'right', valueMm: number) => {
    const clamped = Math.max(5, Math.min(50, Number.isFinite(valueMm) ? valueMm : 19));
    const basePreset = printSetup.margins === 'custom' ? MARGIN_PRESETS_MM.normal : MARGIN_PRESETS_MM[printSetup.margins];
    const current = printSetup.customMarginsMm || {
      top: basePreset.top,
      bottom: basePreset.bottom,
      left: basePreset.left,
      right: basePreset.right,
    };
    updatePrintSetup({
      margins: 'custom',
      customMarginsMm: { ...current, [side]: clamped },
    });
  };

  const handleFormatPainterToggle = () => {
    if (readOnly) return;
    if (copiedStyle) {
      setCopiedStyle(null);
      onToast('Format Painter cancelled.');
      return;
    }
    setCopiedStyle({ ...selectedStyle });
    onToast(`Copied style from ${selectedRef}. Click any target cell to apply.`);
  };

  const handleQuickAggregate = (fnName: 'SUM' | 'AVERAGE' | 'COUNT' | 'MIN' | 'MAX') => {
    if (readOnly) return;
    // Detect contiguous values above the selected cell; fallback to A2:A10
    const colLetter = COL_LETTERS(selected.col);
    let endRow = selected.row - 1;
    let startRow = endRow;
    if (endRow >= 0 && activeSheet.cells[cellKey(selected.col, endRow)] !== undefined) {
      while (startRow > 0 && activeSheet.cells[cellKey(selected.col, startRow - 1)] !== undefined) {
        const val = activeSheet.cells[cellKey(selected.col, startRow - 1)];
        const isNum = val !== '' && Number.isFinite(Number(val));
        if (!isNum && startRow - 1 === 0) break;
        startRow -= 1;
      }
      if (startRow === 0 && !Number.isFinite(Number(activeSheet.cells[cellKey(selected.col, 0)]))) {
        startRow = 1;
      }
    }
    const range =
      endRow >= startRow && startRow >= 0 && activeSheet.cells[cellKey(selected.col, endRow)] !== undefined
        ? `${colLetter}${startRow + 1}:${colLetter}${endRow + 1}`
        : `${colLetter}2:${colLetter}${Math.max(2, selected.row || 10)}`;
    const formula = `=${fnName}(${range})`;
    setFormulaInput(formula);
    setEditing(true);
    onToast(`Ready to insert ${formula} — press Enter to commit.`);
  };

  const handleToggleReadAloud = () => {
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }
    const rowValues: string[] = [];
    for (let c = 0; c < DEFAULT_COLS; c++) {
      const header = activeSheet.cells[cellKey(c, 0)] || COL_LETTERS(c);
      const val = evaluator.evaluateCell(activeSheet, cellKey(c, selected.row));
      if (val !== '' && val !== null && val !== undefined) {
        rowValues.push(`${header}: ${val}`);
      }
    }
    const summary = rowValues.length
      ? `Row ${selected.row + 1}. ${rowValues.join(', ')}`
      : `Cell ${selectedRef} is empty.`;
    const ok = speakText(summary, () => setIsSpeaking(false));
    if (!ok) {
      onToast('Read Aloud requires a browser supporting Speech Synthesis.');
      return;
    }
    setIsSpeaking(true);
  };

  const handleInsertCurrencySymbol = (sym: string) => {
    if (readOnly) return;
    setFormulaInput((prev) => `${prev}${sym}`);
    setEditing(true);
  };

  const handleAddValidationRule = () => {
    const cleanRange = valRange.trim().toUpperCase();
    if (!cleanRange) {
      onToast('Enter a valid cell range (e.g. A2:A10).');
      return;
    }
    if (valType === 'dropdown') {
      const options = valOptions
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (!options.length) {
        onToast('Enter at least one dropdown option separated by commas.');
        return;
      }
      mutateWorkbook((prev) => ({
        ...prev,
        sheets: prev.sheets.map((s) =>
          s.id === activeSheet.id
            ? {
                ...s,
                validations: [
                  ...s.validations,
                  { id: `val-${Date.now().toString(36)}`, cellRef: cleanRange, type: 'dropdown', options },
                ],
              }
            : s,
        ),
      }));
      onToast(`Added dropdown validation on ${cleanRange}.`);
    } else {
      const min = valMin.trim() === '' ? undefined : Number(valMin);
      const max = valMax.trim() === '' ? undefined : Number(valMax);
      mutateWorkbook((prev) => ({
        ...prev,
        sheets: prev.sheets.map((s) =>
          s.id === activeSheet.id
            ? {
                ...s,
                validations: [
                  ...s.validations,
                  { id: `val-${Date.now().toString(36)}`, cellRef: cleanRange, type: 'number_range', min, max },
                ],
              }
            : s,
        ),
      }));
      onToast(`Added numeric range validation on ${cleanRange}.`);
    }
  };

  const handlePromptCellComment = (at?: string) => {
    const ref = typeof at === 'string' ? at : selectedRef;
    const note = window.prompt(`Cell note for ${ref}:`, activeSheet.comments[ref] || '');
    if (note === null) return;
    mutateWorkbook((prev) => ({
      ...prev,
      sheets: prev.sheets.map((s) =>
        s.id === activeSheet.id ? { ...s, comments: { ...s.comments, [ref]: note } } : s,
      ),
    }));
  };

  const handleUndo = () => {
    if (!history.length) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setFuture((f) => [workbook, ...f]);
    setWorkbook(prev);
  };

  const handleRedo = () => {
    if (!future.length) return;
    const next = future[0];
    setFuture((f) => f.slice(1));
    setHistory((h) => [...h, workbook]);
    setWorkbook(next);
  };

  const handleSave = async (createVersionLabel?: string) => {
    if (readOnly) return;
    setSaving(true);
    try {
      const updated = await saveDocumentContent(actor, doc, {
        title,
        bodyContent: JSON.stringify(workbook),
        createVersionLabel,
      });
      onDocUpdated(updated);
      setDirty(false);
      onToast(createVersionLabel ? `Saved v${updated.versionNumber}: ${createVersionLabel}` : 'Workbook saved.');
    } catch (e) {
      onToast(`Not saved: ${e instanceof Error ? e.message : 'Error'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await importWorkbookFile(file);
      mutateWorkbook(() => res.workbook);
      setWarnings(res.warnings);
      await logAuditEvent(actor, doc.id, doc.orgId, 'sheet.imported', `Imported ${file.name}.`);
      onToast(`Imported ${file.name} (${res.workbook.sheets.length} sheet(s)).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Import failed.');
    }
  };

  const handleExport = async (format: 'xlsx' | 'ods' | 'csv' | 'tsv') => {
    setShowExportMenu(false);
    const safeTitle = title.replace(/[^a-zA-Z0-9_\- ]/g, '').trim() || 'workbook';
    try {
      const res = await exportSheetFile(workbook, safeTitle, format);
      triggerDownload(res.blob, res.filename);
      setWarnings(res.warnings);
      onToast(`Exported ${res.filename}.`);
    } catch (e) {
      onToast(`Export failed: ${(e as Error).message ?? e}`);
    }
  };

  const handleExportPdf = async (saveLinked: boolean) => {
    setShowExportMenu(false);
    if (!saveLinked) {
      const bytes = await exportWorkbookToPdfBytes(workbook, title);
      const safeTitle = title.replace(/[^a-zA-Z0-9_\- ]/g, '').trim() || 'workbook';
      triggerDownload(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), `${safeTitle}.pdf`);
      onToast(`Exported ${safeTitle}.pdf.`);
      return;
    }
    const pdfDoc = await DocumentEngine.createPdfSnapshot(actor, org, { ...doc, title }, JSON.stringify(workbook));
    onToast(`Created linked PDF record ${pdfDoc.referenceNumber}.`);
    onDocCreated(pdfDoc, true);
  };

  // Type, arrow, Tab, Enter and Delete work on the selected cell, as in any spreadsheet.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (!editing) void handleSave(); return; }
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (mod && k === 'p') { e.preventDefault(); void handlePrint(); return; }
      if ((e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) && !editing && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) {
        const cell = gridRef.current?.querySelector<HTMLElement>(`[data-cell="${selected.col},${selected.row}"]`);
        if (cell) { e.preventDefault(); const b = cell.getBoundingClientRect(); openMenu(b.left + 8, b.bottom - 4, cellMenu(sel, selected, null), `Cells ${rangeName(sel)}`); }
        return;
      }
      if (!editing && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) {
        const sheet = workbook.sheets.find((x) => x.id === workbook.activeSheetId)!;
        if (mod && !readOnly && (k === 'z' || k === 'y')) { e.preventDefault(); if (k === 'y' || e.shiftKey) handleRedo(); else handleUndo(); return; }
        if (mod && !readOnly && (k === 'b' || k === 'i' || k === 'u')) { e.preventDefault(); const p = k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline'; updateStyle({ [p]: !sheet.styles[selectedRef]?.[p] }); return; }
        if (e.key === 'F2' && !readOnly) { e.preventDefault(); setFormulaInput(sheet.cells[selectedRef] ?? ''); setEditing(true); return; }
        if (e.key === 'Home') { e.preventDefault(); setSelected((c) => ({ col: 0, row: mod ? 0 : c.row })); return; }
        if (mod && e.key.startsWith('Arrow')) {
          e.preventDefault();
          const [dc, dr] = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, number[]>)[e.key];
          setSelected((c) => {
            let { col, row } = c;
            const filled = (x: number, y: number) => !!sheet.cells[cellKey(x, y)];
            const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < DEFAULT_COLS && y < DEFAULT_ROWS;
            const run = filled(col, row) && inside(col + dc, row + dr) && filled(col + dc, row + dr);
            while (inside(col + dc, row + dr)) { if (run && !filled(col + dc, row + dr)) break; col += dc; row += dr; if (!run && filled(col, row)) break; }
            return { col, row };
          });
          return;
        }
      }
      if (e.ctrlKey || e.metaKey || e.altKey || editing || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName) || t.isContentEditable) return;
      const move = (dc: number, dr: number) => setSelected((c) => ({ col: Math.max(0, Math.min(DEFAULT_COLS - 1, c.col + dc)), row: Math.max(0, Math.min(DEFAULT_ROWS - 1, c.row + dr)) }));
      if (e.shiftKey && e.key.startsWith('Arrow')) {
        e.preventDefault();
        const [dc, dr] = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, number[]>)[e.key];
        setExtent((x) => { const f = x ?? selected; return { col: Math.max(0, Math.min(DEFAULT_COLS - 1, f.col + dc)), row: Math.max(0, Math.min(DEFAULT_ROWS - 1, f.row + dr)) }; });
        return;
      }
      const moves: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], Enter: [0, 1], Tab: [e.shiftKey ? -1 : 1, 0] };
      if (moves[e.key]) { e.preventDefault(); move(...moves[e.key]); }
      else if (readOnly) return;
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); clearSelection(); }
      else if (e.key.length === 1) { e.preventDefault(); setFormulaInput(e.key); setEditing(true); }
    };
    // Clipboard in the tab-separated form Excel, Google Sheets and WPS all use.
    const onClip = (e: ClipboardEvent) => {
      if (editing || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || !e.clipboardData) return;
      const sheet = workbook.sheets.find((x) => x.id === workbook.activeSheetId)!;
      if (e.type !== 'paste') {
        e.preventDefault(); e.clipboardData.setData('text/plain', toText(sheet, sel));
        /* what was cut keeps its references; only a copy moves them */
        clip.current = e.type === 'copy' ? clipOf(sheet, sel) : null;
        if (e.type === 'cut' && !readOnly) clearSelection();
        return;
      }
      const text = e.clipboardData.getData('text/plain');
      if (!text || readOnly) return;
      e.preventDefault();
      pasteText(text);
    };
    window.addEventListener('keydown', onKey);
    (['copy', 'cut', 'paste'] as const).forEach((n) => window.addEventListener(n, onClip));
    return () => { window.removeEventListener('keydown', onKey); (['copy', 'cut', 'paste'] as const).forEach((n) => window.removeEventListener(n, onClip)); };
  });

  const gridRef = useRef<HTMLDivElement | null>(null);
  const gridAttach = useCallback((el: HTMLDivElement | null) => { gridRef.current = el; gridPinch(el); }, [gridPinch]);
  const onSheet = (change: (x: SheetData) => SheetData) =>
    mutateWorkbook((prev) => ({ ...prev, sheets: prev.sheets.map((x) => (x.id === activeSheet.id ? change(x) : x)) }));
  const clearSelection = (on: Range = sel) => { if (readOnly) return; onSheet((x) => clearContents(x, on)); setFormulaInput(''); setEditing(false); };
  const pasteText = (text: string, on: Range = sel) => {
    if (readOnly) return;
    const own = clip.current;
    const { range } = pasteInto(activeSheet, on, text, own);
    onSheet((x) => pasteInto(x, on, text, own).sheet);
    setActive({ col: range.c1, row: range.r1 });
    setExtent(range.c1 === range.c2 && range.r1 === range.r2 ? null : { col: range.c2, row: range.r2 });
  };
  const copyRange = async (on: Range, cut: boolean) => {
    const text = toText(activeSheet, on);
    clip.current = cut ? null : clipOf(activeSheet, on);
    try { await navigator.clipboard.writeText(text); } catch { onToast(`Your browser did not allow copying from the menu. Press Ctrl+${cut ? 'X' : 'C'} instead.`); return; }
    if (cut) clearSelection(on);
  };
  const pasteFromClipboard = async (on: Range) => {
    let text = '';
    try { text = await navigator.clipboard.readText(); } catch { onToast('Your browser did not allow pasting from the menu. Press Ctrl+V instead.'); return; }
    if (text) live.current!.pasteText(text, on); else onToast('There is nothing to paste.');
  };
  const structure = (axis: Axis, at: number, count: number) => {
    if (count < 0 && Object.entries(activeSheet.styles).some(([ref, st]) => {
      const m = /^([A-Z]+)(\d+)$/.exec(ref); if (!m || !st.locked) return false;
      const n = axis === 'row' ? Number(m[2]) - 1 : [...m[1]].reduce((v, ch) => v * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      return n >= at && n < at - count;
    })) { onToast(`Those ${axis === 'row' ? 'rows' : 'columns'} hold protected cells and cannot be deleted.`); return; }
    mutateWorkbook((prev) => shiftSheet(prev, activeSheet.id, axis, at, count));
    setSelected((c) => (axis === 'row' ? { ...c, row: at } : { ...c, col: at }));
    setEditing(false);
  };
  const some = (n: number, one: string) => (n === 1 ? one : `${n} ${one}s`);
  const selectRange = (r: Range) => { setActive({ col: r.c1, row: r.r1 }); setExtent({ col: r.c2, row: r.r2 }); setEditing(false); };
  const renameSheet = (id: string) => {
    const name = workbook.sheets.find((x) => x.id === id)?.name ?? '';
    const next = window.prompt('Rename worksheet:', name);
    if (next?.trim()) mutateWorkbook((prev) => ({ ...prev, sheets: prev.sheets.map((sh) => (sh.id === id ? { ...sh, name: next.trim().slice(0, 28) } : sh)) }));
  };
  const duplicateSheet = (id: string) => mutateWorkbook((prev) => {
    const i = prev.sheets.findIndex((x) => x.id === id), src = prev.sheets[i];
    const names = new Set(prev.sheets.map((x) => x.name));
    let name = `${src.name} copy`.slice(0, 28), n = 2;
    while (names.has(name)) name = `${src.name.slice(0, 20)} copy ${n++}`;
    const copy = { ...structuredClone(src), id: `sheet-${Date.now().toString(36)}`, name };
    const sheets = [...prev.sheets]; sheets.splice(i + 1, 0, copy);
    return { ...prev, sheets, activeSheetId: copy.id };
  });
  const deleteSheet = (id: string) => mutateWorkbook((prev) => {
    if (prev.sheets.length <= 1) return prev;
    const sheets = prev.sheets.filter((x) => x.id !== id);
    return { ...prev, sheets, activeSheetId: prev.activeSheetId === id ? sheets[0].id : prev.activeSheetId };
  });
  const moveSheet = (id: string, by: number) => mutateWorkbook((prev) => {
    const sheets = [...prev.sheets]; const i = sheets.findIndex((x) => x.id === id);
    const [x] = sheets.splice(i, 1); sheets.splice(i + by, 0, x);
    return { ...prev, sheets };
  });

  /* A menu is chosen after the screen has been drawn again (the cell may just have been selected, or an edit just
     committed), so its items call the newest version of each operation, not the one that existed when it opened. */
  const live = useRef<{ [k: string]: any } | null>(null); // eslint-disable-line @typescript-eslint/no-explicit-any
  live.current = { copyRange, pasteFromClipboard, pasteText, clearSelection, structure, onSheet, updateStyle, handleSort: (dir: "asc" | "desc", by: number) => handleSort(dir, by), handlePromptCellComment, renameSheet, duplicateSheet, deleteSheet, moveSheet };
  const run = (name: string, ...args: unknown[]) => () => void live.current![name](...args);

  const rowItems = (r: Range): MenuEntry[] => {
    if (readOnly) return [];
    const n = r.r2 - r.r1 + 1;
    return [
      { label: `Insert ${some(n, 'row')} above`, onSelect: run('structure', 'row', r.r1, n) },
      { label: `Insert ${some(n, 'row')} below`, onSelect: run('structure', 'row', r.r2 + 1, n) },
      { label: n === 1 ? `Delete row ${r.r1 + 1}` : `Delete rows ${r.r1 + 1} to ${r.r2 + 1}`, danger: true, onSelect: run('structure', 'row', r.r1, -n) },
    ];
  };
  const colItems = (r: Range): MenuEntry[] => {
    if (readOnly) return [];
    const n = r.c2 - r.c1 + 1;
    return [
      { label: `Insert ${some(n, 'column')} left`, onSelect: run('structure', 'col', r.c1, n) },
      { label: `Insert ${some(n, 'column')} right`, onSelect: run('structure', 'col', r.c2 + 1, n) },
      { label: n === 1 ? `Delete column ${COL_LETTERS(r.c1)}` : `Delete columns ${COL_LETTERS(r.c1)} to ${COL_LETTERS(r.c2)}`, danger: true, onSelect: run('structure', 'col', r.c1, -n) },
    ];
  };
  const clipItems = (on: Range): MenuEntry[] => [
    !readOnly && { label: 'Cut', hint: 'Ctrl+X', onSelect: run('copyRange', on, true) },
    { label: 'Copy', hint: 'Ctrl+C', onSelect: run('copyRange', on, false) },
    !readOnly && { label: 'Paste', hint: 'Ctrl+V', onSelect: run('pasteFromClipboard', on) },
  ];
  const clearItems = (on: Range): MenuEntry[] => readOnly ? [] : [
    { label: 'Clear contents', hint: 'Del', onSelect: run('clearSelection', on) },
    { label: 'Clear formatting', onSelect: run('onSheet', (x: SheetData) => clearFormats(x, on)) },
  ];
  const sortItems = (col: number): MenuEntry[] => readOnly ? [] : [
    { label: `Sort rows by column ${COL_LETTERS(col)}, A to Z`, onSelect: run('handleSort', 'asc', col) },
    { label: `Sort rows by column ${COL_LETTERS(col)}, Z to A`, onSelect: run('handleSort', 'desc', col) },
  ];
  /* `from` is the cell that was selected before a press landed somewhere else, so a phone can still make a range */
  const cellMenu = (range: Range, at: CellAt, from: CellAt | null): MenuEntry[] => {
    const ref = cellKey(at.col, at.row), note = activeSheet.comments[ref], style = activeSheet.styles[ref] || {};
    return [
      `# ${rangeName(range)}`,
      from && { label: `Select from ${cellKey(from.col, from.row)} to here`, onSelect: () => selectRange(rangeOf(from, at)) },
      '-',
      ...clipItems(range), '-',
      ...rowItems(range), ...colItems(range), '-',
      ...clearItems(range),
      !readOnly && { label: 'Bold', hint: 'Ctrl+B', checked: !!style.bold, onSelect: run('updateStyle', { bold: !style.bold }, range) },
      !readOnly && { label: 'Italic', hint: 'Ctrl+I', checked: !!style.italic, onSelect: run('updateStyle', { italic: !style.italic }, range) },
      '-',
      !readOnly && { label: note ? 'Edit note' : 'Add note', onSelect: run('handlePromptCellComment', ref) },
      !readOnly && !!note && { label: 'Remove note', danger: true, onSelect: run('onSheet', (x: SheetData) => ({ ...x, comments: Object.fromEntries(Object.entries(x.comments).filter(([k]) => k !== ref)) })) },
      '-',
      ...sortItems(at.col),
    ];
  };
  const gridMenu = contextMenu((target) => {
    const cell = target.closest<HTMLElement>('[data-cell]'), row = target.closest<HTMLElement>('[data-row]'), col = target.closest<HTMLElement>('[data-col]');
    if (cell) {
      const [c, r] = cell.dataset.cell!.split(',').map(Number);
      if (editing) commitCell(selectedRef, formulaInput);
      /* the menu acts on what was clicked: inside the selection it keeps it, outside it moves there first */
      const at = { col: c, row: r };
      if (inRange(sel, c, r)) return cellMenu(sel, at, null);
      setSelected(at);
      return cellMenu(rangeOf(at, at), at, selected);
    }
    if (row) {
      const r = Number(row.dataset.row);
      const whole = sel.c1 === 0 && sel.c2 === DEFAULT_COLS - 1 && r >= sel.r1 && r <= sel.r2;
      const range = whole ? sel : { c1: 0, c2: DEFAULT_COLS - 1, r1: r, r2: r };
      if (!whole) selectRange(range);
      return [`# ${some(range.r2 - range.r1 + 1, 'row')}`, ...clipItems(range), '-', ...rowItems(range), '-', ...clearItems(range)];
    }
    if (col) {
      const c = Number(col.dataset.col);
      const whole = sel.r1 === 0 && sel.r2 === DEFAULT_ROWS - 1 && c >= sel.c1 && c <= sel.c2;
      const range = whole ? sel : { c1: c, c2: c, r1: 0, r2: DEFAULT_ROWS - 1 };
      if (!whole) selectRange(range);
      return [`# ${some(range.c2 - range.c1 + 1, 'column')}`, ...clipItems(range), '-', ...colItems(range), '-', ...clearItems(range), '-', ...sortItems(c)];
    }
    return null;
  }, 'Sheet actions');
  const tabMenu = (id: string) => contextMenu(() => {
    const i = workbook.sheets.findIndex((x) => x.id === id);
    return readOnly ? [] : [
      { label: 'Rename', onSelect: run('renameSheet', id) },
      { label: 'Duplicate', onSelect: run('duplicateSheet', id) },
      { label: 'Move left', disabled: i <= 0, onSelect: run('moveSheet', id, -1) },
      { label: 'Move right', disabled: i >= workbook.sheets.length - 1, onSelect: run('moveSheet', id, 1) },
      '-',
      { label: 'Delete sheet', danger: true, disabled: workbook.sheets.length <= 1, onSelect: run('deleteSheet', id) },
    ];
  }, 'Worksheet actions');

  const handlePrint = async () => printPdfBytes(new Uint8Array(await exportWorkbookToPdfBytes(workbook, title)));

  const handleSort = (dir: 'asc' | 'desc', by: number = selected.col) => {
    mutateWorkbook((prev) => {
      const sheet = prev.sheets.find((s) => s.id === prev.activeSheetId);
      if (!sheet) return prev;
      const rows: string[][] = [];
      let lastRow = 0;
      for (let r = 1; r < DEFAULT_ROWS; r++) {
        let hasData = false;
        const vals: string[] = [];
        for (let c = 0; c < DEFAULT_COLS; c++) {
          const v = sheet.cells[cellKey(c, r)] || '';
          if (v) hasData = true;
          vals.push(v);
        }
        if (hasData) {
          rows.push(vals);
          lastRow = r;
        }
      }
      rows.sort((a, b) => {
        const av = a[by] || '';
        const bv = b[by] || '';
        const an = Number(av);
        const bn = Number(bv);
        const cmp = Number.isFinite(an) && Number.isFinite(bn) && av !== '' && bv !== '' ? an - bn : av.localeCompare(bv);
        return dir === 'asc' ? cmp : -cmp;
      });
      const nextCells: Record<string, string> = {};
      for (let c = 0; c < DEFAULT_COLS; c++) {
        const h = sheet.cells[cellKey(c, 0)];
        if (h) nextCells[cellKey(c, 0)] = h;
      }
      rows.forEach((rowVals, i) => {
        rowVals.forEach((v, c) => {
          if (v) nextCells[cellKey(c, i + 1)] = v;
        });
      });
      void lastRow;
      return { ...prev, sheets: prev.sheets.map((s) => (s.id === sheet.id ? { ...s, cells: nextCells } : s)) };
    });
    onToast(`Sorted by column ${COL_LETTERS(by)} (${dir === 'asc' ? 'A→Z' : 'Z→A'}).`);
  };

  const addSheet = () => {
    const id = `sheet-${Date.now().toString(36)}`;
    const name = `Sheet${workbook.sheets.length + 1}`;
    mutateWorkbook((prev) => ({
      ...prev,
      sheets: [...prev.sheets, makeEmptySheet(id, name)],
      activeSheetId: id,
    }));
  };

  const deleteActiveSheet = () => {
    if (workbook.sheets.length <= 1) {
      onToast('A workbook must keep at least one worksheet.');
      return;
    }
    mutateWorkbook((prev) => {
      const remaining = prev.sheets.filter((s) => s.id !== prev.activeSheetId);
      return { ...prev, sheets: remaining, activeSheetId: remaining[0].id };
    });
  };

  const autocompleteMatches = useMemo(() => {
    if (!formulaInput.startsWith('=')) return [];
    const m = /([A-Za-z]+)$/.exec(formulaInput);
    if (!m || m[1].length < 1) return [];
    const q = m[1].toUpperCase();
    return FORMULA_COMPATIBILITY_MATRIX.filter((f) => f.status !== 'Unsupported' && f.name.toUpperCase().startsWith(q)).slice(0, 6);
  }, [formulaInput]);

  const getConditionalStyle = (col: number, row: number, val: unknown): React.CSSProperties => {
    for (const rule of activeSheet.conditionalRules) {
      if (!isCellInRange(col, row, rule.range)) continue;
      const numVal = Number(val);
      const numTarget = Number(rule.value);
      const strVal = String(val ?? '').toLowerCase();
      const hit =
        rule.operator === 'gt'
          ? Number.isFinite(numVal) && numVal > numTarget
          : rule.operator === 'lt'
            ? Number.isFinite(numVal) && numVal < numTarget
            : rule.operator === 'eq'
              ? strVal === rule.value.toLowerCase()
              : strVal.includes(rule.value.toLowerCase());
      if (hit) return { backgroundColor: rule.bgColor, color: rule.textColor };
    }
    return {};
  };

  // Dropdown validation for selected cell
  const getDropdownOptions = (ref: string): string[] | null => {
    const m = /^([A-Z]+)(\d+)$/.exec(ref);
    if (!m) return null;
    const col = m[1].charCodeAt(0) - 65;
    const row = parseInt(m[2], 10) - 1;
    for (const v of activeSheet.validations) {
      if (v.type === 'dropdown' && v.options?.length && isCellInRange(col, row, v.cellRef)) {
        return v.options;
      }
    }
    return null;
  };

  // Live Chart Data
  const activeChart = activeSheet.charts[0] || null;
  const chartData = useMemo(() => {
    if (!activeChart) return [];
    const rows: Record<string, string | number>[] = [];
    for (let r = activeChart.startRow - 1; r <= activeChart.endRow - 1; r++) {
      const label = String(evaluator.evaluateCell(activeSheet, cellKey(activeChart.labelCol, r)) || `Row ${r + 1}`);
      const point: Record<string, string | number> = { name: label.slice(0, 18) };
      activeChart.valueCols.forEach((vc) => {
        const header = String(activeSheet.cells[cellKey(vc, 0)] || COL_LETTERS(vc));
        const val = evaluator.evaluateCell(activeSheet, cellKey(vc, r));
        point[header] = typeof val === 'number' ? Number(val.toFixed(2)) : 0;
      });
      rows.push(point);
    }
    return rows;
  }, [activeChart, activeSheet, evaluator]);

  // Pivot Summary computation
  const pivotRows = useMemo(() => {
    const groups = new Map<string, number[]>();
    for (let r = 1; r < DEFAULT_ROWS; r++) {
      const g = String(evaluator.evaluateCell(activeSheet, cellKey(pivotGroupCol, r)) ?? '').trim();
      if (!g) continue;
      const vRaw = evaluator.evaluateCell(activeSheet, cellKey(pivotValCol, r));
      const v =
        typeof vRaw === 'number'
          ? vRaw
          : Number(String(vRaw).replace(/[$₦£€¥₹₵₩₱₺,\s]|CN¥|KSh|CFA|CHF|AED|SAR|C\$|A\$|S\$|R\$/g, '').replace(/^R(?=\d)/, ''));
      const arr = groups.get(g) || [];
      if (Number.isFinite(v)) arr.push(v);
      groups.set(g, arr);
    }
    return Array.from(groups.entries()).map(([key, vals]) => {
      let result = 0;
      if (pivotAgg === 'COUNT') result = vals.length;
      else if (pivotAgg === 'SUM') result = vals.reduce((a, b) => a + b, 0);
      else if (pivotAgg === 'AVERAGE') result = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      else if (pivotAgg === 'MIN') result = vals.length ? Math.min(...vals) : 0;
      else if (pivotAgg === 'MAX') result = vals.length ? Math.max(...vals) : 0;
      return { group: key, count: vals.length, value: Number(result.toFixed(2)) };
    });
  }, [activeSheet, evaluator, pivotGroupCol, pivotValCol, pivotAgg]);

  const setChartType = (type: SheetChartConfig['type']) => {
    mutateWorkbook((prev) => ({
      ...prev,
      sheets: prev.sheets.map((s) => {
        if (s.id !== activeSheet.id) return s;
        if (s.charts.length > 0) {
          return { ...s, charts: [{ ...s.charts[0], type }, ...s.charts.slice(1)] };
        }
        return {
          ...s,
          charts: [{ id: `ch-${Date.now().toString(36)}`, title: `${s.name} Chart`, type, labelCol: 1, valueCols: [2], startRow: 2, endRow: 7 }],
        };
      }),
    }));
  };

  const selectedDropdown = getDropdownOptions(selectedRef);

  const pageDims = resolvePaperDimensions(printSetup.paperSize, printSetup.orientation);
  const baseMarginsMm = printSetup.margins === 'custom' ? MARGIN_PRESETS_MM.normal : MARGIN_PRESETS_MM[printSetup.margins];
  const currentMarginsMm = printSetup.customMarginsMm || {
    top: baseMarginsMm.top,
    bottom: baseMarginsMm.bottom,
    left: baseMarginsMm.left,
    right: baseMarginsMm.right,
  };

  return (
    <div className="flex flex-col h-full bg-white dark:bg-paper">
      {/* Header Bar */}
      <div className="office-titlebar flex flex-wrap items-center justify-between gap-3 px-4 py-2 bg-white dark:bg-card border-b border-slate-200 dark:border-line">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <input
            value={title}
            disabled={readOnly}
            onChange={(e) => {
              setTitle(e.target.value);
              setDirty(true);
            }}
            className="text-sm font-semibold bg-transparent text-[#170F42] dark:text-ink border-b border-transparent focus:border-[#0B8CD0] focus:outline-none truncate min-w-[160px] max-w-[300px]"
          />
          <span className="hidden lg:inline text-xs text-slate-500 dark:text-ink-soft whitespace-nowrap tabular-nums">
            {doc.referenceNumber} · v{doc.versionNumber} · {dirty ? 'Unsaved' : 'Saved'}
          </span>
          <span className="hidden xl:inline text-[11px] font-mono text-slate-500 dark:text-ink-soft whitespace-nowrap tabular-nums">
            {printSetup.paperSize} · {pageDims.widthMm}×{pageDims.heightMm} mm
          </span>
          <button
            type="button"
            onClick={() => updatePrintSetup({ orientation: printSetup.orientation === 'portrait' ? 'landscape' : 'portrait' })}
            title="Switch Portrait / Landscape"
            className="hidden sm:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-line text-[#170F42] dark:text-ink hover:border-[#0B8CD0] hover:text-[#0B8CD0] whitespace-nowrap"
          >
            {printSetup.orientation === 'portrait' ? <RectangleVertical className="w-3.5 h-3.5" /> : <RectangleHorizontal className="w-3.5 h-3.5" />}
            {printSetup.orientation === 'portrait' ? 'Portrait' : 'Landscape'}
          </button>
          {readOnly && (
            <span className="flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300">
              <Lock className="w-3.5 h-3.5" /> Locked
            </span>
          )}
        </div>

        <div className="office-actions flex items-center gap-1.5 flex-wrap">
          <button type="button" disabled={readOnly} onClick={() => setShowOcrModal(true)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-line text-[#170F42] dark:text-ink whitespace-nowrap disabled:opacity-40">Picture to text (OCR)</button>
          <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.ods,.csv,.tsv" className="hidden" onChange={handleImport} />
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={readOnly}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-line text-[#170F42] dark:text-ink hover:bg-slate-50 dark:hover:bg-line-soft disabled:opacity-40 whitespace-nowrap"
          >
            <FileUp className="w-3.5 h-3.5" /> Import
          </button>

          <div className="relative">
            <button
              onClick={() => setShowExportMenu((v) => !v)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-line text-[#170F42] dark:text-ink hover:bg-slate-50 dark:hover:bg-line-soft whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" /> Export
            </button>
            {showExportMenu && (
              <div className="absolute right-0 mt-1 w-48 rounded-md bg-white dark:bg-card border border-slate-200 dark:border-line shadow-lg z-30 py-1 text-xs">
                <button onClick={() => handleExport('xlsx')} className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft">Excel (.xlsx)</button>
                <button onClick={() => handleExport('ods')} className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft">OpenDocument (.ods)</button>
                <button onClick={() => handleExport('csv')} className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft">CSV (.csv)</button>
                <button onClick={() => handleExport('tsv')} className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft">TSV (.tsv)</button>
                <button onClick={() => handleExportPdf(false)} className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft">PDF Report (.pdf)</button>
              </div>
            )}
          </div>

          <button type="button" onClick={() => void handlePrint()} className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-line text-[#170F42] dark:text-ink">Print</button>
          <button
            onClick={() => setShowSaveAs(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-line text-[#170F42] dark:text-ink hover:bg-slate-50 dark:hover:bg-line-soft whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" /> Save As...
          </button>

          <button
            onClick={() => handleExportPdf(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-line text-[#170F42] dark:text-ink hover:bg-slate-50 dark:hover:bg-line-soft whitespace-nowrap"
          >
            <FileOutput className="w-3.5 h-3.5" /> To PDF Record
          </button>

          <button
            onClick={() => handleSave()}
            disabled={saving || readOnly}
            className="office-save flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-[#0B8CD0] text-white hover:bg-[#0977b3] disabled:opacity-40 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save'}
          </button>

          
        </div>
      </div>

      {/* WPS-style Ribbon Tab Strip */}
      <div className="flex items-center gap-1 px-3 bg-white dark:bg-card border-b border-slate-200 dark:border-line overflow-x-auto text-xs">
        {([
          ['home', 'Home'],
          ['insert', 'Insert'],
          ['layout', 'Page Layout'],
          ['formulas', 'Formulas'],
          ['data', 'Data'],
          ['review', 'Review'],
          ['view', 'View'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setRibbonTab(id)}
            className={`px-3 py-2 font-medium border-b-2 transition-colors whitespace-nowrap ${
              ribbonTab === id
                ? 'border-[#0B8CD0] text-[#0B8CD0] dark:text-[#05E1F7]'
                : 'border-transparent text-slate-600 dark:text-ink-soft hover:text-[#170F42] dark:hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
        <div className="ml-auto hidden sm:flex items-center gap-2 text-[11px] text-slate-500 dark:text-ink-soft pr-1">
          {copiedStyle && <span className="text-[#0B8CD0] font-medium">Format Painter active — click target cell</span>}
          <button onClick={() => setShowFunctions(true)} className="flex items-center gap-1 px-2 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-line-soft text-[#170F42] dark:text-ink">
            <Calculator className="w-3 h-3 text-[#0B8CD0]" /> fx (55+)
          </button>
        </div>
      </div>

      {/* Active Ribbon Content */}
      <div className="office-ribbon flex items-center gap-1 flex-wrap px-3 py-1.5 bg-white dark:bg-card border-b border-slate-200 dark:border-line text-xs min-h-[40px]">
        {ribbonTab === 'home' && (
          <>
            <button onClick={handleUndo} title="Undo" className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-line-soft"><Undo2 className="w-3.5 h-3.5" /></button>
            <button onClick={handleRedo} title="Redo" className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-line-soft"><Redo2 className="w-3.5 h-3.5" /></button>
            <button
              onClick={handleFormatPainterToggle}
              title="Format Painter (copy style from active cell)"
              className={`flex items-center gap-1 px-2 py-1 rounded whitespace-nowrap ${
                copiedStyle ? 'bg-[#0B8CD0] text-white font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'
              }`}
            >
              <Paintbrush className="w-3.5 h-3.5" /> Painter
            </button>
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-0.5" />

            {/* Font Family */}
            <select
              aria-label="Cell font family"
              value={selectedStyle.fontFamily || 'Inter'}
              onChange={(e) => updateStyle({ fontFamily: e.target.value })}
              className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card max-w-[144px]"
            >
              {(['Classic Serif', 'Modern Sans-Serif', 'Monospace'] as const).map((cat) => (
                <optgroup key={cat} label={cat}>
                  {OFFICIAL_FONT_FAMILIES.filter((f) => f.category === cat).map((f) => (
                    <option key={f.id} value={f.id} style={{ fontFamily: f.cssStack }}>
                      {f.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>

            {/* Font Size */}
            <select
              aria-label="Cell font size"
              value={selectedStyle.fontSize || 12}
              onChange={(e) => updateStyle({ fontSize: Number(e.target.value) })}
              className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card w-14 tabular-nums"
            >
              {[8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 24].map((sz) => (
                <option key={sz} value={sz}>{sz}</option>
              ))}
            </select>

            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-0.5" />

            {/* Number & Currency Format (21+ currencies) */}
            <select
              aria-label="Number format"
              value={selectedStyle.format || 'general'}
              onChange={(e) => updateStyle({ format: e.target.value as CellFormatType })}
              className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card max-w-[152px]"
            >
              <option value="general">General</option>
              <option value="number">Number (1,234.56)</option>
              <option value="accounting">Accounting</option>
              <option value="percent">Percent (%)</option>
              <option value="scientific">Scientific (1.2E+3)</option>
              <option value="date">Date</option>
              <option value="text">Plain Text</option>
              <optgroup label="Currencies / Money Signs">
                {CURRENCY_OPTIONS.map((c) => (
                  <option key={c.formatId} value={c.formatId}>
                    {c.label}
                  </option>
                ))}
              </optgroup>
            </select>
            <button onClick={() => adjustDecimals(-1)} title="Decrease decimals" className="px-1.5 py-1 rounded font-mono text-[10px] border border-slate-200 dark:border-line hover:bg-slate-200 dark:hover:bg-line-soft">.0</button>
            <button onClick={() => adjustDecimals(1)} title="Increase decimals" className="px-1.5 py-1 rounded font-mono text-[10px] border border-slate-200 dark:border-line hover:bg-slate-200 dark:hover:bg-line-soft">.00</button>

            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-0.5" />

            <button onClick={() => updateStyle({ bold: !selectedStyle.bold })} className={`p-1.5 rounded ${selectedStyle.bold ? 'bg-[#0B8CD0]/20 text-[#0B8CD0]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`} title="Bold"><Bold className="w-3.5 h-3.5" /></button>
            <button onClick={() => updateStyle({ italic: !selectedStyle.italic })} className={`p-1.5 rounded ${selectedStyle.italic ? 'bg-[#0B8CD0]/20 text-[#0B8CD0]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`} title="Italic"><Italic className="w-3.5 h-3.5" /></button>
            <button onClick={() => updateStyle({ underline: !selectedStyle.underline })} className={`p-1.5 rounded ${selectedStyle.underline ? 'bg-[#0B8CD0]/20 text-[#0B8CD0]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`} title="Underline"><Underline className="w-3.5 h-3.5" /></button>
            <button onClick={() => updateStyle({ strike: !selectedStyle.strike })} className={`p-1.5 rounded ${selectedStyle.strike ? 'bg-[#0B8CD0]/20 text-[#0B8CD0]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`} title="Strikethrough"><Strikethrough className="w-3.5 h-3.5" /></button>

            <ColorPalettePopover
              title="Text Color"
              currentColor={selectedStyle.textColor}
              onSelect={(hex) => updateStyle({ textColor: hex || undefined })}
              trigger={
                <span className="flex flex-col items-center px-0.5">
                  <Type className="w-3.5 h-3.5" />
                  <span className="w-3.5 h-0.5 rounded-full" style={{ backgroundColor: selectedStyle.textColor || '#170F42' }} />
                </span>
              }
            />
            <ColorPalettePopover
              title="Cell Fill / Shading"
              currentColor={selectedStyle.bgColor}
              quickSwatches={HIGHLIGHT_QUICK_SWATCHES}
              onSelect={(hex) => updateStyle({ bgColor: hex || undefined })}
              trigger={
                <span className="flex flex-col items-center px-0.5">
                  <PaintBucket className="w-3.5 h-3.5" />
                  <span className="w-3.5 h-0.5 rounded-full" style={{ backgroundColor: selectedStyle.bgColor || '#FEF08A' }} />
                </span>
              }
            />

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowBorderMenu((v) => !v)}
                title="Cell Borders"
                className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-line-soft"
              >
                <Grid className="w-3.5 h-3.5" />
              </button>
              {showBorderMenu && (
                <div className="absolute left-0 mt-1 z-40 w-44 rounded-md border border-slate-200 dark:border-line bg-white dark:bg-card shadow-lg py-1 text-xs">
                  <button onClick={() => applyBorderPreset('all')} className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft">All / Outer Borders</button>
                  <button onClick={() => applyBorderPreset('top')} className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft">Top Border</button>
                  <button onClick={() => applyBorderPreset('bottom')} className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft">Bottom Border</button>
                  <button onClick={() => applyBorderPreset('left')} className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft">Left Border</button>
                  <button onClick={() => applyBorderPreset('right')} className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft">Right Border</button>
                  <button onClick={() => applyBorderPreset('double_bottom')} className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft">Top &amp; Double Bottom</button>
                  <button onClick={() => applyBorderPreset('none')} className="w-full text-left px-3 py-1.5 text-rose-600 hover:bg-slate-100 dark:hover:bg-line-soft">Clear Borders</button>
                </div>
              )}
            </div>

            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-0.5" />
            <button onClick={() => updateStyle({ align: 'left' })} className={`p-1.5 rounded ${selectedStyle.align === 'left' ? 'bg-[#0B8CD0]/20 text-[#0B8CD0]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`} title="Align Left"><AlignLeft className="w-3.5 h-3.5" /></button>
            <button onClick={() => updateStyle({ align: 'center' })} className={`p-1.5 rounded ${selectedStyle.align === 'center' ? 'bg-[#0B8CD0]/20 text-[#0B8CD0]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`} title="Align Center"><AlignCenter className="w-3.5 h-3.5" /></button>
            <button onClick={() => updateStyle({ align: 'right' })} className={`p-1.5 rounded ${selectedStyle.align === 'right' ? 'bg-[#0B8CD0]/20 text-[#0B8CD0]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`} title="Align Right"><AlignRight className="w-3.5 h-3.5" /></button>
            <button onClick={() => updateStyle({ valign: 'top' })} className={`p-1.5 rounded ${selectedStyle.valign === 'top' ? 'bg-[#0B8CD0]/20 text-[#0B8CD0]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`} title="Align Top"><AlignVerticalJustifyStart className="w-3.5 h-3.5" /></button>
            <button onClick={() => updateStyle({ valign: 'middle' })} className={`p-1.5 rounded ${selectedStyle.valign === 'middle' ? 'bg-[#0B8CD0]/20 text-[#0B8CD0]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`} title="Align Middle"><AlignVerticalJustifyCenter className="w-3.5 h-3.5" /></button>
            <button onClick={() => updateStyle({ valign: 'bottom' })} className={`p-1.5 rounded ${selectedStyle.valign === 'bottom' ? 'bg-[#0B8CD0]/20 text-[#0B8CD0]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`} title="Align Bottom"><AlignVerticalJustifyEnd className="w-3.5 h-3.5" /></button>
            <button onClick={() => updateStyle({ wrap: !selectedStyle.wrap })} className={`p-1.5 rounded ${selectedStyle.wrap ? 'bg-[#0B8CD0]/20 text-[#0B8CD0]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`} title="Wrap Text"><WrapText className="w-3.5 h-3.5" /></button>
            <button onClick={() => updateStyle({ locked: !selectedStyle.locked })} className={`p-1.5 rounded ${selectedStyle.locked ? 'bg-amber-100 text-amber-800' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`} title="Protect Cell"><Lock className="w-3.5 h-3.5" /></button>
          </>
        )}

        {ribbonTab === 'insert' && (
          <>
            <span className="text-[11px] font-medium text-slate-500 mr-1">Charts:</span>
            {(['bar', 'line', 'area', 'pie'] as const).map((ct) => (
              <button
                key={ct}
                onClick={() => {
                  setChartType(ct);
                  setShowCharts(true);
                }}
                className={`flex items-center gap-1 px-2 py-1 rounded capitalize ${
                  showCharts && activeChart?.type === ct ? 'bg-[#0B8CD0] text-white font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" /> {ct}
              </button>
            ))}
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-1" />
            <button onClick={() => setShowPivot((v) => !v)} className={`flex items-center gap-1 px-2 py-1 rounded ${showPivot ? 'bg-[#0B8CD0]/15 text-[#0B8CD0] font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}>
              <TableProperties className="w-3.5 h-3.5" /> Pivot Table
            </button>
            <button onClick={addSheet} disabled={readOnly} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft disabled:opacity-40">
              <Plus className="w-3.5 h-3.5" /> Worksheet
            </button>
            <button onClick={() => handlePromptCellComment()} disabled={readOnly} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft disabled:opacity-40">
              <MessageSquarePlus className="w-3.5 h-3.5" /> Comment
            </button>
            
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-1" />
            <span className="text-[11px] font-medium text-slate-500">Currency Symbol:</span>
            <select
              aria-label="Quick currency symbol"
              value={quickCurrencyIdx}
              onChange={(e) => setQuickCurrencyIdx(Number(e.target.value))}
              className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
            >
              {CURRENCY_OPTIONS.map((c, idx) => (
                <option key={c.code} value={idx}>{c.symbol} {c.code}</option>
              ))}
            </select>
            <button
              onClick={() => handleInsertCurrencySymbol(CURRENCY_OPTIONS[quickCurrencyIdx]?.symbol || '$')}
              disabled={readOnly}
              className="px-2 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card hover:border-[#0B8CD0] font-semibold disabled:opacity-40"
            >
              Insert {CURRENCY_OPTIONS[quickCurrencyIdx]?.symbol || '$'}
            </button>
          </>
        )}

        {ribbonTab === 'layout' && (
          <>
            <select
              aria-label="Margin preset"
              value={printSetup.margins}
              onChange={(e) => applyMarginPreset(e.target.value as MarginPresetId)}
              className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
            >
              {Object.entries(MARGIN_PRESETS_MM).map(([id, m]) => (
                <option key={id} value={id}>{m.label}</option>
              ))}
              <option value="custom">Custom (mm)</option>
            </select>
            <div className="flex items-center gap-1 text-[11px]">
              {(['top', 'bottom', 'left', 'right'] as const).map((side) => (
                <label key={side} className="flex items-center gap-0.5">
                  <span className="uppercase text-slate-500">{side[0]}:</span>
                  <input
                    type="number"
                    min={5}
                    max={50}
                    value={currentMarginsMm[side]}
                    onChange={(e) => updateCustomMarginMm(side, Number(e.target.value))}
                    className="w-11 px-1 py-0.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card tabular-nums"
                  />
                </label>
              ))}
              <span className="text-slate-400">mm</span>
            </div>
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-1" />
            <div className="inline-flex rounded border border-slate-300 dark:border-line overflow-hidden">
              <button
                onClick={() => updatePrintSetup({ orientation: 'portrait' })}
                className={`flex items-center gap-1 px-2 py-1 ${printSetup.orientation === 'portrait' ? 'bg-[#0B8CD0] text-white font-semibold' : 'bg-white dark:bg-card'}`}
              >
                <RectangleVertical className="w-3.5 h-3.5" /> Portrait
              </button>
              <button
                onClick={() => updatePrintSetup({ orientation: 'landscape' })}
                className={`flex items-center gap-1 px-2 py-1 ${printSetup.orientation === 'landscape' ? 'bg-[#0B8CD0] text-white font-semibold' : 'bg-white dark:bg-card'}`}
              >
                <RectangleHorizontal className="w-3.5 h-3.5" /> Landscape
              </button>
            </div>
            <select
              aria-label="Paper size"
              value={printSetup.paperSize}
              onChange={(e) => updatePrintSetup({ paperSize: e.target.value as PaperSizeId })}
              className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
            >
              {PAPER_SIZE_LIST.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
            <button
              onClick={() => updatePrintSetup({ showGridlines: !printSetup.showGridlines })}
              className={`px-2 py-1 rounded ${printSetup.showGridlines ? 'bg-[#0B8CD0]/15 text-[#0B8CD0] font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}
            >
              Gridlines
            </button>
            <button
              onClick={() => updatePrintSetup({ fitToWidth: !printSetup.fitToWidth })}
              className={`px-2 py-1 rounded ${printSetup.fitToWidth ? 'bg-[#0B8CD0]/15 text-[#0B8CD0] font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}
            >
              Fit Width
            </button>
            <input
              value={printSetup.headerText || ''}
              onChange={(e) => updatePrintSetup({ headerText: e.target.value })}
              placeholder="PDF Header"
              className="w-28 px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
            />
            <input
              value={printSetup.footerText || ''}
              onChange={(e) => updatePrintSetup({ footerText: e.target.value })}
              placeholder="PDF Footer"
              className="w-32 px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
            />
            <button onClick={() => setShowPrintSetup(true)} className="flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-line hover:bg-slate-200 dark:hover:bg-line-soft">
              <Printer className="w-3.5 h-3.5" /> Setup
            </button>
            <button onClick={() => handleExportPdf(false)} className="px-2.5 py-1 rounded bg-[#170F42] text-[#F4F1E8] font-medium">
              Export PDF
            </button>
          </>
        )}

        {ribbonTab === 'formulas' && (
          <>
            <button onClick={() => setShowFunctions(true)} className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#0B8CD0] text-white font-semibold">
              <Calculator className="w-3.5 h-3.5" /> Functions Matrix (55+)
            </button>
            <button onClick={() => setShowNamedRanges(true)} className="px-2.5 py-1 rounded border border-slate-300 dark:border-line hover:bg-slate-200 dark:hover:bg-line-soft">
              Named Ranges ({Object.keys(workbook.namedRanges).length})
            </button>
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-1" />
            <span className="text-[11px] font-medium text-slate-500">Quick AutoSum:</span>
            {(['SUM', 'AVERAGE', 'COUNT', 'MIN', 'MAX'] as const).map((fn) => (
              <button
                key={fn}
                disabled={readOnly}
                onClick={() => handleQuickAggregate(fn)}
                className="px-2 py-1 rounded font-mono text-[11px] font-semibold border border-slate-300 dark:border-line bg-white dark:bg-card hover:border-[#0B8CD0] hover:text-[#0B8CD0] disabled:opacity-40"
              >
                {fn}
              </button>
            ))}
          </>
        )}

        {ribbonTab === 'data' && (
          <>
            <button onClick={() => handleSort('asc')} className="flex items-center gap-1 px-2.5 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">
              <ArrowDownAZ className="w-3.5 h-3.5" /> Sort A–Z
            </button>
            <button onClick={() => handleSort('desc')} className="flex items-center gap-1 px-2.5 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">
              <ArrowUpZA className="w-3.5 h-3.5" /> Sort Z–A
            </button>
            <button onClick={() => setShowFilter((v) => !v)} className={`flex items-center gap-1 px-2.5 py-1 rounded ${showFilter ? 'bg-[#0B8CD0]/15 text-[#0B8CD0] font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}>
              <Filter className="w-3.5 h-3.5" /> Filter Rows
            </button>
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-1" />
            <button onClick={() => setShowConditional(true)} className="px-2.5 py-1 rounded border border-slate-300 dark:border-line hover:bg-slate-200 dark:hover:bg-line-soft">
              Conditional Rules ({activeSheet.conditionalRules.length})
            </button>
            <button onClick={() => setShowValidationModal(true)} className="flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-line hover:bg-slate-200 dark:hover:bg-line-soft">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0B8CD0]" /> Data Validation ({activeSheet.validations.length})
            </button>
            
          </>
        )}

        {ribbonTab === 'review' && (
          <>
            <button onClick={() => handlePromptCellComment()} disabled={readOnly} className="flex items-center gap-1 px-2.5 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft disabled:opacity-40">
              <MessageSquarePlus className="w-3.5 h-3.5" /> Cell Comment
            </button>
            <button
              onClick={() => updateStyle({ locked: !selectedStyle.locked })}
              className={`flex items-center gap-1 px-2.5 py-1 rounded ${selectedStyle.locked ? 'bg-amber-100 text-amber-800 font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}
            >
              <Lock className="w-3.5 h-3.5" /> {selectedStyle.locked ? 'Unprotect Cell' : 'Protect Cell'}
            </button>
            <button
              onClick={handleToggleReadAloud}
              className={`flex items-center gap-1 px-2.5 py-1 rounded ${isSpeaking ? 'bg-rose-600 text-white font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}
            >
              {isSpeaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              {isSpeaking ? 'Stop Reading' : 'Read Aloud'}
            </button>
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-1" />
            
          </>
        )}

        {ribbonTab === 'view' && (
          <>
            <button onClick={() => setShowCharts((v) => !v)} className={`flex items-center gap-1 px-2.5 py-1 rounded ${showCharts ? 'bg-[#0B8CD0]/15 text-[#0B8CD0] font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}>
              <BarChart3 className="w-3.5 h-3.5" /> Charts Panel
            </button>
            <button onClick={() => setShowPivot((v) => !v)} className={`flex items-center gap-1 px-2.5 py-1 rounded ${showPivot ? 'bg-[#0B8CD0]/15 text-[#0B8CD0] font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}>
              <TableProperties className="w-3.5 h-3.5" /> Pivot Panel
            </button>
            <button
              onClick={() =>
                mutateWorkbook((prev) => ({
                  ...prev,
                  sheets: prev.sheets.map((s) =>
                    s.id === activeSheet.id ? { ...s, freezeRow: s.freezeRow > 0 ? 0 : 1 } : s,
                  ),
                }))
              }
              className={`flex items-center gap-1 px-2.5 py-1 rounded ${activeSheet.freezeRow > 0 ? 'bg-[#0B8CD0]/15 text-[#0B8CD0] font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}
            >
              <Snowflake className="w-3.5 h-3.5" /> {activeSheet.freezeRow > 0 ? 'Unfreeze Row 1' : 'Freeze Header Row'}
            </button>
            <button
              onClick={() => updatePrintSetup({ showGridlines: !printSetup.showGridlines })}
              className={`px-2.5 py-1 rounded ${printSetup.showGridlines ? 'bg-[#0B8CD0]/15 text-[#0B8CD0] font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}
            >
              Print Gridlines
            </button>
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-1" />
            <span className="text-[11px] font-medium text-slate-500">Zoom:</span>
            {[80, 100, 115, 130].map((z) => (
              <button
                key={z}
                onClick={() => setGridZoom(z)}
                className={`px-2 py-1 rounded tabular-nums ${gridZoom === z ? 'bg-[#0B8CD0] text-white font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}
              >
                {z}%
              </button>
            ))}
          </>
        )}
      </div>

      {/* Formula Bar & Name Box */}
      <div className="relative flex items-center gap-2 px-3 py-1.5 bg-white dark:bg-card border-b border-slate-200 dark:border-line">
        <div className="w-16 text-center font-mono text-xs font-semibold px-2 py-1 rounded bg-white dark:bg-card text-[#170F42] dark:text-ink tabular-nums">
          {rangeName(sel)}
        </div>
        <span className="font-mono text-xs text-slate-400 select-none">fx</span>
        <input
          value={formulaInput}
          disabled={readOnly}
          onFocus={() => setEditing(true)}
          onChange={(e) => setFormulaInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitCell(selectedRef, formulaInput);
              setSelected((s) => ({ ...s, row: Math.min(DEFAULT_ROWS - 1, s.row + 1) }));
            } else if (e.key === 'Escape') {
              setFormulaInput(selectedRaw);
              setEditing(false);
            }
          }}
          onBlur={() => {
            if (editing) commitCell(selectedRef, formulaInput);
          }}
          placeholder="Enter value or formula (e.g. =SUM(C2:C7), =IF(E2<0,&quot;Over&quot;,&quot;OK&quot;))"
          className="flex-1 font-mono text-xs px-2.5 py-1 rounded border border-slate-200 dark:border-line bg-white dark:bg-paper text-[#170F42] dark:text-ink focus:outline-none focus:border-[#0B8CD0]"
        />
        {selectedDropdown && (
          <select
            value={selectedRaw}
            onChange={(e) => commitCell(selectedRef, e.target.value)}
            className="text-xs px-2 py-1 rounded border border-[#0B8CD0] bg-white dark:bg-card"
          >
            <option value="">Select value...</option>
            {selectedDropdown.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        )}
        {showFilter && (
          <input
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter rows..."
            className="w-40 text-xs px-2 py-1 rounded border border-[#0B8CD0] bg-white dark:bg-card"
          />
        )}

        {autocompleteMatches.length > 0 && editing && (
          <div className="absolute left-24 top-10 z-30 w-80 bg-white dark:bg-card border border-slate-200 dark:border-line rounded shadow-lg py-1 text-xs">
            {autocompleteMatches.map((fn) => (
              <button
                key={fn.name}
                onMouseDown={(e) => {
                  e.preventDefault();
                  const token = fn.name.split('/')[0].trim();
                  setFormulaInput((prev) => prev.replace(/[A-Za-z]+$/, `${token}(`));
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft flex items-center justify-between gap-2"
              >
                <span className="font-mono font-semibold text-[#0B8CD0] dark:text-[#05E1F7]">{tokenLabel(fn.name)}</span>
                <span className="text-[11px] text-slate-500 truncate">{fn.signature}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {warnings.length > 0 && (
        <div className="flex items-start justify-between gap-3 px-4 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
          <div><span className="font-semibold">Compatibility Note:</span> {warnings.join(' · ')}</div>
          <button onClick={() => setWarnings([])}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Main Split: Grid + Optional Charts/Pivot + Lifecycle Panel */}
      <div className="flex-1 flex overflow-hidden">
        <div className="flex-1 flex flex-col overflow-hidden">
          <div ref={gridAttach} {...gridMenu} className="flex-1 overflow-auto bg-white dark:bg-paper select-none" style={{ WebkitTouchCallout: 'none' }}>
            <table className="border-collapse table-fixed w-max" style={{ zoom: gridZoom / 100 }}>
              <thead className="sticky top-0 z-10">
                <tr>
                  <th aria-label="Select everything" onClick={() => selectRange({ c1: 0, r1: 0, c2: DEFAULT_COLS - 1, r2: DEFAULT_ROWS - 1 })} className="w-11 h-7 bg-white dark:bg-card border border-slate-200 dark:border-line text-[11px] text-slate-500 cursor-pointer" />
                  {Array.from({ length: DEFAULT_COLS }, (_, c) => (
                    <th
                      key={c}
                      data-col={c}
                      onClick={(e) => selectRange({ c1: e.shiftKey ? Math.min(sel.c1, c) : c, c2: e.shiftKey ? Math.max(sel.c2, c) : c, r1: 0, r2: DEFAULT_ROWS - 1 })}
                      style={{ width: activeSheet.colWidths[c] || 130 }}
                      className={`h-7 bg-white dark:bg-card border border-slate-200 dark:border-line text-[11px] font-semibold cursor-pointer ${
                        c >= sel.c1 && c <= sel.c2 ? 'text-[#0B8CD0] dark:text-[#05E1F7]' : 'text-slate-600 dark:text-ink-soft'
                      }`}
                    >
                      {COL_LETTERS(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: DEFAULT_ROWS }, (_, r) => {
                  if (filterText && r > 0) {
                    const rowBlob = Array.from({ length: DEFAULT_COLS }, (_, c) => String(evaluator.evaluateCell(activeSheet, cellKey(c, r)) ?? '')).join(' ').toLowerCase();
                    if (!rowBlob.includes(filterText.toLowerCase())) return null;
                  }
                  return (
                    <tr key={r} className={r === 0 && activeSheet.freezeRow > 0 ? 'sticky top-7 z-10' : ''}>
                      <td
                        data-row={r}
                        onClick={(e) => selectRange({ r1: e.shiftKey ? Math.min(sel.r1, r) : r, r2: e.shiftKey ? Math.max(sel.r2, r) : r, c1: 0, c2: DEFAULT_COLS - 1 })}
                        className={`w-11 h-8 bg-white dark:bg-card border border-slate-200 dark:border-line text-center text-[11px] font-mono tabular-nums select-none cursor-pointer ${r >= sel.r1 && r <= sel.r2 ? 'text-[#0B8CD0] font-semibold' : 'text-slate-500'}`}
                      >
                        {r + 1}
                      </td>
                      {Array.from({ length: DEFAULT_COLS }, (_, c) => {
                        const ref = cellKey(c, r);
                        const isSel = selected.col === c && selected.row === r;
                        const style = activeSheet.styles[ref] || {};
                        const evaluated = evaluator.evaluateCell(activeSheet, ref);
                        const display = formatCellValue(evaluated, style);
                        const condCss = getConditionalStyle(c, r, evaluated);
                        const hasComment = Boolean(activeSheet.comments[ref]);

                        if (merged.hidden.has(ref)) return null;

                        return (
                          <td
                            key={c}
                            {...merged.span.get(ref)}
                            data-cell={`${c},${r}`}
                            aria-selected={inRange(sel, c, r)}
                            onMouseDown={(e) => {
                              if (e.button !== 0) return;
                              drag.current = { from: { col: c, row: r }, moved: false };
                              if (e.shiftKey) { e.preventDefault(); if (editing) commitCell(selectedRef, formulaInput); setExtent({ col: c, row: r }); drag.current = { from: null, moved: true }; }
                            }}
                            onMouseEnter={(e) => {
                              const from = drag.current.from;
                              if (!from || !(e.buttons & 1) || (!drag.current.moved && from.col === c && from.row === r)) return;
                              if (!drag.current.moved) { if (editing) commitCell(selectedRef, formulaInput); setActive(from); setEditing(false); drag.current.moved = true; }
                              setExtent({ col: c, row: r });
                            }}
                            onClick={() => {
                              /* the end of a drag or a shift-click: the selection is already made */
                              if (drag.current.moved) { drag.current = { from: null, moved: false }; return; }
                              if (copiedStyle && !readOnly) {
                                mutateWorkbook((prev) => ({
                                  ...prev,
                                  sheets: prev.sheets.map((s) =>
                                    s.id === activeSheet.id
                                      ? { ...s, styles: { ...s.styles, [ref]: { ...copiedStyle } } }
                                      : s,
                                  ),
                                }));
                                setCopiedStyle(null);
                                setSelected({ col: c, row: r });
                                onToast(`Applied copied style to ${ref}.`);
                                return;
                              }
                              if (isSel && !extent && !readOnly) {
                                setEditing(true);
                                setFormulaInput(activeSheet.cells[ref] ?? '');
                              } else {
                                if (editing) commitCell(selectedRef, formulaInput);
                                setSelected({ col: c, row: r });
                                setEditing(false);
                              }
                            }}
                            onDoubleClick={() => {
                              if (readOnly) return;
                              setSelected({ col: c, row: r });
                              setFormulaInput(activeSheet.cells[ref] ?? '');
                              setEditing(true);
                            }}
                            title={activeSheet.comments[ref] || (activeSheet.cells[ref]?.startsWith('=') ? activeSheet.cells[ref] : undefined)}
                            style={{
                              boxShadow: extent && inRange(sel, c, r) ? 'inset 0 0 0 999px rgb(11 140 208 / 0.16)' : undefined,
                              backgroundColor: condCss.backgroundColor || style.bgColor || undefined,
                              color: condCss.color || style.textColor || (typeof display === 'string' && display.startsWith('#') ? '#DC2626' : undefined),
                              textAlign: style.align || (typeof evaluated === 'number' ? 'right' : 'left'),
                              verticalAlign: style.valign || 'middle',
                              fontFamily: style.fontFamily ? resolveFontOption(style.fontFamily).cssStack : undefined,
                              fontSize: style.fontSize ? `${style.fontSize}px` : undefined,
                              textDecoration: [style.underline ? 'underline' : '', style.strike ? 'line-through' : ''].filter(Boolean).join(' ') || undefined,
                              borderTop: style.borderTop || style.border ? `1px solid ${style.borderColor || '#170F42'}` : undefined,
                              borderLeft: style.borderLeft || style.border ? `1px solid ${style.borderColor || '#170F42'}` : undefined,
                              borderRight: style.borderRight || style.border ? `1px solid ${style.borderColor || '#170F42'}` : undefined,
                              borderBottom: style.borderDoubleBottom
                                ? `3px double ${style.borderColor || '#170F42'}`
                                : style.borderBottom || style.border
                                  ? `1px solid ${style.borderColor || '#170F42'}`
                                  : undefined,
                            }}
                            className={`relative h-8 px-2 text-xs border border-slate-200 dark:border-line ${
                              style.wrap ? 'whitespace-normal break-words leading-snug' : 'truncate'
                            } tabular-nums cursor-cell select-none ${
                              style.bold ? 'font-semibold' : ''
                            } ${style.italic ? 'italic' : ''} ${
                              isSel ? 'outline outline-2 outline-[#0B8CD0] z-[5]' : ''
                            } ${!style.bgColor && !condCss.backgroundColor ? 'bg-white dark:bg-paper text-[#170F42] dark:text-ink' : ''}`}
                          >
                            {isSel && editing ? (
                              <input
                                autoFocus
                                value={formulaInput}
                                onChange={(e) => setFormulaInput(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    commitCell(ref, formulaInput);
                                    setSelected((s) => ({ ...s, row: Math.min(DEFAULT_ROWS - 1, s.row + 1) }));
                                  } else if (e.key === 'Tab') {
                                    e.preventDefault();
                                    commitCell(ref, formulaInput);
                                    setSelected((s) => ({ ...s, col: Math.min(DEFAULT_COLS - 1, s.col + 1) }));
                                  } else if (e.key === 'Escape') {
                                    setFormulaInput(activeSheet.cells[ref] ?? '');
                                    setEditing(false);
                                  }
                                }}
                                onBlur={() => commitCell(ref, formulaInput)}
                                className="w-full h-full bg-white dark:bg-card text-[#170F42] dark:text-ink font-mono text-xs focus:outline-none"
                              />
                            ) : (
                              <>
                                {display}
                                {hasComment && (
                                  <span
                                    aria-label="Cell has note"
                                    className="absolute top-0 right-0 w-0 h-0 border-t-[6px] border-t-amber-500 border-l-[6px] border-l-transparent"
                                  />
                                )}
                              </>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Live Charts & Pivot Panel */}
          {(showCharts || showPivot) && (
            <div className="h-64 shrink-0 border-t border-slate-200 dark:border-line bg-white dark:bg-card grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
              {showCharts && (
                <div className="p-3 flex flex-col overflow-hidden">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-semibold text-[#170F42] dark:text-ink">
                      {activeChart ? activeChart.title : 'Live Range Chart'}
                    </span>
                    <div className="flex items-center gap-1 text-[11px]">
                      {(['bar', 'line', 'area', 'pie'] as const).map((ct) => (
                        <button
                          key={ct}
                          onClick={() => setChartType(ct)}
                          className={`px-2 py-0.5 rounded capitalize ${
                            activeChart?.type === ct ? 'bg-[#0B8CD0] text-white' : 'bg-white dark:bg-card border border-slate-200 dark:border-line'
                          }`}
                        >
                          {ct}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex-1 min-h-0">
                    {chartData.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        {activeChart?.type === 'line' ? (
                          <LineChart data={chartData}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" />
                            <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                            <YAxis tick={{ fontSize: 10 }} />
                            <Tooltip />
                            <Legend wrapperStyle={{ fontSize: 10 }} />
                            {Object.keys(chartData[0]).filter((k) => k !== 'name').map((k, i) => (
                              <Line key={k} type="monotone" dataKey={k} stroke={CHART_COLORS[i % CHART_COLORS.length]} strokeWidth={2} />
                            ))}
                          </LineChart>
                        ) : activeChart?.type === 'area' ? (
                          <AreaChart data={chartData}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" />
                            <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                            <YAxis tick={{ fontSize: 10 }} />
                            <Tooltip />
                            {Object.keys(chartData[0]).filter((k) => k !== 'name').map((k, i) => (
                              <Area key={k} type="monotone" dataKey={k} stroke={CHART_COLORS[i % CHART_COLORS.length]} fill={CHART_COLORS[i % CHART_COLORS.length]} fillOpacity={0.2} />
                            ))}
                          </AreaChart>
                        ) : activeChart?.type === 'pie' ? (
                          <PieChart>
                            <Pie
                              data={chartData}
                              dataKey={Object.keys(chartData[0]).filter((k) => k !== 'name')[0]}
                              nameKey="name"
                              outerRadius={68}
                              label
                            >
                              {chartData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                            </Pie>
                            <Tooltip />
                          </PieChart>
                        ) : (
                          <BarChart data={chartData}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" />
                            <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                            <YAxis tick={{ fontSize: 10 }} />
                            <Tooltip />
                            <Legend wrapperStyle={{ fontSize: 10 }} />
                            {Object.keys(chartData[0]).filter((k) => k !== 'name').map((k, i) => (
                              <Bar key={k} dataKey={k} fill={CHART_COLORS[i % CHART_COLORS.length]} radius={[3, 3, 0, 0]} />
                            ))}
                          </BarChart>
                        )}
                      </ResponsiveContainer>
                    ) : (
                      <div className="h-full flex items-center justify-center text-xs text-slate-500">
                        Select a chart type above to visualize worksheet values.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {showPivot && (
                <div className="p-3 flex flex-col overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-xs">
                    <span className="font-semibold text-[#170F42] dark:text-ink">Pivot Summary</span>
                    <div className="flex items-center gap-1.5">
                      <select value={pivotGroupCol} onChange={(e) => setPivotGroupCol(Number(e.target.value))} className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card">
                        {Array.from({ length: 6 }, (_, i) => <option key={i} value={i}>Group: {COL_LETTERS(i)}</option>)}
                      </select>
                      <select value={pivotValCol} onChange={(e) => setPivotValCol(Number(e.target.value))} className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card">
                        {Array.from({ length: 6 }, (_, i) => <option key={i} value={i}>Value: {COL_LETTERS(i)}</option>)}
                      </select>
                      <select value={pivotAgg} onChange={(e) => setPivotAgg(e.target.value as typeof pivotAgg)} className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card">
                        <option value="SUM">SUM</option>
                        <option value="AVERAGE">AVERAGE</option>
                        <option value="COUNT">COUNT</option>
                        <option value="MIN">MIN</option>
                        <option value="MAX">MAX</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex-1 overflow-auto border border-slate-200 dark:border-line rounded bg-white dark:bg-paper">
                    <table className="w-full text-xs">
                      <thead className="bg-white dark:bg-card">
                        <tr>
                          <th className="text-left px-2.5 py-1.5 font-semibold">Group</th>
                          <th className="text-right px-2.5 py-1.5 font-semibold">Rows</th>
                          <th className="text-right px-2.5 py-1.5 font-semibold">{pivotAgg}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {pivotRows.map((p) => (
                          <tr key={p.group}>
                            <td className="px-2.5 py-1">{p.group}</td>
                            <td className="px-2.5 py-1 text-right tabular-nums">{p.count}</td>
                            <td className="px-2.5 py-1 text-right font-mono tabular-nums">{p.value.toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Worksheet Tabs Bar */}
          <div className="flex items-center gap-1 px-3 py-1.5 bg-white dark:bg-card border-t border-slate-200 dark:border-line overflow-x-auto">
            {workbook.sheets.map((s) => (
              <button
                key={s.id}
                {...tabMenu(s.id)}
                onClick={() => setWorkbook((prev) => ({ ...prev, activeSheetId: s.id }))}
                onDoubleClick={() => { if (!readOnly) renameSheet(s.id); }}
                className={`px-3 py-1 text-xs rounded-md font-medium whitespace-nowrap ${
                  s.id === activeSheet.id
                    ? 'bg-white dark:bg-paper text-[#0B8CD0] dark:text-[#05E1F7] border border-slate-200 dark:border-line'
                    : 'text-slate-600 dark:text-ink-soft hover:bg-white/60 dark:hover:bg-line-soft'
                }`}
              >
                {s.name}
              </button>
            ))}
            {!readOnly && (
              <>
                <button onClick={addSheet} className="p-1.5 rounded hover:bg-white/60 dark:hover:bg-line-soft" title="Add Worksheet"><Plus className="w-3.5 h-3.5" /></button>
                <button onClick={deleteActiveSheet} className="p-1.5 rounded hover:bg-rose-100 text-slate-500 hover:text-rose-700" title="Delete Active Worksheet"><Trash2 className="w-3.5 h-3.5" /></button>
              </>
            )}
            <div className="ml-auto flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-ink-soft whitespace-nowrap pl-3">
              <span>{selectedRef}</span>
              <span className="hidden md:inline">· {printSetup.paperSize} {pageDims.widthMm}×{pageDims.heightMm} mm ({printSetup.orientation})</span>
              <button onClick={() => setGridZoom((z) => Math.max(70, z - 10))} title="Zoom Out" className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-line-soft"><ZoomOut className="w-3.5 h-3.5" /></button>
              <span className="tabular-nums w-9 text-center">{gridZoom}%</span>
              <button onClick={() => setGridZoom((z) => Math.min(150, z + 10))} title="Zoom In" className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-line-soft"><ZoomIn className="w-3.5 h-3.5" /></button>
            </div>
          </div>
        </div>

        
      </div>

      {/* Functions Compatibility Modal */}
      {showFunctions && (
        <Modal title="Formula Compatibility Matrix (CORTEXA Sheet Engine)" onClose={() => setShowFunctions(false)}>
          <input
            value={funcSearch}
            onChange={(e) => setFuncSearch(e.target.value)}
            placeholder="Filter functions (e.g. VLOOKUP, SUMIF, PMT)..."
            className="w-full mb-3 px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
          />
          <div className="max-h-80 overflow-y-auto border border-slate-200 dark:border-line rounded">
            <table className="w-full text-xs">
              <thead className="bg-white dark:bg-card sticky top-0">
                <tr>
                  <th className="text-left px-3 py-2">Function</th>
                  <th className="text-left px-3 py-2">Category</th>
                  <th className="text-left px-3 py-2">Status</th>
                  <th className="text-left px-3 py-2">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {FORMULA_COMPATIBILITY_MATRIX.filter(
                  (f) => f.name.toLowerCase().includes(funcSearch.toLowerCase()) || f.category.toLowerCase().includes(funcSearch.toLowerCase()),
                ).map((f) => (
                  <tr key={f.name}>
                    <td className="px-3 py-2 font-mono font-semibold text-[#170F42] dark:text-ink">{f.name}</td>
                    <td className="px-3 py-2 text-slate-500">{f.category}</td>
                    <td className={`px-3 py-2 font-medium ${f.status === 'Implemented' ? 'text-emerald-700 dark:text-emerald-400' : f.status === 'Partial' ? 'text-amber-700' : 'text-rose-700'}`}>{f.status}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-ink-soft">{f.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Modal>
      )}

      {/* Named Ranges Modal */}
      {showNamedRanges && (
        <Modal title="Named Ranges" onClose={() => setShowNamedRanges(false)}>
          <div className="flex gap-2 mb-3">
            <input value={newRangeName} onChange={(e) => setNewRangeName(e.target.value)} placeholder="Name (e.g. Q1Total)" className="flex-1 px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-line bg-white dark:bg-card" />
            <input value={newRangeRef} onChange={(e) => setNewRangeRef(e.target.value)} placeholder="Sheet1!C2:C7" className="w-40 px-2 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-line bg-white dark:bg-card" />
            <button
              onClick={() => {
                if (!newRangeName.trim()) return;
                mutateWorkbook((prev) => ({ ...prev, namedRanges: { ...prev.namedRanges, [newRangeName.trim()]: newRangeRef.trim() } }));
                setNewRangeName('');
              }}
              className="px-3 py-1.5 text-xs font-semibold rounded bg-[#0B8CD0] text-white"
            >
              Add
            </button>
          </div>
          <div className="space-y-1.5 text-xs">
            {Object.entries(workbook.namedRanges).map(([name, ref]) => (
              <div key={name} className="flex items-center justify-between px-3 py-2 rounded border border-slate-200 dark:border-line">
                <span className="font-mono font-semibold">{name}</span>
                <span className="font-mono text-slate-500">{ref}</span>
              </div>
            ))}
          </div>
        </Modal>
      )}

      {/* Conditional Formatting Modal */}
      {showConditional && (
        <Modal title="Conditional Formatting Rules" onClose={() => setShowConditional(false)}>
          <div className="grid grid-cols-3 gap-2 mb-3 text-xs">
            <input value={condRange} onChange={(e) => setCondRange(e.target.value)} placeholder="Range E2:E10" className="px-2 py-1.5 font-mono rounded border border-slate-300 dark:border-line bg-white dark:bg-card" />
            <select value={condOp} onChange={(e) => setCondOp(e.target.value as typeof condOp)} className="px-2 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card">
              <option value="lt">Less than</option>
              <option value="gt">Greater than</option>
              <option value="eq">Equal to</option>
              <option value="contains">Contains</option>
            </select>
            <input value={condVal} onChange={(e) => setCondVal(e.target.value)} placeholder="Value" className="px-2 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card" />
          </div>
          <button
            onClick={() => {
              mutateWorkbook((prev) => ({
                ...prev,
                sheets: prev.sheets.map((s) =>
                  s.id === activeSheet.id
                    ? {
                        ...s,
                        conditionalRules: [
                          ...s.conditionalRules,
                          { id: `cr-${Date.now()}`, range: condRange, operator: condOp, value: condVal, bgColor: '#FEE2E2', textColor: '#991B1B' },
                        ],
                      }
                    : s,
                ),
              }));
              onToast(`Added conditional rule on ${condRange}.`);
            }}
            className="mb-3 px-3 py-1.5 text-xs font-semibold rounded bg-[#0B8CD0] text-white"
          >
            Add Highlight Rule
          </button>
          <div className="space-y-1.5 text-xs">
            {activeSheet.conditionalRules.map((cr) => (
              <div key={cr.id} className="flex items-center justify-between px-3 py-2 rounded border border-slate-200 dark:border-line">
                <span className="font-mono">{cr.range} {cr.operator} {cr.value}</span>
                <button
                  onClick={() =>
                    mutateWorkbook((prev) => ({
                      ...prev,
                      sheets: prev.sheets.map((s) =>
                        s.id === activeSheet.id ? { ...s, conditionalRules: s.conditionalRules.filter((x) => x.id !== cr.id) } : s,
                      ),
                    }))
                  }
                  className="text-rose-600 hover:underline"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </Modal>
      )}

      {/* Print & Page Setup Modal */}
      {showPrintSetup && (() => {
        const dims = resolvePaperDimensions(printSetup.paperSize, printSetup.orientation);
        return (
          <Modal title="Print & Page Setup (PDF Export)" onClose={() => setShowPrintSetup(false)}>
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-ink-soft">Paper Size</span>
                  <select
                    value={printSetup.paperSize}
                    onChange={(e) => updatePrintSetup({ paperSize: e.target.value as PaperSizeId })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                  >
                    {PAPER_SIZE_LIST.map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-ink-soft">Orientation</span>
                  <select
                    value={printSetup.orientation}
                    onChange={(e) => updatePrintSetup({ orientation: e.target.value as 'portrait' | 'landscape' })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                  >
                    <option value="landscape">Landscape (Recommended for Tables)</option>
                    <option value="portrait">Portrait</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-ink-soft">Margins</span>
                  <select
                    value={printSetup.margins}
                    onChange={(e) => updatePrintSetup({ margins: e.target.value as MarginPresetId })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                  >
                    {Object.entries(MARGIN_PRESETS_MM).map(([id, m]) => (
                      <option key={id} value={id}>{m.label}</option>
                    ))}
                  </select>
                </label>

                <div className="flex flex-col justify-end pb-1 text-[11px] font-mono text-slate-500 dark:text-ink-soft">
                  Dimensions: {dims.widthMm} × {dims.heightMm} mm · {dims.widthIn} × {dims.heightIn} in
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-ink-soft">Header Text</span>
                  <input
                    value={printSetup.headerText || ''}
                    onChange={(e) => updatePrintSetup({ headerText: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-ink-soft">Footer Text</span>
                  <input
                    value={printSetup.footerText || ''}
                    onChange={(e) => updatePrintSetup({ footerText: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printSetup.showGridlines}
                    onChange={(e) => updatePrintSetup({ showGridlines: e.target.checked })}
                  />
                  <span>Show gridlines in PDF</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printSetup.fitToWidth}
                    onChange={(e) => updatePrintSetup({ fitToWidth: e.target.checked })}
                  />
                  <span>Fit columns to page width</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-line">
                <button
                  type="button"
                  onClick={() => {
                    setShowPrintSetup(false);
                    void handleExportPdf(false);
                  }}
                  className="px-3 py-1.5 rounded bg-[#0B8CD0] text-white font-semibold"
                >
                  Export PDF Now
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintSetup(false)}
                  className="px-3 py-1.5 rounded border border-slate-300 dark:border-line font-medium"
                >
                  Done
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}

      {/* Data Validation Modal */}
      {showValidationModal && (
        <Modal title="Data Validation Rules" onClose={() => setShowValidationModal(false)}>
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="font-medium text-slate-600 dark:text-ink-soft">Cell Range</span>
                <input
                  value={valRange}
                  onChange={(e) => setValRange(e.target.value)}
                  placeholder="e.g. A2:A10"
                  className="w-full px-2.5 py-1.5 font-mono rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-600 dark:text-ink-soft">Validation Type</span>
                <select
                  value={valType}
                  onChange={(e) => setValType(e.target.value as 'dropdown' | 'number_range')}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                >
                  <option value="dropdown">Dropdown List</option>
                  <option value="number_range">Numeric Min / Max</option>
                </select>
              </label>
            </div>
            {valType === 'dropdown' ? (
              <label className="block space-y-1">
                <span className="font-medium text-slate-600 dark:text-ink-soft">Allowed Options (comma-separated)</span>
                <input
                  value={valOptions}
                  onChange={(e) => setValOptions(e.target.value)}
                  placeholder="Approved, Pending, Returned"
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                />
              </label>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-ink-soft">Minimum Value</span>
                  <input
                    type="number"
                    value={valMin}
                    onChange={(e) => setValMin(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-ink-soft">Maximum Value</span>
                  <input
                    type="number"
                    value={valMax}
                    onChange={(e) => setValMax(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                  />
                </label>
              </div>
            )}
            <button onClick={handleAddValidationRule} className="px-3 py-1.5 rounded bg-[#0B8CD0] text-white font-semibold">
              Add Validation Rule
            </button>
            <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-line">
              {activeSheet.validations.length === 0 && <p className="text-slate-500">No active validation rules on this worksheet.</p>}
              {activeSheet.validations.map((v) => (
                <div key={v.id} className="flex items-center justify-between px-3 py-2 rounded border border-slate-200 dark:border-line">
                  <span className="font-mono">
                    {v.cellRef} · {v.type === 'dropdown' ? `List: ${(v.options || []).join(', ')}` : `Range: ${v.min ?? '-∞'} to ${v.max ?? '∞'}`}
                  </span>
                  <button
                    onClick={() =>
                      mutateWorkbook((prev) => ({
                        ...prev,
                        sheets: prev.sheets.map((s) =>
                          s.id === activeSheet.id ? { ...s, validations: s.validations.filter((x) => x.id !== v.id) } : s,
                        ),
                      }))
                    }
                    className="text-rose-600 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        </Modal>
      )}

      <OcrCaptureModal
        open={showOcrModal}
        mode="sheet"
        onClose={() => setShowOcrModal(false)}
        onToast={onToast}
        onInsertSheetWorkbook={(ocrWb, res) => {
          const importedSheet = {
            ...ocrWb.sheets[0],
            id: `sheet-ocr-${Date.now().toString(36)}`,
            name: `OCR ${workbook.sheets.length + 1}`,
          };
          mutateWorkbook((prev) => ({
            ...prev,
            sheets: [...prev.sheets, importedSheet],
            activeSheetId: importedSheet.id,
          }));
          onToast(`Added OCR worksheet (${res.financial.currencyCode} ${res.financial.total.toFixed(2)}).`);
        }}
      />
      <SaveAsModal
        open={showSaveAs}
        actor={actor}
        org={org}
        doc={{ ...doc, title }}
        liveBodyContent={JSON.stringify(workbook)}
        onClose={() => setShowSaveAs(false)}
        onCloned={(created) => onDocCreated(created, true)}
        onToast={onToast}
      />

      
    </div>
  );
}

function tokenLabel(name: string): string {
  return name.split('/')[0].trim();
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
      <div className="max-w-2xl w-full bg-white dark:bg-card rounded-lg border border-slate-200 dark:border-line p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-[#170F42] dark:text-ink">{title}</h3>
          <button onClick={onClose}><X className="w-4 h-4 text-slate-400" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
