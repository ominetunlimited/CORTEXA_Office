/* HTML from the editor to .docx with the look kept: fonts, sizes, colours, highlights, lists, tables, pictures, page setup. */
import { AlignmentType, BorderStyle, Document, ExternalHyperlink, Footer, Header, HeadingLevel, ImageRun, LevelFormat, Packer, PageBreak, PageOrientation, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType, type IRunOptions, type ParagraphChild } from 'docx';
import type { WordPageSetup } from '../types/office';

const hex = (css?: string) => {
  if (!css) return undefined;
  if (css.startsWith('#')) return css.slice(1, 7).toUpperCase();
  const m = css.match(/[\d.]+/g);
  if (!m || (m.length === 4 && Number(m[3]) === 0)) return undefined;
  return m.slice(0, 3).map((n) => Math.round(Number(n)).toString(16).padStart(2, '0')).join('').toUpperCase();
};
const fill = (css?: string) => { const c = hex(css); return c ? { type: ShadingType.CLEAR, color: 'auto', fill: c } : undefined; };
const points = (v: string) => (v.endsWith('px') ? parseFloat(v) * 0.75 : parseFloat(v));
const twips = (mm: number) => Math.round(mm * 56.6929);

function inline(node: Node, style: IRunOptions): ParagraphChild[] {
  if (node.nodeType === 3) return node.textContent ? [new TextRun({ ...style, text: node.textContent })] : [];
  if (!(node instanceof HTMLElement)) return [];
  const t = node.tagName, css = node.style, next: Record<string, unknown> = { ...style };
  if (t === 'BR') return [new TextRun({ ...style, break: 1 })];
  if (t === 'IMG') return picture(node as HTMLImageElement);
  if (t === 'STRONG' || t === 'B') next.bold = true;
  if (t === 'EM' || t === 'I') next.italics = true;
  if (t === 'U') next.underline = {};
  if (t === 'S') next.strike = true;
  if (t === 'SUB') next.subScript = true;
  if (t === 'SUP') next.superScript = true;
  if (css.fontFamily) next.font = css.fontFamily.split(',')[0].replace(/["']/g, '').trim();
  if (css.fontSize) next.size = Math.round(points(css.fontSize) * 2);
  if (hex(css.color)) next.color = hex(css.color);
  if (fill(css.backgroundColor)) next.shading = fill(css.backgroundColor);
  const kids = Array.from(node.childNodes).flatMap((c) => inline(c, next as IRunOptions));
  const href = t === 'A' ? node.getAttribute('href') : null;
  return href && /^(https?|mailto):/i.test(href) ? [new ExternalHyperlink({ link: href, children: kids })] : kids;
}

function picture(img: HTMLImageElement): ParagraphChild[] {
  const m = /^data:image\/(png|jpe?g|gif|bmp);base64,(.+)$/.exec(img.getAttribute('src') ?? '');
  if (!m) return [];
  const natural = img.naturalWidth || 400;
  const width = Math.min(parseFloat(img.style.width) || natural, 640);
  const height = width * ((img.naturalHeight || natural * 0.6) / natural);
  return [new ImageRun({ type: (m[1] === 'jpeg' ? 'jpg' : m[1]) as 'png', data: Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)), transformation: { width, height } })];
}

const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED };
const HEADING = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4];

function para(el: HTMLElement, extra: Record<string, unknown> = {}) {
  const level = /^H([1-4])$/.exec(el.tagName);
  const indent = parseFloat(el.style.marginLeft) || 0;
  return new Paragraph({
    children: Array.from(el.childNodes).flatMap((c) => inline(c, {})),
    alignment: ALIGN[el.style.textAlign as keyof typeof ALIGN],
    heading: level ? HEADING[Number(level[1]) - 1] : undefined,
    indent: indent ? { left: Math.round(indent * 15) } : undefined,
    shading: fill(el.style.backgroundColor),
    border: el.style.borderBottomWidth ? { bottom: { style: BorderStyle.SINGLE, size: Math.max(2, Math.round(points(el.style.borderBottomWidth) * 8)), space: 4, color: hex(el.style.borderBottomColor) ?? '000000' } } : undefined,
    spacing: el.style.marginTop || el.style.marginBottom || el.style.lineHeight
      ? { before: Math.round((parseFloat(el.style.marginTop) || 0) * 15), after: Math.round((parseFloat(el.style.marginBottom) || 0) * 15), line: el.style.lineHeight ? Math.round((parseFloat(el.style.lineHeight) / 1.18) * 240) : undefined }
      : undefined,
    ...extra,
  });
}

function table(el: HTMLTableElement) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: Array.from(el.rows).map((tr) => new TableRow({
      children: Array.from(tr.cells).map((td) => {
        const w = (td.getAttribute('colwidth') ?? '').split(',').reduce((n, v) => n + Number(v || 0), 0);
        return new TableCell({
          columnSpan: td.colSpan, rowSpan: td.rowSpan, shading: fill(td.style.backgroundColor),
          width: w ? { size: w * 15, type: WidthType.DXA } : undefined,
          borders: Object.fromEntries(['top', 'bottom', 'left', 'right'].map((s) => [s, { style: BorderStyle.SINGLE, size: 4, color: '808080' }])),
          children: convert(td),
        });
      }),
    })),
  });
}

let lists = 0;
function list(el: HTMLElement, depth: number): (Paragraph | Table)[] {
  const ordered = el.tagName === 'OL', instance = ++lists;
  return Array.from(el.children).flatMap((li) => Array.from(li.children).flatMap((c) =>
    c.tagName === 'UL' || c.tagName === 'OL' ? list(c as HTMLElement, depth + 1)
      : [para(c as HTMLElement, ordered ? { numbering: { reference: 'ordered', level: depth, instance } } : { bullet: { level: depth } })]));
}

function convert(parent: Element): (Paragraph | Table)[] {
  const out = Array.from(parent.children).flatMap((el): (Paragraph | Table)[] => {
    const e = el as HTMLElement;
    if (e.dataset.pageBreak) return [new Paragraph({ children: [new PageBreak()] })];
    if (e.tagName === 'UL' || e.tagName === 'OL') return list(e, 0);
    if (e.tagName === 'TABLE') return [table(e as HTMLTableElement)];
    if (e.tagName === 'IMG') return [new Paragraph({ children: picture(e as HTMLImageElement) })];
    if (e.tagName === 'BLOCKQUOTE' || e.tagName === 'DIV') return convert(e);
    return [para(e)];
  });
  return out.length ? out : [new Paragraph({})];
}

export async function buildDocx(title: string, html: string, setup: WordPageSetup): Promise<Blob> {
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  await Promise.all(Array.from(body.querySelectorAll('img')).map((i) => i.decode().catch(() => {})));
  const letter = setup.paperSize === 'Letter', landscape = setup.orientation === 'landscape';
  const m = (setup.margins === 'custom' && setup.customMarginsMm) || { top: 25, bottom: 25, left: 25, right: 25 };
  const band = (rich: string | undefined, text: string) => rich
    ? convert(new DOMParser().parseFromString(rich, 'text/html').body)
    : [new Paragraph({ children: [new TextRun(text)] })];
  const doc = new Document({
    title,
    numbering: { config: [{ reference: 'ordered', levels: Array.from({ length: 9 }, (_, level) => ({ level, format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][level % 3], text: `%${level + 1}.`, alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } } })) }] },
    sections: [{
      properties: { page: {
        size: { width: twips(letter ? 215.9 : 210), height: twips(letter ? 279.4 : 297), orientation: landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
        margin: { top: twips(m.top), bottom: twips(m.bottom), left: twips(m.left), right: twips(m.right) },
      } },
      headers: setup.headerText || setup.headerHtml ? { default: new Header({ children: band(setup.headerHtml, setup.headerText) }) } : undefined,
      footers: setup.footerText || setup.footerHtml ? { default: new Footer({ children: band(setup.footerHtml, setup.footerText) }) } : undefined,
      children: convert(body),
    }],
  });
  return Packer.toBlob(doc);
}
