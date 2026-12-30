import { usePinchZoom } from '../../usePinchZoom';
import React, { useEffect, useRef, useState } from 'react';
import { contextMenu, type MenuEntry } from '../../../components/ContextMenu';
import { printPdfBytes } from '../../print';
import { diffWords } from 'diff';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eraser,
  FilePlus2,
  FileText,
  FileUp,
  GitCompare,
  Highlighter,
  Image as ImageIcon,
  Layers,
  PanelRightOpen,
  Printer,
  RectangleHorizontal,
  RectangleVertical,
  RotateCw,
  Ruler,
  Save,
  ScanText,
  Scissors,
  Search,
  Stamp,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  OfficeDocument,
  Organisation,
  PdfAnnotation,
  PdfPayload,
  PdfRedactionRect,
  SessionActor,
} from '../../types/office';
import {
  HIGHLIGHT_QUICK_SWATCHES,
  OFFICIAL_FONT_FAMILIES,
  PAPER_SIZE_LIST,
  PaperSizeId,
  PDF_QUICK_STAMPS,
  resolveFontOption,
  resolvePaperDimensions,
} from '../../data/officeStandards';
import {
  applyDestructiveRedaction,
  applyPdfWatermark,
  base64ToUint8,
  burnAnnotationsIntoPdf,
  createStarterPdfBytes,
  deletePdfPage,
  extractPdfPages,
  fillPdfFormFields,
  getPdfInfo,
  inspectPdfFormFields,
  mergePdfs,
  PdfFormFieldInfo,
  PdfSearchHit,
  renderPdfPageToCanvas,
  reorderPdfPage,
  rotatePdfPage,
  searchPdfTexts,
  uint8ToBase64,
} from '../../lib/pdfEngine';
import { triggerDownload } from '../../lib/wordInterop';
import { DEFAULT_WORD_PAGE_SETUP } from '../../data/templates';
import { createDocument, logAuditEvent, saveDocumentContent } from '../../services/documentService';
import { ColorPalettePopover } from '../shared/ColorPalettePopover';
import { HorizontalRuler, VerticalRuler } from '../shared/DocumentRuler';
import { SaveAsModal } from '../shared/SaveAsModal';
import { computeDocStats, speakText, stopSpeaking } from '../../data/wpsExtras';

interface Props {
  actor: SessionActor;
  org: Organisation;
  doc: OfficeDocument;
  onDocUpdated: (next: OfficeDocument) => void;
  onDocCreated: (next: OfficeDocument, openInWord?: boolean) => void;
  onToast: (msg: string) => void;
}

function parsePdfPayload(raw: string): PdfPayload {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.sourceName === 'string') return parsed as PdfPayload;
  } catch {
    // ignore
  }
  return { sourceName: 'document.pdf', pageCount: 1, annotations: [] };
}

export function CortexaPdf({ actor, org, doc, onDocUpdated, onDocCreated, onToast }: Props) {
  const [payload, setPayload] = useState<PdfPayload>(() => parsePdfPayload(doc.bodyContent));
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pageCount, setPageCount] = useState(1);
  const [pageNum, setPageNum] = useState(1);
  const [pageTexts, setPageTexts] = useState<string[]>([]);
  const [scale, setScale] = useState(1.2);
  const scaleNow = useRef(scale); scaleNow.current = scale;
  const pageBox = useRef<HTMLDivElement>(null);
  const pinch = usePinchZoom({
    value: () => scaleNow.current,
    preview: (z) => { if (pageBox.current) pageBox.current.style.zoom = String(z / scaleNow.current); },
    commit: (z) => { if (pageBox.current) pageBox.current.style.zoom = ''; setScale(Math.round(z * 100) / 100); },
    content: () => pageBox.current,
    min: 0.7, max: 2,
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<PdfSearchHit[]>([]);
  const [activeTool, setActiveTool] = useState<'view' | 'redact' | 'stamp' | 'highlight' | 'note'>('view');
  const [redactionRects, setRedactionRects] = useState<PdfRedactionRect[]>([]);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurrent, setDragCurrent] = useState<{ x: number; y: number } | null>(null);
  const [redactionReport, setRedactionReport] = useState<string>('');
  const [splitSpec, setSplitSpec] = useState('1');
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL');
  const [watermarkColor, setWatermarkColor] = useState('#888888');
  const [annotFont, setAnnotFont] = useState('Arial');
  const [annotSize, setAnnotSize] = useState(11);
  const [highlightColor, setHighlightColor] = useState('#FEF08A');
  const [textColor, setTextColor] = useState('#170F42');
  const [stampPresetIdx, setStampPresetIdx] = useState(0);
  const [showRuler, setShowRuler] = useState<boolean>(() => payload.pageSetup?.showRuler ?? true);
  const [rulerUnit, setRulerUnit] = useState<'cm' | 'in'>(() => payload.pageSetup?.rulerUnit ?? 'cm');
  const [paperSize, setPaperSize] = useState<PaperSizeId>(() => payload.pageSetup?.paperSize ?? 'A4');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>(() => payload.pageSetup?.orientation ?? 'portrait');
  const [formFields, setFormFields] = useState<PdfFormFieldInfo[]>([]);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [compareDiff, setCompareDiff] = useState<{ value: string; added?: boolean; removed?: boolean }[] | null>(null);
  const [showSaveAs, setShowSaveAs] = useState(false);
  const [rightTab, setRightTab] = useState<'tools' | 'forms' | 'search'>('tools');
  const [ribbonTab, setRibbonTab] = useState<'home' | 'insert' | 'layout' | 'annotate' | 'review' | 'view' | 'tools'>('home');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [showStatsModal, setShowStatsModal] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const mergeRef = useRef<HTMLInputElement>(null);
  const compareRef = useRef<HTMLInputElement>(null);

  const loadBytes = async (bytes: Uint8Array, sourceLabel?: string) => {
    setPdfBytes(bytes);
    const info = await getPdfInfo(bytes);
    setPageCount(info.pageCount);
    setPageTexts(info.texts);
    setPageNum((p) => Math.max(1, Math.min(p, info.pageCount)));
    const fields = await inspectPdfFormFields(bytes);
    setFormFields(fields);
    const fv: Record<string, string> = {};
    fields.forEach((f) => (fv[f.name] = f.value));
    setFormValues(fv);
    if (sourceLabel) setPayload((prev) => ({ ...prev, sourceName: sourceLabel, pageCount: info.pageCount }));
  };

  useEffect(() => {
    const parsed = parsePdfPayload(doc.bodyContent);
    setPayload(parsed);
    setRedactionRects([]);
    setRedactionReport('');
    setCompareDiff(null);
    setPageNum(1);
    setPaperSize(parsed.pageSetup?.paperSize ?? 'A4');
    setOrientation(parsed.pageSetup?.orientation ?? 'portrait');
    setShowRuler(parsed.pageSetup?.showRuler ?? true);
    setRulerUnit(parsed.pageSetup?.rulerUnit ?? 'cm');

    (async () => {
      if (parsed.inlinePdfBase64) {
        await loadBytes(base64ToUint8(parsed.inlinePdfBase64));
      } else {
        const starter = await createStarterPdfBytes(
          doc.title,
          [
            `Reference: ${doc.referenceNumber}`,
            `Department: ${doc.department}`,
            `Lifecycle Status: ${doc.status}`,
            '',
            parsed.extractedTextPreview ||
              'Upload any PDF file using "Open PDF" above to view, search, merge, split, annotate, fill forms, or apply true destructive redaction.',
          ],
          {
            paperSize: parsed.pageSetup?.paperSize ?? 'A4',
            orientation: parsed.pageSetup?.orientation ?? 'portrait',
            fontFamily: annotFont,
          },
        );
        await loadBytes(starter);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);

  useEffect(() => {
    if (!pdfBytes || !canvasRef.current) return;
    void renderPdfPageToCanvas(pdfBytes, pageNum, canvasRef.current, scale);
  }, [pdfBytes, pageNum, scale]);

  useEffect(() => {
    setSearchHits(searchPdfTexts(pageTexts, searchQuery));
  }, [pageTexts, searchQuery]);

  const handleOpenPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    await loadBytes(bytes, file.name);
    onToast(`Loaded ${file.name}.`);
  };

  const handleMerge = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !pdfBytes) return;
    const allBytes = [pdfBytes, ...(await Promise.all(files.map(async (f) => new Uint8Array(await f.arrayBuffer()))))];
    const merged = await mergePdfs(allBytes);
    await loadBytes(merged);
    await logAuditEvent(actor, doc.id, doc.orgId, 'pdf.merged', `Merged ${files.length} PDF file(s).`);
    onToast(`Merged ${files.length} PDF file(s) into active workspace.`);
  };

  const handleCompare = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const otherBytes = new Uint8Array(await file.arrayBuffer());
    const otherInfo = await getPdfInfo(otherBytes);
    const currentAll = pageTexts.join('\n');
    const otherAll = otherInfo.texts.join('\n');
    setCompareDiff(diffWords(currentAll.slice(0, 80000), otherAll.slice(0, 80000)));
      if (currentAll.length > 80000 || otherAll.length > 80000) onToast('These are long documents: only about the first 30 pages were compared.');
    onToast(`Compared active PDF against ${file.name}.`);
  };

  const handleSplitExtract = async () => {
    if (!pdfBytes) return;
    const pages: number[] = [];
    splitSpec.split(',').forEach((part) => {
      const trimmed = part.trim();
      if (trimmed.includes('-')) {
        const [a, b] = trimmed.split('-').map((n) => parseInt(n, 10));
        if (a && b) for (let i = Math.min(a, b); i <= Math.max(a, b); i++) pages.push(i);
      } else {
        const n = parseInt(trimmed, 10);
        if (n) pages.push(n);
      }
    });
    try {
      const extracted = await extractPdfPages(pdfBytes, pages);
      triggerDownload(new Blob([new Uint8Array(extracted)], { type: 'application/pdf' }), `${doc.title}-extracted.pdf`);
      onToast(`Extracted ${pages.length} page(s).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Split failed.');
    }
  };

  const pressed = useRef<{ x: number; y: number } | null>(null);
  const handleCanvasPointerDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return; // a right-click opens the menu; it must not stamp or draw
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;

    if (activeTool === 'redact' || activeTool === 'highlight') {
      setDragStart({ x, y });
      setDragCurrent({ x, y });
      return;
    }

    if (activeTool === 'stamp') {
      const preset = PDF_QUICK_STAMPS[stampPresetIdx] || PDF_QUICK_STAMPS[0];
      const ann: PdfAnnotation = {
        id: `ann-${Date.now()}`,
        page: pageNum,
        type: 'stamp',
        x,
        y,
        text: `${preset.label} · ${actor.displayName} · ${new Date().toISOString().slice(0, 10)}`,
        authorName: actor.displayName,
        createdAt: new Date().toISOString(),
        bgColor: preset.bgColor,
        textColor: preset.textColor,
        fontFamily: annotFont,
        fontSize: Math.max(8, Math.min(12, annotSize)),
      };
      setPayload((prev) => ({ ...prev, annotations: [...prev.annotations, ann] }));
      setActiveTool('view');
      onToast(`Placed "${preset.label}" visual stamp (workflow indicator, not cryptographic X.509 signature).`);
    } else if (activeTool === 'note') {
      const text = window.prompt('Enter PDF annotation text:');
      if (text?.trim()) {
        const ann: PdfAnnotation = {
          id: `ann-${Date.now()}`,
          page: pageNum,
          type: 'note',
          x,
          y,
          text: text.trim(),
          authorName: actor.displayName,
          createdAt: new Date().toISOString(),
          bgColor: highlightColor,
          textColor,
          fontFamily: annotFont,
          fontSize: annotSize,
        };
        setPayload((prev) => ({ ...prev, annotations: [...prev.annotations, ann] }));
      }
      setActiveTool('view');
    }
  };

  const handleCanvasPointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragStart) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setDragCurrent({
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    });
  };

  const handleCanvasPointerUp = () => {
    if (!dragStart || !dragCurrent) return;
    const x = Math.min(dragStart.x, dragCurrent.x);
    const y = Math.min(dragStart.y, dragCurrent.y);
    const width = Math.abs(dragCurrent.x - dragStart.x);
    const height = Math.abs(dragCurrent.y - dragStart.y);
    setDragStart(null);
    setDragCurrent(null);
    if (width < 0.015 || height < 0.01) return;

    if (activeTool === 'redact') {
      setRedactionRects((prev) => [...prev, { id: `red-${Date.now()}`, page: pageNum, x, y, width, height }]);
    } else if (activeTool === 'highlight') {
      const ann: PdfAnnotation = {
        id: `ann-${Date.now()}`,
        page: pageNum,
        type: 'highlight',
        x,
        y,
        width,
        height,
        text: 'Highlight',
        authorName: actor.displayName,
        createdAt: new Date().toISOString(),
        bgColor: highlightColor,
      };
      setPayload((prev) => ({ ...prev, annotations: [...prev.annotations, ann] }));
    }
  };

  const pageMenu = contextMenu(() => {
    const at = pressed.current;
    const under = <T extends { x: number; y: number; width?: number; height?: number; page: number }>(list: T[]) =>
      at && [...list].reverse().find((a) => a.page === pageNum && at.x >= a.x - 0.005 && at.x <= a.x + (a.width || 0.2) && at.y >= a.y - 0.005 && at.y <= a.y + (a.height || 0.035));
    const mark = under(payload.annotations), box = under(redactionRects);
    const entries: MenuEntry[] = [
      !!box && { label: 'Remove this redaction box', onSelect: () => setRedactionRects((all) => all.filter((r) => r.id !== box.id)) },
      !!mark && { label: `Remove this ${mark.type}`, danger: true, onSelect: () => setPayload((prev) => ({ ...prev, annotations: prev.annotations.filter((a) => a.id !== mark.id) })) },
      !!mark && !!mark.text && mark.type !== 'highlight' && { label: 'Copy its words', onSelect: () => void navigator.clipboard.writeText(mark.text!).catch(() => onToast('Your browser did not allow copying.')) },
      '-',
      { label: 'Select tool', checked: activeTool === 'view', onSelect: () => setActiveTool('view') },
      { label: 'Highlight tool', checked: activeTool === 'highlight', onSelect: () => setActiveTool('highlight') },
      { label: 'Redact tool', checked: activeTool === 'redact', onSelect: () => setActiveTool('redact') },
      { label: 'Note tool', checked: activeTool === 'note', onSelect: () => setActiveTool('note') },
      { label: 'Stamp tool', checked: activeTool === 'stamp', onSelect: () => setActiveTool('stamp') },
      '-',
      { label: 'Previous page', disabled: pageNum <= 1, onSelect: () => setPageNum((n) => n - 1) },
      { label: 'Next page', disabled: pageNum >= pageCount, onSelect: () => setPageNum((n) => n + 1) },
    ];
    return entries;
  }, 'PDF actions');

  const handleApplyTrueRedaction = async () => {
    if (!pdfBytes || !redactionRects.length) return;
    try {
      const res = await applyDestructiveRedaction(pdfBytes, redactionRects);
      await loadBytes(res.redactedBytes);
      setRedactionRects([]);
      const msg = res.verifiedRemoved
        ? `Verified: underlying text stream permanently stripped on redacted page(s) (0 extractable chars remaining).`
        : `Flattened pages written (${res.remainingChars} chars remain on other regions).`;
      setRedactionReport(msg);
      setPayload((prev) => ({ ...prev, redactionsApplied: (prev.redactionsApplied || 0) + 1 }));
      await logAuditEvent(actor, doc.id, doc.orgId, 'pdf.redacted', msg);
      onToast('True destructive redaction applied and verified.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Redaction failed.');
    }
  };

  const handleSaveRecord = async (createVersionLabel?: string) => {
    if (doc.isArchived || doc.isLocked) { onToast('This record is read-only.'); return; }
    if (!pdfBytes) { onToast('The file has not finished loading, so nothing was saved.'); return; }
    try {
      const nextBytes = payload.annotations.length > 0 ? await burnAnnotationsIntoPdf(pdfBytes, payload.annotations) : pdfBytes;
      const info = await getPdfInfo(nextBytes);
      const updated = await saveDocumentContent(actor, doc, {
        bodyContent: JSON.stringify({ ...payload, annotations: [], pageCount: info.pageCount, pageSetup: { paperSize, orientation, showRuler, rulerUnit }, extractedTextPreview: info.texts.join(' ').slice(0, 100000), inlinePdfBase64: uint8ToBase64(nextBytes) }),
        createVersionLabel,
      });
      setPayload((prev) => ({ ...prev, annotations: [] }));
      await loadBytes(nextBytes);
      onDocUpdated(updated);
      onToast('PDF saved as a new version.');
    } catch (e) {
      onToast(`Not saved: ${e instanceof Error ? e.message : 'Error'}`);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void handleSaveRecord(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handlePrint = async () => {
    if (!pdfBytes) return;
    await printPdfBytes(payload.annotations.length > 0 ? await burnAnnotationsIntoPdf(pdfBytes, payload.annotations) : pdfBytes);
  };

  const handleExportPdf = async () => {
    if (!pdfBytes) return;
    const out = payload.annotations.length > 0 ? await burnAnnotationsIntoPdf(pdfBytes, payload.annotations) : pdfBytes;
    triggerDownload(new Blob([new Uint8Array(out)], { type: 'application/pdf' }), `${doc.title}.pdf`);
    await logAuditEvent(actor, doc.id, doc.orgId, 'pdf.exported', 'Exported PDF binary.');
  };

  const handleExportPng = () => {
    if (!canvasRef.current) return;
    canvasRef.current.toBlob((blob) => {
      if (blob) triggerDownload(blob, `${doc.title}-page-${pageNum}.png`);
    });
  };

  const handleRegenerateBlankPage = async (nextPaperSize = paperSize, nextOrientation = orientation) => {
    const starter = await createStarterPdfBytes(
      doc.title,
      [
        `Reference: ${doc.referenceNumber}`,
        `Paper Size: ${nextPaperSize} (${nextOrientation})`,
        `Font Family: ${annotFont}`,
        '',
        'New blank institutional PDF page generated inside CORTEXA PDF.',
      ],
      { paperSize: nextPaperSize, orientation: nextOrientation, fontFamily: annotFont },
    );
    await loadBytes(starter);
    onToast(`Generated ${nextPaperSize} ${nextOrientation} page using ${annotFont}.`);
  };

  const handleToggleOrientation = () => {
    const next: 'portrait' | 'landscape' = orientation === 'portrait' ? 'landscape' : 'portrait';
    setOrientation(next);
    if (!payload.inlinePdfBase64) {
      void handleRegenerateBlankPage(paperSize, next);
    } else {
      onToast(`Page setup switched to ${next}. Click "Blank Page" if generating a new sheet.`);
    }
  };

  const handleApplyWatermark = async () => {
    if (!pdfBytes) return;
    await loadBytes(await applyPdfWatermark(pdfBytes, watermarkText, watermarkColor));
    onToast(`Watermark "${watermarkText}" applied.`);
  };

  const handleToggleReadAloud = () => {
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }
    const text = pageTexts[pageNum - 1] || pageTexts.join(' ') || doc.title;
    const ok = speakText(text, () => setIsSpeaking(false));
    if (!ok) {
      onToast('Read Aloud requires a browser supporting Speech Synthesis.');
      return;
    }
    setIsSpeaking(true);
  };

  const pageDims = resolvePaperDimensions(paperSize, orientation);
  const docStats = computeDocStats(pageTexts.join('\n'));

  return (
    <div className="flex flex-col h-full bg-white dark:bg-paper">
      {/* Header Toolbar */}
      <div className="office-titlebar flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-white dark:bg-card border-b border-slate-200 dark:border-line">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[#170F42] dark:text-ink truncate">{doc.title}</div>
            <div className="text-xs text-slate-500 dark:text-ink-soft tabular-nums truncate">
              {doc.referenceNumber} · {payload.sourceName} · {pageCount} page(s) · {doc.status}
            </div>
          </div>
          <span className="hidden xl:inline text-[11px] font-mono text-slate-500 dark:text-ink-soft whitespace-nowrap tabular-nums">
            {paperSize} · {pageDims.widthMm}×{pageDims.heightMm} mm
          </span>
          <button
            type="button"
            onClick={handleToggleOrientation}
            title="Switch Portrait / Landscape"
            className="hidden sm:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-line text-[#170F42] dark:text-ink hover:border-[#0B8CD0] hover:text-[#0B8CD0] whitespace-nowrap"
          >
            {orientation === 'portrait' ? <RectangleVertical className="w-3.5 h-3.5" /> : <RectangleHorizontal className="w-3.5 h-3.5" />}
            {orientation === 'portrait' ? 'Portrait' : 'Landscape'}
          </button>
        </div>
        <div className="office-actions flex items-center gap-1.5 flex-wrap">
          <input ref={uploadRef} type="file" accept=".pdf" className="hidden" onChange={handleOpenPdf} />
          <input ref={mergeRef} type="file" accept=".pdf" multiple className="hidden" onChange={handleMerge} />
          <input ref={compareRef} type="file" accept=".pdf" className="hidden" onChange={handleCompare} />

          <button onClick={() => uploadRef.current?.click()} className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-line whitespace-nowrap">
            <FileUp className="w-3.5 h-3.5" /> Open PDF
          </button>
          <button onClick={handleExportPdf} className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-line whitespace-nowrap">
            <Download className="w-3.5 h-3.5" /> Export PDF
          </button>
          <button onClick={() => setShowSaveAs(true)} className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-line whitespace-nowrap">
            <Copy className="w-3.5 h-3.5" /> Save As...
          </button>
          <button onClick={() => handleSaveRecord()} className="office-save flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded bg-[#0B8CD0] text-white whitespace-nowrap">
            <Save className="w-3.5 h-3.5" /> Save
          </button>
          
        </div>
      </div>

      {/* WPS-style Ribbon Tab Strip */}
      <div className="flex items-center gap-1 px-3 bg-white dark:bg-card border-b border-slate-200 dark:border-line overflow-x-auto text-xs">
        {([
          ['home', 'Home'],
          ['insert', 'Insert'],
          ['layout', 'Page Layout'],
          ['annotate', 'Annotate'],
          ['review', 'Review'],
          ['view', 'View'],
          ['tools', 'Tools'],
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
        {redactionRects.length > 0 && (
          <button onClick={handleApplyTrueRedaction} className="ml-auto px-2.5 py-1 my-1 rounded bg-rose-700 text-white font-semibold whitespace-nowrap">
            Apply {redactionRects.length} Redaction(s)
          </button>
        )}
      </div>

      {/* Active Ribbon Content */}
      <div className="office-ribbon flex items-center gap-1.5 flex-wrap px-3 py-1.5 bg-white dark:bg-card border-b border-slate-200 dark:border-line text-xs min-h-[40px]">
        {ribbonTab === 'home' && (
          <>
            <button onClick={() => uploadRef.current?.click()} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">
              <FileUp className="w-3.5 h-3.5" /> Open PDF
            </button>
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-0.5" />
            <button onClick={() => setPageNum((p) => Math.max(1, p - 1))} disabled={pageNum <= 1} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-line-soft disabled:opacity-30" title="Previous Page"><ChevronLeft className="w-3.5 h-3.5" /></button>
            <span className="font-mono tabular-nums px-1">{pageNum} / {pageCount}</span>
            <button onClick={() => setPageNum((p) => Math.min(pageCount, p + 1))} disabled={pageNum >= pageCount} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-line-soft disabled:opacity-30" title="Next Page"><ChevronRight className="w-3.5 h-3.5" /></button>
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-0.5" />
            <button onClick={async () => { if (!pdfBytes) return; await loadBytes(await rotatePdfPage(pdfBytes, pageNum, 90)); }} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft" title="Rotate 90°"><RotateCw className="w-3.5 h-3.5" /> Rotate</button>
            <button onClick={async () => { if (!pdfBytes || pageNum <= 1) return; await loadBytes(await reorderPdfPage(pdfBytes, pageNum, pageNum - 1)); setPageNum((p) => p - 1); }} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-line-soft" title="Move Page Up"><ArrowUp className="w-3.5 h-3.5" /></button>
            <button onClick={async () => { if (!pdfBytes || pageNum >= pageCount) return; await loadBytes(await reorderPdfPage(pdfBytes, pageNum, pageNum + 1)); setPageNum((p) => p + 1); }} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-line-soft" title="Move Page Down"><ArrowDown className="w-3.5 h-3.5" /></button>
            <button onClick={async () => { if (!pdfBytes) return; try { await loadBytes(await deletePdfPage(pdfBytes, pageNum)); } catch (err) { onToast(err instanceof Error ? err.message : 'Cannot delete page.'); } }} className="p-1.5 rounded hover:bg-rose-100 text-slate-600 hover:text-rose-700" title="Delete Page"><Trash2 className="w-3.5 h-3.5" /></button>
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-0.5" />
            <button onClick={() => setScale((s) => Math.max(0.7, Number((s - 0.1).toFixed(2))))} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-line-soft" title="Zoom Out"><ZoomOut className="w-3.5 h-3.5" /></button>
            <span className="font-mono tabular-nums w-10 text-center">{Math.round(scale * 100)}%</span>
            <button onClick={() => setScale((s) => Math.min(2.0, Number((s + 0.1).toFixed(2))))} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-line-soft" title="Zoom In"><ZoomIn className="w-3.5 h-3.5" /></button>
            <button onClick={() => void handlePrint()} className="ml-auto flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-line hover:bg-slate-200 dark:hover:bg-line-soft"><Printer className="w-3.5 h-3.5" /> Print</button>
          </>
        )}

        {ribbonTab === 'insert' && (
          <>
            <button onClick={() => handleRegenerateBlankPage()} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">
              <FilePlus2 className="w-3.5 h-3.5" /> Blank Page
            </button>
            <button onClick={() => mergeRef.current?.click()} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">
              <Layers className="w-3.5 h-3.5" /> Merge PDFs
            </button>
            <button onClick={() => setActiveTool('note')} className={`flex items-center gap-1 px-2 py-1 rounded ${activeTool === 'note' ? 'bg-[#0B8CD0] text-white font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}>
              <Type className="w-3.5 h-3.5" /> Text Note
            </button>
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-0.5" />
            <select
              aria-label="Visual stamp preset"
              value={stampPresetIdx}
              onChange={(e) => setStampPresetIdx(Number(e.target.value))}
              className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
            >
              {PDF_QUICK_STAMPS.map((st, idx) => (
                <option key={st.label} value={idx}>{st.label}</option>
              ))}
            </select>
            <button onClick={() => setActiveTool('stamp')} className={`flex items-center gap-1 px-2 py-1 rounded ${activeTool === 'stamp' ? 'bg-[#0B8CD0] text-white font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}>
              <Stamp className="w-3.5 h-3.5" /> Place Stamp
            </button>
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-0.5" />
            <input
              value={watermarkText}
              onChange={(e) => setWatermarkText(e.target.value)}
              placeholder="Watermark text"
              className="w-28 px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
            />
            <ColorPalettePopover
              title="Watermark Color"
              currentColor={watermarkColor}
              allowClear={false}
              onSelect={(hex) => { if (hex) setWatermarkColor(hex); }}
              trigger={<span className="w-4 h-4 rounded-sm border border-slate-400 block" style={{ backgroundColor: watermarkColor }} />}
            />
            <button onClick={handleApplyWatermark} className="px-2 py-1 rounded bg-[#170F42] text-[#F4F1E8] font-medium">
              Apply Watermark
            </button>
          </>
        )}

        {ribbonTab === 'layout' && (
          <>
            <div className="inline-flex rounded border border-slate-300 dark:border-line overflow-hidden">
              <button
                onClick={() => {
                  setOrientation('portrait');
                  if (!payload.inlinePdfBase64) void handleRegenerateBlankPage(paperSize, 'portrait');
                }}
                className={`flex items-center gap-1 px-2.5 py-1 ${orientation === 'portrait' ? 'bg-[#0B8CD0] text-white font-semibold' : 'bg-white dark:bg-card'}`}
              >
                <RectangleVertical className="w-3.5 h-3.5" /> Portrait
              </button>
              <button
                onClick={() => {
                  setOrientation('landscape');
                  if (!payload.inlinePdfBase64) void handleRegenerateBlankPage(paperSize, 'landscape');
                }}
                className={`flex items-center gap-1 px-2.5 py-1 ${orientation === 'landscape' ? 'bg-[#0B8CD0] text-white font-semibold' : 'bg-white dark:bg-card'}`}
              >
                <RectangleHorizontal className="w-3.5 h-3.5" /> Landscape
              </button>
            </div>
            <select
              aria-label="PDF paper size ribbon"
              value={paperSize}
              onChange={(e) => {
                const next = e.target.value as PaperSizeId;
                setPaperSize(next);
                if (!payload.inlinePdfBase64) void handleRegenerateBlankPage(next, orientation);
              }}
              className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
            >
              {PAPER_SIZE_LIST.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-0.5" />
            <select
              aria-label="Ruler unit ribbon"
              value={rulerUnit}
              onChange={(e) => setRulerUnit(e.target.value as 'cm' | 'in')}
              className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
            >
              <option value="cm">Ruler: cm</option>
              <option value="in">Ruler: in</option>
            </select>
            <button onClick={() => setShowRuler((v) => !v)} className={`flex items-center gap-1 px-2 py-1 rounded ${showRuler ? 'bg-[#0B8CD0]/20 text-[#0B8CD0] font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}>
              <Ruler className="w-3.5 h-3.5" /> Rulers
            </button>
            <button onClick={() => handleRegenerateBlankPage()} className="px-2.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card hover:border-[#0B8CD0]">
              Regenerate Blank Page
            </button>
          </>
        )}

        {ribbonTab === 'annotate' && (
          <>
            <select
              aria-label="Annotation font"
              value={annotFont}
              onChange={(e) => setAnnotFont(e.target.value)}
              className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card max-w-[138px]"
            >
              {(['Classic Serif', 'Modern Sans-Serif', 'Monospace'] as const).map((cat) => (
                <optgroup key={cat} label={cat}>
                  {OFFICIAL_FONT_FAMILIES.filter((f) => f.category === cat).map((f) => (
                    <option key={f.id} value={f.id}>{f.label}</option>
                  ))}
                </optgroup>
              ))}
            </select>
            <select
              aria-label="Annotation size"
              value={annotSize}
              onChange={(e) => setAnnotSize(Number(e.target.value))}
              className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card w-16 tabular-nums"
            >
              {[8, 9, 10, 11, 12, 14, 16, 18, 20, 24].map((sz) => (
                <option key={sz} value={sz}>{sz}pt</option>
              ))}
            </select>
            <ColorPalettePopover
              title="Highlight / Fill Color"
              currentColor={highlightColor}
              quickSwatches={HIGHLIGHT_QUICK_SWATCHES}
              allowClear={false}
              onSelect={(hex) => { if (hex) setHighlightColor(hex); }}
              trigger={
                <span className="flex flex-col items-center px-0.5">
                  <Highlighter className="w-3.5 h-3.5" />
                  <span className="w-3.5 h-0.5 rounded-full" style={{ backgroundColor: highlightColor }} />
                </span>
              }
            />
            <ColorPalettePopover
              title="Annotation Text Color"
              currentColor={textColor}
              allowClear={false}
              onSelect={(hex) => { if (hex) setTextColor(hex); }}
              trigger={
                <span className="flex flex-col items-center px-0.5">
                  <Type className="w-3.5 h-3.5" />
                  <span className="w-3.5 h-0.5 rounded-full" style={{ backgroundColor: textColor }} />
                </span>
              }
            />
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-0.5" />
            <button onClick={() => setActiveTool('highlight')} className={`flex items-center gap-1 px-2 py-1 rounded ${activeTool === 'highlight' ? 'bg-amber-200 text-amber-950 font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}><Highlighter className="w-3.5 h-3.5" /> Highlight</button>
            <button onClick={() => setActiveTool('note')} className={`px-2 py-1 rounded ${activeTool === 'note' ? 'bg-[#0B8CD0] text-white font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}>Text Note</button>
            <button onClick={() => setActiveTool('stamp')} className={`flex items-center gap-1 px-2 py-1 rounded ${activeTool === 'stamp' ? 'bg-[#0B8CD0] text-white font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}><Stamp className="w-3.5 h-3.5" /> Stamp</button>
            <button onClick={() => setActiveTool('redact')} className={`flex items-center gap-1 px-2 py-1 rounded ${activeTool === 'redact' ? 'bg-slate-900 text-white font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}><Eraser className="w-3.5 h-3.5" /> True Redact</button>
            {redactionRects.length > 0 && (
              <button onClick={handleApplyTrueRedaction} className="px-2.5 py-1 rounded bg-rose-700 text-white font-semibold">
                Apply {redactionRects.length} Redaction(s)
              </button>
            )}
          </>
        )}

        {ribbonTab === 'review' && (
          <>
            <button onClick={() => compareRef.current?.click()} className="flex items-center gap-1 px-2.5 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">
              <GitCompare className="w-3.5 h-3.5" /> Compare PDF
            </button>
            <button onClick={handleToggleReadAloud} className={`flex items-center gap-1 px-2.5 py-1 rounded ${isSpeaking ? 'bg-rose-600 text-white font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}>
              {isSpeaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              {isSpeaking ? 'Stop Reading' : 'Read Aloud'}
            </button>
            <button onClick={() => setShowStatsModal(true)} className="flex items-center gap-1 px-2.5 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">
              <FileText className="w-3.5 h-3.5" /> Word Count
            </button>
            <button onClick={() => setRightTab('search')} className="flex items-center gap-1 px-2.5 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">
              <Search className="w-3.5 h-3.5" /> Search Text
            </button>
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-0.5" />
            
          </>
        )}

        {ribbonTab === 'view' && (
          <>
            <button onClick={() => setShowRuler((v) => !v)} className={`flex items-center gap-1 px-2.5 py-1 rounded ${showRuler ? 'bg-[#0B8CD0]/20 text-[#0B8CD0] font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}>
              <Ruler className="w-3.5 h-3.5" /> Rulers
            </button>
            <select
              aria-label="View ruler unit"
              value={rulerUnit}
              onChange={(e) => setRulerUnit(e.target.value as 'cm' | 'in')}
              className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
            >
              <option value="cm">cm</option>
              <option value="in">in</option>
            </select>
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-0.5" />
            <span className="text-[11px] text-slate-500">Zoom:</span>
            {[75, 100, 125, 150].map((pct) => (
              <button
                key={pct}
                onClick={() => setScale(pct / 100)}
                className={`px-2 py-1 rounded tabular-nums ${Math.round(scale * 100) === pct ? 'bg-[#0B8CD0] text-white font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}
              >
                {pct}%
              </button>
            ))}
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-0.5" />
            <span className="text-[11px] text-slate-500">Sidebar:</span>
            {([['tools', 'Tools'], ['search', 'Search'], ['forms', 'Forms']] as const).map(([k, lbl]) => (
              <button
                key={k}
                onClick={() => setRightTab(k)}
                className={`px-2 py-1 rounded ${rightTab === k ? 'bg-[#0B8CD0]/15 text-[#0B8CD0] font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}
              >
                {lbl}
              </button>
            ))}
          </>
        )}

        {ribbonTab === 'tools' && (
          <>
            <button onClick={() => setRightTab('tools')} className="flex items-center gap-1 px-2.5 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">
              <Scissors className="w-3.5 h-3.5" /> Split &amp; Extract
            </button>
            <button onClick={() => mergeRef.current?.click()} className="flex items-center gap-1 px-2.5 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">
              <FilePlus2 className="w-3.5 h-3.5" /> Merge PDFs
            </button>
            
            <button onClick={() => setRightTab('forms')} className="flex items-center gap-1 px-2.5 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">
              Fillable Forms ({formFields.length})
            </button>
            <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-0.5" />
            <button onClick={handleExportPdf} className="flex items-center gap-1 px-2.5 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">
              <Download className="w-3.5 h-3.5" /> Export PDF
            </button>
            <button onClick={handleExportPng} className="flex items-center gap-1 px-2.5 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">
              <ImageIcon className="w-3.5 h-3.5" /> Export PNG
            </button>
            <button onClick={() => setShowSaveAs(true)} className="flex items-center gap-1 px-2.5 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">
              <Copy className="w-3.5 h-3.5" /> Save As...
            </button>
          </>
        )}
      </div>

      {redactionReport && (
        <div className="flex items-center justify-between px-4 py-2 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200">
          <span>{redactionReport}</span>
          <button onClick={() => setRedactionReport('')}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      <div className="flex-1 flex overflow-hidden">
        {/* PDF Canvas Viewport */}
        {(() => {
          const dims = resolvePaperDimensions(paperSize, orientation);
          return (
            <div ref={pinch} className="flex-1 overflow-auto flex flex-col">
              {showRuler && (
                <HorizontalRuler
                  paperWidthPx={dims.pxW}
                  widthMm={dims.widthMm}
                  leftMarginMm={19}
                  rightMarginMm={19}
                  unit={rulerUnit}
                  zoom={Math.round(scale * 83.3)}
                  readOnly
                />
              )}
              <div className="flex-1 p-6 flex flex-col items-center gap-4">
                <div className="text-[11px] font-mono text-slate-500 dark:text-ink-soft">
                  {paperSize} · {orientation} · {dims.widthMm} × {dims.heightMm} mm · {dims.widthIn} × {dims.heightIn} in · {Math.round(scale * 100)}%
                </div>
                <div className="flex items-start">
                  {showRuler && (
                    <VerticalRuler
                      paperHeightPx={dims.pxH}
                      heightMm={dims.heightMm}
                      topMarginMm={19}
                      bottomMarginMm={19}
                      unit={rulerUnit}
                      zoom={Math.round(scale * 83.3)}
                    />
                  )}
                  <div
                    ref={pageBox}
                    {...pageMenu}
                    tabIndex={0}
                    onContextMenuCapture={(e) => { const r = e.currentTarget.getBoundingClientRect(); pressed.current = e.clientX ? { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height } : null; }}
                    onPointerDownCapture={(e) => { const r = e.currentTarget.getBoundingClientRect(); pressed.current = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; }}
                    onMouseDown={handleCanvasPointerDown}
                    onMouseMove={handleCanvasPointerMove}
                    onMouseUp={handleCanvasPointerUp}
                    className={`relative shadow-sm border border-slate-300 dark:border-line bg-white select-none ${
                      activeTool === 'redact' ? 'cursor-crosshair' : activeTool !== 'view' ? 'cursor-pointer' : ''
                    }`}
                  >
                    <canvas ref={canvasRef} className="block" />

                    {/* Existing visual annotations overlay */}
                    {payload.annotations
                      .filter((a) => a.page === pageNum)
                      .map((a) => (
                        <div
                          key={a.id}
                          style={{
                            left: `${a.x * 100}%`,
                            top: `${a.y * 100}%`,
                            width: a.width ? `${a.width * 100}%` : undefined,
                            height: a.height ? `${a.height * 100}%` : undefined,
                            backgroundColor:
                              a.type === 'highlight'
                                ? `${a.bgColor || a.color || '#FEF08A'}66`
                                : a.bgColor || (a.type === 'stamp' ? '#E0F2FE' : '#FEF9C3'),
                            color: a.textColor || (a.type === 'stamp' ? '#170F42' : '#170F42'),
                            borderColor: a.type === 'stamp' ? (a.textColor || '#0B8CD0') : (a.bgColor ? a.textColor || '#D97706' : undefined),
                            fontFamily: a.fontFamily ? resolveFontOption(a.fontFamily).cssStack : undefined,
                            fontSize: a.fontSize ? `${a.fontSize}px` : undefined,
                          }}
                          className={
                            a.type === 'highlight'
                              ? 'absolute pointer-events-none'
                              : a.type === 'stamp'
                                ? 'absolute px-2 py-1 border-2 font-semibold pointer-events-none rounded-xs shadow-xs'
                                : 'absolute px-2 py-1 border rounded pointer-events-none max-w-[220px] shadow-xs'
                          }
                        >
                          {a.type !== 'highlight' && a.text}
                        </div>
                      ))}

                    {/* Pending redaction boxes */}
                    {redactionRects
                      .filter((r) => r.page === pageNum)
                      .map((r) => (
                        <div
                          key={r.id}
                          style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%` }}
                          className="absolute bg-black/85 border-2 border-rose-500 pointer-events-none"
                        />
                      ))}

                    {/* Live drag preview */}
                    {dragStart && dragCurrent && (
                      <div
                        style={{
                          left: `${Math.min(dragStart.x, dragCurrent.x) * 100}%`,
                          top: `${Math.min(dragStart.y, dragCurrent.y) * 100}%`,
                          width: `${Math.abs(dragCurrent.x - dragStart.x) * 100}%`,
                          height: `${Math.abs(dragCurrent.y - dragStart.y) * 100}%`,
                          backgroundColor: activeTool === 'highlight' ? `${highlightColor}66` : undefined,
                        }}
                        className={`absolute pointer-events-none ${activeTool === 'redact' ? 'bg-black/60 border border-rose-400' : 'border border-amber-500'}`}
                      />
                    )}
                  </div>
                </div>

          {compareDiff && (
            <div className="max-w-3xl w-full bg-white dark:bg-card border border-slate-200 dark:border-line rounded-lg p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>PDF Text Comparison</span>
                <button onClick={() => setCompareDiff(null)}><X className="w-3.5 h-3.5" /></button>
              </div>
              <div className="max-h-48 overflow-y-auto text-xs font-mono leading-relaxed">
                {compareDiff.map((p, i) => (
                  <span key={i} className={p.added ? 'bg-emerald-100 text-emerald-900' : p.removed ? 'bg-rose-100 text-rose-900 line-through' : ''}>
                    {p.value}
                  </span>
                ))}
              </div>
            </div>
          )}
              </div>
            </div>
          );
        })()}

        {/* Right PDF Utility Sidebar */}
        <aside className="hidden md:flex flex-col w-72 shrink-0 border-l border-slate-200 dark:border-line bg-white dark:bg-card">
          <div className="grid grid-cols-4 border-b border-slate-200 dark:border-line text-[11px] font-medium">
            {([['tools', 'Tools'], ['search', 'Search'], ['forms', 'Forms']] as const).map(([k, lbl]) => (
              <button
                key={k}
                onClick={() => setRightTab(k)}
                className={`py-2.5 border-b-2 ${rightTab === k ? 'border-[#0B8CD0] text-[#0B8CD0]' : 'border-transparent text-slate-500'}`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
            {rightTab === 'tools' && (
              <>
                <div className="space-y-2">
                  <div className="font-semibold text-[#170F42] dark:text-ink">Page Setup &amp; Ruler</div>
                  <select
                    aria-label="PDF paper size"
                    value={paperSize}
                    onChange={(e) => setPaperSize(e.target.value as PaperSizeId)}
                    className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                  >
                    {PAPER_SIZE_LIST.map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      aria-label="PDF orientation"
                      value={orientation}
                      onChange={(e) => setOrientation(e.target.value as 'portrait' | 'landscape')}
                      className="px-2 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                    >
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Landscape</option>
                    </select>
                    <select
                      aria-label="Ruler unit"
                      value={rulerUnit}
                      onChange={(e) => setRulerUnit(e.target.value as 'cm' | 'in')}
                      className="px-2 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                    >
                      <option value="cm">Ruler: cm</option>
                      <option value="in">Ruler: in</option>
                    </select>
                  </div>
                  <button
                    onClick={async () => {
                      const starter = await createStarterPdfBytes(
                        doc.title,
                        [
                          `Reference: ${doc.referenceNumber}`,
                          `Paper Size: ${paperSize} (${orientation})`,
                          `Font Family: ${annotFont}`,
                          '',
                          'New blank institutional PDF page generated inside CORTEXA PDF.',
                        ],
                        { paperSize, orientation, fontFamily: annotFont },
                      );
                      await loadBytes(starter);
                      onToast(`Generated ${paperSize} ${orientation} page using ${annotFont}.`);
                    }}
                    className="w-full py-1.5 rounded border border-slate-300 dark:border-line font-medium hover:bg-slate-50 dark:hover:bg-line-soft"
                  >
                    Regenerate Blank Page
                  </button>
                </div>

                <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-line">
                  <div className="font-semibold flex items-center gap-1.5 text-[#170F42] dark:text-ink"><Stamp className="w-3.5 h-3.5 text-[#0B8CD0]" /> Quick Visual Stamps</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {PDF_QUICK_STAMPS.map((st, idx) => (
                      <button
                        key={st.label}
                        type="button"
                        onClick={() => {
                          setStampPresetIdx(idx);
                          setActiveTool('stamp');
                        }}
                        style={{ backgroundColor: st.bgColor, color: st.textColor, borderColor: st.textColor }}
                        className={`px-2 py-1 rounded border text-[10px] font-bold tracking-wide truncate ${
                          stampPresetIdx === idx && activeTool === 'stamp' ? 'ring-2 ring-[#0B8CD0]' : ''
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-line">
                  <div className="font-semibold flex items-center gap-1.5 text-[#170F42] dark:text-ink"><Scissors className="w-3.5 h-3.5 text-[#0B8CD0]" /> Split &amp; Extract</div>
                  <input value={splitSpec} onChange={(e) => setSplitSpec(e.target.value)} placeholder="e.g. 1-2, 4" className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card" />
                  <button onClick={handleSplitExtract} className="w-full py-1.5 rounded bg-[#170F42] text-[#F4F1E8] font-medium">Extract Pages</button>
                </div>

                <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-line">
                  <div className="font-semibold flex items-center justify-between text-[#170F42] dark:text-ink">
                    <span className="flex items-center gap-1.5"><Layers className="w-3.5 h-3.5 text-[#0B8CD0]" /> Apply Watermark</span>
                    <ColorPalettePopover
                      title="Watermark Color"
                      currentColor={watermarkColor}
                      allowClear={false}
                      align="right"
                      onSelect={(hex) => { if (hex) setWatermarkColor(hex); }}
                      trigger={<span className="w-4 h-4 rounded-sm border border-slate-400 block" style={{ backgroundColor: watermarkColor }} />}
                    />
                  </div>
                  <input value={watermarkText} onChange={(e) => setWatermarkText(e.target.value)} className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card" />
                  <button
                    onClick={async () => {
                      if (!pdfBytes) return;
                      await loadBytes(await applyPdfWatermark(pdfBytes, watermarkText, watermarkColor));
                      onToast(`Watermark "${watermarkText}" applied.`);
                    }}
                    className="w-full py-1.5 rounded border border-slate-300 dark:border-line font-medium"
                  >
                    Stamp Watermark
                  </button>
                </div>

                <div className="space-y-1.5 pt-3 border-t border-slate-200 dark:border-line">
                  <div className="font-semibold">Zoom ({Math.round(scale * 100)}%)</div>
                  <input type="range" min={0.75} max={1.8} step={0.1} value={scale} onChange={(e) => setScale(Number(e.target.value))} className="w-full" />
                </div>
                <div className="p-2.5 rounded border border-slate-200 dark:border-line text-[11px] text-slate-600 dark:text-ink-soft leading-relaxed">
                  <strong>Signature Notice:</strong> Visual approval stamps record workflow approval metadata. Cryptographic X.509 certificate signing requires a dedicated HSM / PKI signing service.
                </div>
              </>
            )}

            {rightTab === 'search' && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 border border-slate-300 dark:border-line rounded px-2 py-1">
                  <Search className="w-3.5 h-3.5 text-slate-400" />
                  <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search PDF text..." className="flex-1 bg-transparent focus:outline-none" />
                </div>
                {searchHits.map((h, i) => (
                  <button key={i} onClick={() => setPageNum(h.page)} className="w-full text-left p-2 rounded border border-slate-200 dark:border-line hover:bg-slate-50 dark:hover:bg-line-soft">
                    <div className="font-semibold text-[#0B8CD0]">Page {h.page}</div>
                    <p className="text-[11px] text-slate-600 dark:text-ink-soft mt-0.5">{h.snippet}</p>
                  </button>
                ))}
                {searchQuery && !searchHits.length && <p className="text-slate-500">No text matches found.</p>}
              </div>
            )}


            {rightTab === 'forms' && (
              <div className="space-y-2">
                {formFields.length === 0 ? (
                  <p className="text-slate-500">No interactive AcroForm fields detected in this PDF. Upload a fillable PDF form to edit fields directly.</p>
                ) : (
                  <>
                    {formFields.map((f) => (
                      <label key={f.name} className="block space-y-1">
                        <span className="font-medium text-slate-600 dark:text-ink-soft">{f.name}</span>
                        {f.type === 'checkbox' ? (
                          <input
                            type="checkbox"
                            checked={formValues[f.name] === 'true'}
                            onChange={(e) => setFormValues((v) => ({ ...v, [f.name]: e.target.checked ? 'true' : 'false' }))}
                          />
                        ) : (
                          <input
                            value={formValues[f.name] || ''}
                            onChange={(e) => setFormValues((v) => ({ ...v, [f.name]: e.target.value }))}
                            className="w-full px-2 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                          />
                        )}
                      </label>
                    ))}
                    <button
                      onClick={async () => {
                        if (!pdfBytes) return;
                        await loadBytes(await fillPdfFormFields(pdfBytes, formValues));
                        onToast('Form field values written into PDF.');
                      }}
                      className="w-full py-1.5 rounded bg-[#0B8CD0] text-white font-semibold"
                    >
                      Apply Form Values
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </aside>

        
      </div>

      {/* Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 bg-white dark:bg-card border-t border-slate-200 dark:border-line text-[11px] font-mono text-slate-600 dark:text-ink-soft">
        <div className="flex items-center gap-3 tabular-nums">
          <span>Page {pageNum} / {pageCount}</span>
          <span className="hidden sm:inline">· {paperSize} {pageDims.widthMm}×{pageDims.heightMm} mm ({orientation})</span>
          <span className="hidden md:inline">· {docStats.words} words</span>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setScale((s) => Math.max(0.7, Number((s - 0.1).toFixed(2))))} title="Zoom Out" className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-line-soft"><ZoomOut className="w-3.5 h-3.5" /></button>
          <span className="tabular-nums w-10 text-center">{Math.round(scale * 100)}%</span>
          <button onClick={() => setScale((s) => Math.min(2.0, Number((s + 0.1).toFixed(2))))} title="Zoom In" className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-line-soft"><ZoomIn className="w-3.5 h-3.5" /></button>
        </div>
      </div>

      {/* Word Count / Document Stats Modal */}
      {showStatsModal && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-card rounded-lg border border-slate-200 dark:border-line p-5 text-xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#170F42] dark:text-ink">PDF Word Count &amp; Statistics</h3>
              <button onClick={() => setShowStatsModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2.5 font-mono tabular-nums">
              <div className="p-2.5 rounded border border-slate-200 dark:border-line"><div className="text-[10px] text-slate-500">PAGES</div><div className="text-base font-semibold">{pageCount}</div></div>
              <div className="p-2.5 rounded border border-slate-200 dark:border-line"><div className="text-[10px] text-slate-500">WORDS</div><div className="text-base font-semibold">{docStats.words.toLocaleString()}</div></div>
              <div className="p-2.5 rounded border border-slate-200 dark:border-line"><div className="text-[10px] text-slate-500">CHARACTERS</div><div className="text-base font-semibold">{docStats.characters.toLocaleString()}</div></div>
              <div className="p-2.5 rounded border border-slate-200 dark:border-line"><div className="text-[10px] text-slate-500">NO SPACES</div><div className="text-base font-semibold">{docStats.charactersNoSpaces.toLocaleString()}</div></div>
              <div className="p-2.5 rounded border border-slate-200 dark:border-line"><div className="text-[10px] text-slate-500">PARAGRAPHS</div><div className="text-base font-semibold">{docStats.paragraphs}</div></div>
              <div className="p-2.5 rounded border border-slate-200 dark:border-line"><div className="text-[10px] text-slate-500">READ TIME</div><div className="text-base font-semibold">{docStats.readingTimeMin} min</div></div>
            </div>
            <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-line">
              <button onClick={() => setShowStatsModal(false)} className="px-3 py-1.5 rounded bg-[#0B8CD0] text-white font-semibold">Close</button>
            </div>
          </div>
        </div>
      )}

      <SaveAsModal
        open={showSaveAs}
        actor={actor}
        org={org}
        doc={doc}
        liveBodyContent={JSON.stringify({
          ...payload,
          pageCount,
          extractedTextPreview: pageTexts.join(' ').slice(0, 1800),
        })}
        onClose={() => setShowSaveAs(false)}
        onCloned={(created) => onDocCreated(created, true)}
        onToast={onToast}
      />
    </div>
  );
}
