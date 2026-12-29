import {
  DocumentKind,
  ModuleLink,
  OfficeDocument,
  OfficeTemplate,
  Organisation,
  PdfPayload,
  SessionActor,
  WordBodyPayload,
  WorkbookPayload,
} from '../types/office';
import { DEFAULT_WORD_PAGE_SETUP, OFFICE_TEMPLATES } from '../data/templates';
import {
  createDocument,
  logAuditEvent,
  saveDocumentContent,
} from './documentService';
import {
  exportWordToDocx,
  exportWordToEpub,
  exportWordToMarkdown,
  exportWordToOdt,
  exportWordToPdfBytes,
  exportWordToRtf,
  sanitizeHtml,
  stripHtmlToText,
  triggerDownload,
} from '../lib/wordInterop';
import {
  exportSheetFile,
  exportWorkbookToPdfBytes,
} from '../lib/sheetInterop';
import { uint8ToBase64 } from '../lib/pdfEngine';

export type WordExportFormat = 'docx' | 'odt' | 'epub' | 'pdf' | 'rtf' | 'md' | 'html' | 'txt';
export type SheetExportFormat = 'xlsx' | 'ods' | 'csv' | 'tsv' | 'pdf';
export type EngineExportFormat = WordExportFormat | SheetExportFormat;

export interface FormatOption {
  id: EngineExportFormat;
  label: string;
  ext: string;
  compatibilityNote: string;
}

export const WORD_FORMAT_OPTIONS: FormatOption[] = [
  { id: 'docx', label: 'Microsoft Word (.docx)', ext: 'docx', compatibilityNote: 'Primary interoperability format. Preserves headings, lists, tables, headers & footers.' },
  { id: 'odt', label: 'OpenDocument Text (.odt)', ext: 'odt', compatibilityNote: 'Open standard format for LibreOffice/WPS. Preserves headings, lists, paragraphs & tables.' },
  { id: 'epub', label: 'EPUB E-Book (.epub)', ext: 'epub', compatibilityNote: 'Reflowable EPUB 3.0 package for e-readers and institutional publications; fixed page layout does not apply.' },
  { id: 'pdf', label: 'PDF Snapshot (.pdf)', ext: 'pdf', compatibilityNote: 'Fixed-layout archival output preserving page margins, headers, footers & watermarks.' },
  { id: 'rtf', label: 'Rich Text Format (.rtf)', ext: 'rtf', compatibilityNote: 'Broad desktop compatibility; complex tables & headers simplify.' },
  { id: 'html', label: 'HTML Web Page (.html)', ext: 'html', compatibilityNote: 'Sanitized semantic markup without print pagination.' },
  { id: 'md', label: 'Markdown (.md)', ext: 'md', compatibilityNote: 'Lightweight text structure; no fonts, colors, or page setup.' },
  { id: 'txt', label: 'Plain Text (.txt)', ext: 'txt', compatibilityNote: 'Strips all formatting, tables, images, and layout.' },
];

export const SHEET_FORMAT_OPTIONS: FormatOption[] = [
  { id: 'xlsx', label: 'Microsoft Excel (.xlsx)', ext: 'xlsx', compatibilityNote: 'Primary format. Preserves worksheets, formulas, and column widths.' },
  { id: 'ods', label: 'OpenDocument Spreadsheet (.ods)', ext: 'ods', compatibilityNote: 'Open standard workbook preserving sheets and formulas.' },
  { id: 'csv', label: 'CSV — Calculated Values (.csv)', ext: 'csv', compatibilityNote: 'Active worksheet only; formulas flatten to values.' },
  { id: 'tsv', label: 'TSV — Tab Separated (.tsv)', ext: 'tsv', compatibilityNote: 'Active worksheet only; formulas flatten to values.' },
  { id: 'pdf', label: 'PDF Report (.pdf)', ext: 'pdf', compatibilityNote: 'Landscape tabular report snapshot across all worksheets.' },
];

export const PDF_FORMAT_OPTIONS: FormatOption[] = [
  { id: 'pdf', label: 'PDF Document (.pdf)', ext: 'pdf', compatibilityNote: 'Preserves pages, burned annotations, watermarks, and flattened redactions.' },
];

function safeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9_\- ]/g, '').trim() || 'cortexa-record';
}

/**
 * CORTEXA Central Document Engine
 * Authoritative service unifying Word, Sheet, PDF, Conversion, Import/Export,
 * Templates, Source Preservation, and Save-As semantics across all platform modules.
 */
export const DocumentEngine = {
  async createFromContext(
    actor: SessionActor,
    org: Organisation,
    opts: {
      kind: DocumentKind;
      title: string;
      department?: string;
      moduleLink: ModuleLink;
      templateId?: string;
      linkedDocId?: string;
      summary?: string;
    },
  ): Promise<OfficeDocument> {
    const tpl = opts.templateId ? OFFICE_TEMPLATES.find((t) => t.id === opts.templateId) : undefined;
    let bodyContent = '';

    if (tpl) {
      bodyContent = tpl.bodyFactory(org, actor.displayName);
    } else if (opts.kind === 'word') {
      const payload: WordBodyPayload = {
        html: `<h1>${opts.title}</h1><p>${org.letterheadLine1 || org.name} · ${opts.moduleLink}</p><p></p>`,
        pageSetup: { ...DEFAULT_WORD_PAGE_SETUP, headerText: `${org.name} · ${opts.moduleLink}` },
        trackedChanges: [],
      };
      bodyContent = JSON.stringify(payload);
    } else if (opts.kind === 'sheet') {
      const payload: WorkbookPayload = {
        activeSheetId: 'sheet-1',
        namedRanges: {},
        sheets: [
          {
            id: 'sheet-1',
            name: 'Sheet1',
            cells: { A1: 'Line Item', B1: 'Category', C1: 'Amount', A2: 'Entry 1', B2: opts.moduleLink, C2: '0' },
            styles: {
              A1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
              B1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
              C1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
            },
            colWidths: { 0: 190, 1: 140, 2: 130 },
            freezeRow: 1,
            freezeCol: 0,
            comments: {},
            conditionalRules: [],
            validations: [],
            charts: [],
          },
        ],
      };
      bodyContent = JSON.stringify(payload);
    } else {
      bodyContent = JSON.stringify({
        sourceName: `${safeFilename(opts.title)}.pdf`,
        pageCount: 1,
        annotations: [],
      } as PdfPayload);
    }

    const created = await createDocument(actor, {
      orgId: org.id,
      orgCode: org.code,
      kind: opts.kind,
      title: opts.title,
      department: opts.department || actor.department,
      moduleLink: opts.moduleLink,
      summary: opts.summary || tpl?.description || `Created via ${opts.moduleLink}`,
      bodyContent,
      linkedDocId: opts.linkedDocId,
      retentionYears: org.retentionYears,
    });
    return created;
  },

  async saveAsNewRecord(
    actor: SessionActor,
    org: Organisation,
    sourceDoc: OfficeDocument,
    opts: { title: string; department: string; moduleLink: ModuleLink; bodyContent?: string },
  ): Promise<OfficeDocument> {
    const copy = await createDocument(actor, {
      orgId: org.id,
      orgCode: org.code,
      kind: sourceDoc.kind,
      title: opts.title.trim() || `${sourceDoc.title} (Copy)`,
      department: opts.department,
      moduleLink: opts.moduleLink,
      summary: `Saved as new record from ${sourceDoc.referenceNumber} v${sourceDoc.versionNumber}.`,
      bodyContent: opts.bodyContent ?? sourceDoc.bodyContent,
      linkedDocId: sourceDoc.id,
      retentionYears: sourceDoc.retentionYears,
    });
    await logAuditEvent(actor, sourceDoc.id, sourceDoc.orgId, 'document.saved_as', `Cloned to new record ${copy.referenceNumber}.`);
    return copy;
  },

  async exportCopy(
    actor: SessionActor,
    doc: OfficeDocument,
    format: EngineExportFormat,
    filenameOverride?: string,
    liveBodyOverride?: string,
  ): Promise<{ warnings: string[] }> {
    const bodyRaw = liveBodyOverride ?? doc.bodyContent;
    const base = safeFilename(filenameOverride || doc.title);
    const warnings: string[] = [];

    if (doc.kind === 'word') {
      const parsed: WordBodyPayload = (() => {
        try {
          const p = JSON.parse(bodyRaw);
          if (p && typeof p.html === 'string') return { html: p.html, pageSetup: { ...DEFAULT_WORD_PAGE_SETUP, ...(p.pageSetup || {}) } };
        } catch {
          // ignore
        }
        return { html: bodyRaw, pageSetup: DEFAULT_WORD_PAGE_SETUP };
      })();

      if (format === 'docx') {
        const res = await exportWordToDocx(base, parsed.html, parsed.pageSetup);
        triggerDownload(res.blob, `${base}.docx`);
        warnings.push(...res.warnings);
      } else if (format === 'odt') {
        const res = await exportWordToOdt(base, parsed.html);
        triggerDownload(res.blob, `${base}.odt`);
        warnings.push(...res.warnings);
      } else if (format === 'epub') {
        const res = await exportWordToEpub(base, parsed.html);
        triggerDownload(res.blob, `${base}.epub`);
        warnings.push(...res.warnings);
      } else if (format === 'pdf') {
        const bytes = await exportWordToPdfBytes(base, parsed.html, parsed.pageSetup);
        triggerDownload(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), `${base}.pdf`);
      } else if (format === 'rtf') {
        triggerDownload(exportWordToRtf(base, parsed.html), `${base}.rtf`);
        warnings.push('RTF preserves plain text structure; complex tables/headers simplify.');
      } else if (format === 'md') {
        triggerDownload(exportWordToMarkdown(parsed.html), `${base}.md`);
        warnings.push('Markdown does not preserve page setup, colors, headers, or footers.');
      } else if (format === 'html') {
        triggerDownload(
          new Blob([`<!doctype html><html><head><meta charset="utf-8"><title>${base}</title></head><body>${sanitizeHtml(parsed.html)}</body></html>`], { type: 'text/html' }),
          `${base}.html`,
        );
      } else {
        triggerDownload(new Blob([stripHtmlToText(parsed.html)], { type: 'text/plain' }), `${base}.txt`);
        warnings.push('Plain text removes all styling, tables, and page layout.');
      }
    } else if (doc.kind === 'sheet') {
      const wb = JSON.parse(bodyRaw) as WorkbookPayload;
      if (format === 'pdf') {
        const bytes = await exportWorkbookToPdfBytes(wb, base);
        triggerDownload(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), `${base}.pdf`);
      } else if (format === 'xlsx' || format === 'ods' || format === 'csv' || format === 'tsv') {
        const res = await exportSheetFile(wb, base, format);
        triggerDownload(res.blob, res.filename);
        warnings.push(...res.warnings);
      }
    }

    await logAuditEvent(actor, doc.id, doc.orgId, 'engine.exported', `Exported copy as .${format}.`);
    return { warnings };
  },

  async createPdfSnapshot(
    actor: SessionActor,
    org: Organisation,
    sourceDoc: OfficeDocument,
    liveBodyOverride?: string,
  ): Promise<OfficeDocument> {
    const bodyRaw = liveBodyOverride ?? sourceDoc.bodyContent;
    let pdfBytes: Uint8Array;
    let pageCount = 1;
    let preview = '';

    if (sourceDoc.kind === 'word') {
      const parsed = JSON.parse(bodyRaw) as WordBodyPayload;
      pdfBytes = await exportWordToPdfBytes(sourceDoc.title, parsed.html, { ...DEFAULT_WORD_PAGE_SETUP, ...(parsed.pageSetup || {}) });
      preview = stripHtmlToText(parsed.html).slice(0, 1800);
      pageCount = Math.max(1, Math.ceil(preview.split(/\s+/).length / 360));
    } else if (sourceDoc.kind === 'sheet') {
      const wb = JSON.parse(bodyRaw) as WorkbookPayload;
      pdfBytes = await exportWorkbookToPdfBytes(wb, sourceDoc.title);
      pageCount = wb.sheets.length;
      preview = `Tabular PDF snapshot generated from workbook "${sourceDoc.title}" (${wb.sheets.length} worksheets).`;
    } else {
      throw new Error('Source document is already a PDF.');
    }

    const pdfDoc = await createDocument(actor, {
      orgId: org.id,
      orgCode: org.code,
      kind: 'pdf',
      title: `${sourceDoc.title} (PDF Snapshot)`,
      department: sourceDoc.department,
      moduleLink: sourceDoc.moduleLink,
      summary: `Immutable PDF conversion of ${sourceDoc.referenceNumber} v${sourceDoc.versionNumber}.`,
      bodyContent: JSON.stringify({
        sourceName: `${safeFilename(sourceDoc.title)}.pdf`,
        pageCount,
        annotations: [],
        linkedSourceTitle: sourceDoc.title,
        extractedTextPreview: preview,
        inlinePdfBase64: uint8ToBase64(pdfBytes),
      } as PdfPayload),
      linkedDocId: sourceDoc.id,
      retentionYears: sourceDoc.retentionYears,
    });

    await logAuditEvent(actor, sourceDoc.id, sourceDoc.orgId, 'engine.pdf_snapshot', `Converted to linked PDF ${pdfDoc.referenceNumber}.`);
    return pdfDoc;
  },

  saveWorkingCopy: saveDocumentContent,
};
