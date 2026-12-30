import {
  AlignmentType,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import DOMPurify from 'dompurify';
import mammoth from 'mammoth';
import { marked } from 'marked';
import JSZip from 'jszip';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { WordPageSetup } from '../types/office';
import {
  hexToRgb01,
  MARGIN_PRESETS_MM,
  MM_TO_PT,
  resolveFontOption,
  resolvePaperDimensions,
} from '../data/officeStandards';

export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'span', 'mark',
      'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'hr', 'a',
      'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img', 'div', 'code', 'pre',
    ],
    ALLOWED_ATTR: ['href', 'target', 'rel', 'src', 'alt', 'style', 'colspan', 'rowspan', 'class', 'id', 'dir', 'data-page-break', 'contenteditable', 'colwidth'],
  });
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function stripHtmlToText(html: string): string {
  const div = document.createElement('div');
  div.innerHTML = sanitizeHtml(html);
  return (div.textContent || div.innerText || '').trim();
}

export interface WordImportResult {
  pageSetup?: import('../types/office').WordPageSetup;
  html: string;
  warnings: string[];
}

function escapeHtml(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function parseRtfToHtml(raw: string): string {
  // Strip RTF header groups (fonttbl, colortbl, stylesheet, info) cleanly
  let cleaned = raw
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|header|footer|generator)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '')
    .replace(/\\par[d]?\b/g, '\n\n')
    .replace(/\\line\b/g, '\n')
    .replace(/\\tab\b/g, '    ')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\b0\b/g, '</strong>')
    .replace(/\\b\b/g, '<strong>')
    .replace(/\\i0\b/g, '</em>')
    .replace(/\\i\b/g, '<em>')
    .replace(/\\[a-zA-Z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '')
    .trim();

  const blocks = cleaned
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b) => `<p>${b.replace(/\n/g, '<br />')}</p>`);
  return blocks.join('') || '<p></p>';
}

async function parseOdtToHtml(buffer: ArrayBuffer): Promise<WordImportResult> {
  const zip = await JSZip.loadAsync(buffer);
  const contentFile = zip.file('content.xml');
  if (!contentFile) {
    throw new Error('Invalid ODT archive: content.xml missing.');
  }
  const xmlText = await contentFile.async('string');
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
  const body = xmlDoc.getElementsByTagName('office:text')[0];
  if (!body) {
    return {
      html: `<p>${escapeHtml(xmlDoc.documentElement.textContent || '')}</p>`,
      warnings: ['ODT structure simplified; verify paragraph styling after import.'],
    };
  }

  const out: string[] = [];
  Array.from(body.children).forEach((el) => {
    const tag = el.tagName;
    if (tag === 'text:h') {
      const level = Math.min(3, Math.max(1, Number(el.getAttribute('text:outline-level') || '1')));
      out.push(`<h${level}>${escapeHtml(el.textContent || '')}</h${level}>`);
    } else if (tag === 'text:p') {
      const txt = (el.textContent || '').trim();
      if (txt) out.push(`<p>${escapeHtml(txt)}</p>`);
    } else if (tag === 'text:list') {
      const items = Array.from(el.getElementsByTagName('text:list-item'))
        .map((li) => `<li>${escapeHtml((li.textContent || '').trim())}</li>`)
        .join('');
      if (items) out.push(`<ul>${items}</ul>`);
    } else if (tag === 'table:table') {
      const rows = Array.from(el.getElementsByTagName('table:table-row'))
        .map((tr) => {
          const cells = Array.from(tr.getElementsByTagName('table:table-cell'))
            .map((td) => `<td>${escapeHtml((td.textContent || '').trim())}</td>`)
            .join('');
          return `<tr>${cells}</tr>`;
        })
        .join('');
      if (rows) out.push(`<table><tbody>${rows}</tbody></table>`);
    }
  });

  return {
    html: sanitizeHtml(out.join('') || '<p></p>'),
    warnings: ['ODT import preserves headings, paragraphs, lists, and tables. Complex page headers, embedded images, and macros should be reviewed.'],
  };
}

export async function exportWordToOdt(title: string, html: string): Promise<{ blob: Blob; warnings: string[] }> {
  const zip = new JSZip();
  zip.file('mimetype', 'application/vnd.oasis.opendocument.text', { compression: 'STORE' });
  zip.file(
    'META-INF/manifest.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
  <manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`,
  );

  const container = document.createElement('div');
  container.innerHTML = sanitizeHtml(html);
  const xmlBlocks: string[] = [];

  const escXml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  container.childNodes.forEach((node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      const lvl = tag[1];
      xmlBlocks.push(`<text:h text:outline-level="${lvl}">${escXml(el.textContent || '')}</text:h>`);
    } else if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(el.querySelectorAll(':scope > li'))
        .map((li) => `<text:list-item><text:p>${escXml(li.textContent || '')}</text:p></text:list-item>`)
        .join('');
      xmlBlocks.push(`<text:list>${items}</text:list>`);
    } else if (tag === 'table') {
      const rows = Array.from(el.querySelectorAll('tr'))
        .map((tr) => {
          const cells = Array.from(tr.querySelectorAll('th, td'))
            .map((c) => `<table:table-cell><text:p>${escXml(c.textContent || '')}</text:p></table:table-cell>`)
            .join('');
          return `<table:table-row>${cells}</table:table-row>`;
        })
        .join('');
      xmlBlocks.push(`<table:table>${rows}</table:table>`);
    } else {
      const t = (el.textContent || '').trim();
      if (t) xmlBlocks.push(`<text:p>${escXml(t)}</text:p>`);
    }
  });

  const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content
  xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
  xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
  xmlns:dc="http://purl.org/dc/elements/1.1/"
  office:version="1.2">
  <office:meta><dc:title>${escXml(title)}</dc:title><dc:creator>CORTEXA Office</dc:creator></office:meta>
  <office:body><office:text>${xmlBlocks.join('')}</office:text></office:body>
</office:document-content>`;
  zip.file('content.xml', contentXml);

  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.oasis.opendocument.text' });
  return {
    blob,
    warnings: ['ODT export preserves headings, paragraphs, lists, and tables. Watermarks, comments, and tracked changes are retained inside CORTEXA and PDF exports.'],
  };
}

export async function importWordFile(file: File): Promise<WordImportResult> {
  const name = file.name.toLowerCase();
  const warnings: string[] = [];

  if (name.endsWith('.docx') || name.endsWith('.docm')) {
    const buffer = await file.arrayBuffer();
    // Faithful import needs a real page to measure; without one (tests, workers) keep the text-only reader.
    if (typeof document !== 'undefined') {
      const { importDocx } = await import('./docxImport');
      const { DEFAULT_WORD_PAGE_SETUP } = await import('../data/templates');
      const kept = await importDocx(buffer, DEFAULT_WORD_PAGE_SETUP);
      warnings.push('Check layout against the original: floating objects, text boxes, footnotes and tracked changes may differ.');
      return { html: kept.html, warnings, pageSetup: kept.pageSetup };
    }
    const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
    if (name.endsWith('.docm')) {
      warnings.push('Macro-enabled .docm imported with macros strictly disabled for security. Visual content and text preserved.');
    }
    result.messages.forEach((m) => warnings.push(m.message));
    return { html: sanitizeHtml(result.value), warnings };
  }

  if (name.endsWith('.odt')) {
    const buffer = await file.arrayBuffer();
    return parseOdtToHtml(buffer);
  }

  if (name.endsWith('.rtf')) {
    const raw = await file.text();
    warnings.push('RTF import preserves text, paragraphs, bold, and italic emphasis. Tables, images, and page margins should be reviewed.');
    return { html: sanitizeHtml(parseRtfToHtml(raw)), warnings };
  }

  if (name.endsWith('.html') || name.endsWith('.htm')) {
    const raw = await file.text();
    warnings.push('Imported HTML was sanitized for security. Embedded scripts or custom page layout CSS were removed.');
    return { html: sanitizeHtml(raw), warnings };
  }

  if (name.endsWith('.md') || name.endsWith('.markdown')) {
    const raw = await file.text();
    const parsed = await marked.parse(raw);
    warnings.push('Markdown does not carry page margins, headers, footers, or comments.');
    return { html: sanitizeHtml(parsed), warnings };
  }

  if (name.endsWith('.txt')) {
    const raw = await file.text();
    const paragraphs = raw
      .split(/\r?\n\r?\n/)
      .map((p) => `<p>${escapeHtml(p).replace(/\r?\n/g, '<br />')}</p>`)
      .join('');
    warnings.push('Plain text import contains no styling, tables, or layout metadata.');
    return { html: sanitizeHtml(paragraphs), warnings };
  }

  throw new Error('Unsupported format. Supported imports: .docx, .odt, .rtf, .html, .md, .txt (Legacy binary .doc requires conversion to .docx first).');
}

function parseElementRuns(el: Node): TextRun[] {
  const runs: TextRun[] = [];
  const walk = (node: Node, style: { bold?: boolean; italics?: boolean; underline?: boolean; strike?: boolean }) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent || '';
      if (text) {
        runs.push(
          new TextRun({
            text,
            bold: style.bold,
            italics: style.italics,
            underline: style.underline ? {} : undefined,
            strike: style.strike,
            size: 22,
            font: 'Georgia',
          }),
        );
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = (node as Element).tagName.toLowerCase();
    const next = { ...style };
    if (tag === 'strong' || tag === 'b') next.bold = true;
    if (tag === 'em' || tag === 'i') next.italics = true;
    if (tag === 'u') next.underline = true;
    if (tag === 's' || tag === 'strike') next.strike = true;
    if (tag === 'br') {
      runs.push(new TextRun({ break: 1 }));
      return;
    }
    node.childNodes.forEach((child) => walk(child, next));
  };
  walk(el, {});
  return runs.length ? runs : [new TextRun('')];
}

export async function exportWordToDocx(title: string, html: string, pageSetup: WordPageSetup): Promise<{ blob: Blob; warnings: string[] }> {
  const warnings: string[] = [];
  if (typeof DOMParser !== 'undefined') {
    const { buildDocx } = await import('./docxExport');
    if (pageSetup.watermark) warnings.push('The watermark appears in PDF and print only.');
    return { blob: await buildDocx(title, html, pageSetup), warnings };
  }
  if (pageSetup.watermark) {
    warnings.push('Document watermark is preserved in PDF/Print exports; DOCX draft watermark may need manual confirmation in Word.');
  }

  const container = document.createElement('div');
  container.innerHTML = sanitizeHtml(html);

  const children: (Paragraph | Table)[] = [];
  const presetMm =
    pageSetup.margins === 'custom' && pageSetup.customMarginsMm
      ? pageSetup.customMarginsMm
      : pageSetup.margins !== 'custom'
        ? MARGIN_PRESETS_MM[pageSetup.margins]
        : MARGIN_PRESETS_MM.normal;
  const mmToTwip = (mm: number) => Math.round((mm / 25.4) * 1440);
  const paperDim = resolvePaperDimensions(pageSetup.paperSize, pageSetup.orientation);

  container.childNodes.forEach((node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (el.getAttribute('data-page-break') === 'true') {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    } else if (tag === 'h1') {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: parseElementRuns(el), spacing: { after: 140 } }));
    } else if (tag === 'h2') {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: parseElementRuns(el), spacing: { before: 160, after: 100 } }));
    } else if (tag === 'h3') {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: parseElementRuns(el), spacing: { before: 120, after: 80 } }));
    } else if (tag === 'ul' || tag === 'ol') {
      el.querySelectorAll(':scope > li').forEach((li, idx) => {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: tag === 'ol' ? `${idx + 1}. ` : '• ', bold: true }), ...parseElementRuns(li)],
            indent: { left: 420 },
            spacing: { after: 60 },
          }),
        );
      });
    } else if (tag === 'table') {
      const rows: TableRow[] = [];
      el.querySelectorAll('tr').forEach((tr) => {
        const cells: TableCell[] = [];
        tr.querySelectorAll('th, td').forEach((cell) => {
          cells.push(
            new TableCell({
              children: [new Paragraph({ children: parseElementRuns(cell) })],
              shading: cell.tagName.toLowerCase() === 'th' ? { fill: 'F4F1E8' } : undefined,
            }),
          );
        });
        if (cells.length) rows.push(new TableRow({ children: cells }));
      });
      if (rows.length) {
        children.push(new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }));
        children.push(new Paragraph({ text: '' }));
      }
    } else if (tag === 'hr') {
      children.push(new Paragraph({ border: { bottom: { style: 'single', size: 6, color: 'CBD5E1', space: 4 } }, spacing: { before: 100, after: 100 } }));
    } else if (tag === 'blockquote') {
      children.push(new Paragraph({ children: parseElementRuns(el), indent: { left: 560 }, spacing: { before: 80, after: 80 } }));
    } else {
      const textAlign = el.style.textAlign;
      const alignment =
        textAlign === 'center'
          ? AlignmentType.CENTER
          : textAlign === 'right'
            ? AlignmentType.RIGHT
            : textAlign === 'justify'
              ? AlignmentType.JUSTIFIED
              : AlignmentType.LEFT;
      children.push(new Paragraph({ children: parseElementRuns(el), alignment, spacing: { after: 100 } }));
    }
  });

  const doc = new Document({
    title,
    creator: 'CORTEXA Office',
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: mmToTwip(presetMm.top),
              right: mmToTwip(presetMm.right),
              bottom: mmToTwip(presetMm.bottom),
              left: mmToTwip(presetMm.left),
            },
            size: {
              width: mmToTwip(paperDim.widthMm),
              height: mmToTwip(paperDim.heightMm),
              orientation: pageSetup.orientation === 'landscape' ? 'landscape' : 'portrait',
            },
          },
        },
        headers: pageSetup.headerText
          ? { default: new Header({ children: [new Paragraph({ children: [new TextRun({ text: pageSetup.headerText, size: 16, color: '64748B' })] })] }) }
          : undefined,
        footers:
          pageSetup.footerText || pageSetup.showPageNumbers
            ? {
                default: new Footer({
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: [
                        new TextRun({ text: pageSetup.footerText ? `${pageSetup.footerText}  ·  ` : '', size: 16, color: '64748B' }),
                        ...(pageSetup.showPageNumbers
                          ? [new TextRun({ children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], size: 16, color: '64748B' })]
                          : []),
                      ],
                    }),
                  ],
                }),
              }
            : undefined,
        children: children.length ? children : [new Paragraph({ text: '' })],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  return { blob, warnings };
}

function wrapText(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine.trim()) {
      lines.push('');
      continue;
    }
    const words = rawLine.split(/\s+/);
    let current = '';
    for (const w of words) {
      if ((current + ' ' + w).trim().length > maxChars) {
        if (current) lines.push(current);
        current = w;
      } else {
        current = (current + ' ' + w).trim();
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export async function exportWordToPdfBytes(title: string, html: string, pageSetup: WordPageSetup): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(title);
  pdfDoc.setCreator('CORTEXA Office · CORTEXA Word');

  const fontSpec = resolveFontOption(pageSetup.fontFamily);
  const regularName =
    fontSpec.pdfFamily === 'TimesRoman'
      ? StandardFonts.TimesRoman
      : fontSpec.pdfFamily === 'Courier'
        ? StandardFonts.Courier
        : StandardFonts.Helvetica;
  const boldName =
    fontSpec.pdfFamily === 'TimesRoman'
      ? StandardFonts.TimesRomanBold
      : fontSpec.pdfFamily === 'Courier'
        ? StandardFonts.CourierBold
        : StandardFonts.HelveticaBold;

  const fontRegular = await pdfDoc.embedFont(regularName);
  const fontBold = await pdfDoc.embedFont(boldName);

  const dim = resolvePaperDimensions(pageSetup.paperSize, pageSetup.orientation);
  const pw = dim.ptW;
  const ph = dim.ptH;

  const presetMm =
    pageSetup.margins === 'custom' && pageSetup.customMarginsMm
      ? pageSetup.customMarginsMm
      : MARGIN_PRESETS_MM[pageSetup.margins === 'custom' ? 'normal' : pageSetup.margins] || MARGIN_PRESETS_MM.normal;

  const mTop = Math.max(18, presetMm.top * MM_TO_PT);
  const mBottom = Math.max(18, presetMm.bottom * MM_TO_PT);
  const mLeft = Math.max(18, presetMm.left * MM_TO_PT);
  const mRight = Math.max(18, presetMm.right * MM_TO_PT);
  const bgRgb = pageSetup.pageBgColor && pageSetup.pageBgColor.toLowerCase() !== '#ffffff'
    ? hexToRgb01(pageSetup.pageBgColor, [1, 1, 1])
    : null;

  const container = document.createElement('div');
  container.innerHTML = sanitizeHtml(html);

  const blocks: { text: string; size: number; bold: boolean; spaceAfter: number; pageBreak?: boolean }[] = [];
  const collect = (node: Node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (el.getAttribute('data-page-break') === 'true') {
      blocks.push({ text: '', size: 0, bold: false, spaceAfter: 0, pageBreak: true });
      return;
    }
    if (tag === 'h1') {
      blocks.push({ text: el.textContent || '', size: 19, bold: true, spaceAfter: 10 });
    } else if (tag === 'h2') {
      blocks.push({ text: el.textContent || '', size: 14, bold: true, spaceAfter: 8 });
    } else if (tag === 'h3') {
      blocks.push({ text: el.textContent || '', size: 12, bold: true, spaceAfter: 6 });
    } else if (tag === 'table') {
      el.querySelectorAll('tr').forEach((tr) => {
        const rowText = Array.from(tr.querySelectorAll('th, td'))
          .map((c) => (c.textContent || '').trim())
          .join('  |  ');
        blocks.push({ text: rowText, size: 9.5, bold: Boolean(tr.querySelector('th')), spaceAfter: 4 });
      });
      blocks.push({ text: '', size: 6, bold: false, spaceAfter: 6 });
    } else if (tag === 'ul' || tag === 'ol') {
      el.querySelectorAll(':scope > li').forEach((li, i) => {
        blocks.push({ text: `${tag === 'ol' ? `${i + 1}.` : '-'} ${(li.textContent || '').trim()}`, size: 10.5, bold: false, spaceAfter: 4 });
      });
    } else if (tag === 'hr') {
      blocks.push({ text: '________________________________________________________', size: 9, bold: false, spaceAfter: 8 });
    } else {
      const txt = (el.textContent || '').trim();
      if (txt) blocks.push({ text: txt, size: 10.5, bold: false, spaceAfter: 6 });
    }
  };
  container.childNodes.forEach(collect);
  if (!blocks.length) blocks.push({ text: title, size: 14, bold: true, spaceAfter: 8 });

  const startPage = () => {
    const p = pdfDoc.addPage([pw, ph]);
    if (bgRgb) {
      p.drawRectangle({ x: 0, y: 0, width: pw, height: ph, color: rgb(bgRgb[0], bgRgb[1], bgRgb[2]) });
    }
    return p;
  };

  let page = startPage();
  let y = ph - mTop;
  const maxChars = Math.max(24, Math.floor((pw - mLeft - mRight) / 5.7));

  const decorate = (p: typeof page, pNum: number, total: number) => {
    if (pageSetup.headerText && !(pageSetup.differentFirstPageHeader && pNum === 1)) {
      p.drawText(pageSetup.headerText.slice(0, 90), { x: mLeft, y: ph - Math.max(18, mTop * 0.52), size: 8, font: fontRegular, color: rgb(0.4, 0.45, 0.52) });
    }
    const footerParts = [pageSetup.footerText, pageSetup.showPageNumbers ? `Page ${pNum} of ${total}` : ''].filter(Boolean).join('  ·  ');
    if (footerParts) {
      p.drawText(footerParts.slice(0, 100), { x: mLeft, y: Math.max(16, mBottom * 0.45), size: 8, font: fontRegular, color: rgb(0.4, 0.45, 0.52) });
    }
    if (pageSetup.watermark) {
      p.drawText(pageSetup.watermark.toUpperCase().slice(0, 24), {
        x: pw * 0.22,
        y: ph * 0.42,
        size: 54,
        font: fontBold,
        color: rgb(0.86, 0.87, 0.9),
        opacity: 0.35,
      });
    }
  };

  for (const blk of blocks) {
    if (blk.pageBreak) {
      page = startPage();
      y = ph - mTop;
      continue;
    }
    const f = blk.bold ? fontBold : fontRegular;
    const scaleChars = Math.max(24, Math.floor(maxChars * (10.5 / Math.max(8, blk.size))));
    const lines = wrapText(blk.text, scaleChars);
    for (const ln of lines) {
      if (y < mBottom + 16) {
        page = startPage();
        y = ph - mTop;
      }
      if (ln) {
        const safe = ln.replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
        page.drawText(safe, {
          x: mLeft,
          y,
          size: blk.size,
          font: f,
          color: blk.bold ? rgb(0.09, 0.06, 0.26) : rgb(0.14, 0.14, 0.2),
        });
      }
      y -= blk.size * 1.38;
    }
    y -= blk.spaceAfter;
  }

  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) => decorate(p, idx + 1, pages.length));
  return pdfDoc.save();
}

export function exportWordToRtf(title: string, html: string): Blob {
  const plain = stripHtmlToText(html)
    .replace(/\\/g, '\\\\')
    .replace(/{/g, '\\{')
    .replace(/}/g, '\\}')
    .replace(/\r?\n/g, '\\par\n');
  const rtf = `{\\rtf1\\ansi\\deff0{\\info{\\title ${title}}}{\\fonttbl{\\f0 Georgia;}}\\f0\\fs22 ${plain}}`;
  return new Blob([rtf], { type: 'application/rtf' });
}

export function exportWordToMarkdown(html: string): Blob {
  const md = html
    .replace(/<h1[^>]*>(.*?)<\/h1>/gi, '# $1\n\n')
    .replace(/<h2[^>]*>(.*?)<\/h2>/gi, '## $1\n\n')
    .replace(/<h3[^>]*>(.*?)<\/h3>/gi, '### $1\n\n')
    .replace(/<strong[^>]*>(.*?)<\/strong>/gi, '**$1**')
    .replace(/<em[^>]*>(.*?)<\/em>/gi, '*$1*')
    .replace(/<li[^>]*>(.*?)<\/li>/gi, '- $1\n')
    .replace(/<p[^>]*>(.*?)<\/p>/gi, '$1\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
  return new Blob([md], { type: 'text/markdown' });
}

export async function exportWordToEpub(title: string, html: string): Promise<{ blob: Blob; warnings: string[] }> {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const safeTitle = esc(title || 'CORTEXA Document');
  const cleanBody = sanitizeHtml(html);

  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,
  );
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="uid" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:cortexa:${Date.now()}</dc:identifier>
    <dc:title>${safeTitle}</dc:title>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>
  </metadata>
  <manifest>
    <item id="chapter1" href="chapter1.xhtml" media-type="application/xhtml+xml"/>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
  </manifest>
  <spine>
    <itemref idref="chapter1"/>
  </spine>
</package>`,
  );
  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
  <head><title>${safeTitle}</title></head>
  <body><nav epub:type="toc"><ol><li><a href="chapter1.xhtml">${safeTitle}</a></li></ol></nav></body>
</html>`,
  );
  zip.file(
    'OEBPS/chapter1.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
  <head><meta charset="utf-8"/><title>${safeTitle}</title></head>
  <body>${cleanBody}</body>
</html>`,
  );

  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip' });
  return {
    blob,
    warnings: ['EPUB is a reflowable e-book format; fixed page sizes, headers, footers, and watermarks are omitted.'],
  };
}

export function applyMailMerge(html: string, recipient: Record<string, string>): string {
  return html.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => recipient[key] ?? `{{${key}}}`);
}

