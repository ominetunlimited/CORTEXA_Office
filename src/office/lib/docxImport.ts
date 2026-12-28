/* Word import that keeps the look. docx-preview resolves styles, themes and numbering the way
   Word does; we read the result back and write it as HTML the editor understands. */
import { renderAsync } from 'docx-preview';
import type { WordPageSetup } from '../types/office';
import { sanitizeHtml } from './wordInterop';

export const PREVIEW_OPTIONS = { inWrapper: true, breakPages: true, useBase64URL: true, ignoreLastRenderedPageBreak: false, experimental: true };

// Metric-compatible fonts we ship, listed after the original name so layout holds where it is missing.
const STAND_IN: Record<string, string> = { calibri: 'Carlito', cambria: 'Caladea', arial: 'Arimo', 'times new roman': 'Tinos', 'courier new': 'Cousine', georgia: 'Gelasio' };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fontStack = (family: string) => {
  const name = family.split(',')[0].replace(/["']/g, '').trim();
  return STAND_IN[name.toLowerCase()] ? `${name}, ${STAND_IN[name.toLowerCase()]}` : name;
};
const painted = (c: string) => !!c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c);
const pt = (px: number) => `${Math.round(px * 0.75 * 2) / 2}pt`;

function runs(node: Node): string {
  if (node.nodeType === 3) {
    const text = node.textContent ?? '';
    const el = node.parentElement;
    if (!text || !el) return '';
    const s = getComputedStyle(el);
    let under = false, strike = false, mark = '', sub = false, sup = false;
    for (let a: HTMLElement | null = el; a && !/^(P|H[1-6]|TD|ARTICLE)$/.test(a.tagName); a = a.parentElement) {
      const c = getComputedStyle(a);
      under ||= c.textDecorationLine.includes('underline');
      strike ||= c.textDecorationLine.includes('line-through');
      if (!mark && painted(c.backgroundColor)) mark = c.backgroundColor;
      sub ||= a.tagName === 'SUB' || c.verticalAlign === 'sub';
      sup ||= a.tagName === 'SUP' || c.verticalAlign === 'super';
    }
    const size = parseFloat(s.fontSize);
    let out = `<span style="font-family: ${esc(fontStack(s.fontFamily))}; font-size: ${pt(size)}; color: ${s.color}">${esc(text).replace(/\t/g, '&emsp;&emsp;')}</span>`;
    if (mark) out = `<mark style="background-color: ${mark}">${out}</mark>`;
    if (Number(s.fontWeight) >= 600) out = `<strong>${out}</strong>`;
    if (s.fontStyle === 'italic') out = `<em>${out}</em>`;
    if (under) out = `<u>${out}</u>`;
    if (strike) out = `<s>${out}</s>`;
    if (sub) out = `<sub>${out}</sub>`;
    if (sup) out = `<sup>${out}</sup>`;
    const link = el.closest('a[href]');
    return link ? `<a href="${esc(link.getAttribute('href')!)}">${out}</a>` : out;
  }
  if (!(node instanceof HTMLElement)) return '';
  if (node.tagName === 'BR') return '<br>';
  if (node.tagName === 'IMG') return image(node as HTMLImageElement);
  return Array.from(node.childNodes).map(runs).join('');
}

const image = (img: HTMLImageElement) => {
  const w = Math.round((img.parentElement?.getBoundingClientRect().width || img.getBoundingClientRect().width || img.width));
  return `<img src="${esc(img.src)}"${w ? ` style="width: ${w}px"` : ''}>`;
};

function paragraphStyle(el: HTMLElement) {
  const s = getComputedStyle(el);
  const align = s.textAlign === 'start' ? '' : s.textAlign === 'end' ? 'right' : s.textAlign;
  const indent = parseFloat(s.marginLeft) || 0;
  return [align && `text-align: ${align}`, indent >= 14 && `margin-left: ${Math.round(indent)}px`, painted(s.backgroundColor) && `background-color: ${s.backgroundColor}`].filter(Boolean).join('; ');
}

/** Spacing as Word laid it out, written on every block so the editor's own defaults cannot move things. */
function spacing(el: HTMLElement) {
  const s = getComputedStyle(el);
  const size = parseFloat((el.querySelector('span') ? getComputedStyle(el.querySelector('span')!) : s).fontSize);
  // Word's "single" is the font's natural line, about 1.17 times its size; the preview declares it as 1.
  const lh = Math.round((s.lineHeight === 'normal' ? 1 : parseFloat(s.lineHeight) / parseFloat(s.fontSize)) * 117) / 100;
  const indent = parseFloat(s.textIndent) || 0, right = parseFloat(s.marginRight) || 0;
  return [`margin-top: ${parseFloat(s.marginTop) || 0}px`, `margin-bottom: ${parseFloat(s.marginBottom) || 0}px`, `line-height: ${lh}`, `font-size: ${pt(size)}`, `font-family: ${fontStack(getComputedStyle(el.querySelector('span') ?? el).fontFamily).replace(/"/g, '')}`,
    parseFloat(s.borderBottomWidth) > 0 && `border-bottom: ${s.borderBottomWidth} solid ${s.borderBottomColor}`,
    indent && `text-indent: ${Math.round(indent)}px`, right && `margin-right: ${Math.round(right)}px`].filter(Boolean).join('; ');
}

function paragraph(el: HTMLElement): string {
  const pictures = Array.from(el.querySelectorAll('img'));
  const cls = el.className.toLowerCase();
  const level = /(?:^|[_ -])title\b/.test(cls) ? 1 : Number(/heading(\d)/.exec(cls)?.[1] ?? 0);
  const tag = level ? `h${Math.min(level, 4)}` : 'p';
  const style = [paragraphStyle(el), spacing(el)].filter(Boolean).join('; ');
  const text = Array.from(el.childNodes).filter((n) => !(n instanceof HTMLElement && n.querySelector('img') && !n.textContent)).map(runs).join('');
  const block = text || !pictures.length ? `<${tag}${style ? ` style="${style}"` : ''}>${text}</${tag}>` : '';
  return pictures.map(image).join('') + block;
}

const numbering = (el: Element) => /docx-num-(\d+)-(\d+)/.exec(el.className);

function table(el: HTMLTableElement): string {
  const widths = Array.from(el.querySelectorAll(':scope > colgroup > col')).map((c) => Math.round(parseFloat((c as HTMLElement).style.width) * (((c as HTMLElement).style.width.endsWith('pt')) ? 4 / 3 : 1)) || 0);
  const rows = Array.from(el.rows).map((tr) => {
    let col = 0;
    return `<tr>${Array.from(tr.cells).map((td) => {
      const at = col; col += td.colSpan;
      if (getComputedStyle(td).display === 'none') return '';
      const bg = getComputedStyle(td).backgroundColor;
      const w = widths.slice(at, at + td.colSpan);
      return `<td colspan="${td.colSpan}" rowspan="${td.rowSpan}"${w.length && w.every(Boolean) ? ` colwidth="${w.join(',')}"` : ''}${painted(bg) ? ` style="background-color: ${bg}"` : ''}>${blocks(td) || '<p></p>'}</td>`;
    }).join('')}</tr>`;
  });
  return `<table><tbody>${rows.join('')}</tbody></table>`;
}

function blocks(parent: Element): string {
  let out = '';
  const open: string[] = [];
  const closeTo = (depth: number) => { while (open.length > depth) out += `</li></${open.pop()}>`; };
  for (const el of Array.from(parent.children) as HTMLElement[]) {
    const num = el.tagName === 'P' ? numbering(el) : null;
    if (num) {
      const depth = Number(num[2]) + 1;
      const kind = /counter/.test(getComputedStyle(el, '::before').content) ? 'ol' : 'ul';
      closeTo(depth);
      if (open.length === depth && open[depth - 1] !== kind) closeTo(depth - 1); // a numbered list straight after bullets is a new list
      if (open.length === depth) out += '</li><li>';
      while (open.length < depth) { out += `<${kind}><li>`; open.push(kind); }
      // Word does not add its paragraph gap between items of one list.
      const next = el.nextElementSibling ? numbering(el.nextElementSibling) : null;
      const prev = el.previousElementSibling ? numbering(el.previousElementSibling) : null;
      let style = spacing(el);
      if (next?.[1] === num[1]) style = style.replace(/margin-bottom: [^;]+/, 'margin-bottom: 0px');
      if (prev?.[1] === num[1]) style = style.replace(/margin-top: [^;]+/, 'margin-top: 0px');
      out += `<p style="${style}">${runs(el)}</p>`;
      continue;
    }
    closeTo(0);
    if (el.tagName === 'P') out += paragraph(el);
    else if (el.tagName === 'TABLE') out += table(el as HTMLTableElement);
    else out += blocks(el);
  }
  closeTo(0);
  return out;
}

const MM = 25.4 / 96;

export async function importDocx(data: ArrayBuffer, base: WordPageSetup): Promise<{ html: string; pageSetup: WordPageSetup }> {
  const stage = document.createElement('div');
  // Off screen but laid out, so computed styles are real. Forced black-on-white whatever the app theme.
  stage.style.cssText = 'position:fixed;left:-20000px;top:0;width:1200px;color:#000;background:#fff';
  document.body.appendChild(stage);
  try {
    await renderAsync(data, stage, stage, PREVIEW_OPTIONS);
    const pages = Array.from(stage.querySelectorAll<HTMLElement>('section.docx'));
    const html = pages.map((p) => blocks(p.querySelector(':scope > article') ?? p)).join('<div data-page-break="true"></div>');
    let pageSetup = base;
    if (pages[0]) {
      const s = getComputedStyle(pages[0]);
      const w = parseFloat(s.width) * MM, h = parseFloat(s.minHeight) * MM;
      const side = (v: string) => Math.round(parseFloat(v) * MM);
      const part = (name: 'header' | 'footer') => {
        const el = pages[0].querySelector(`:scope > ${name}`);
        return { [`${name}Text`]: el?.textContent?.trim() ?? '', [`${name}Html`]: el && (el.textContent?.trim() || el.querySelector('img')) ? sanitizeHtml(blocks(el)) : '' };
      };
      pageSetup = {
        ...base,
        paperSize: Math.abs(Math.min(w, h) - 216) < 3 ? 'Letter' : 'A4',
        orientation: w > h ? 'landscape' : 'portrait',
        margins: 'custom' as WordPageSetup['margins'],
        customMarginsMm: { top: side(s.paddingTop), bottom: side(s.paddingBottom), left: side(s.paddingLeft), right: side(s.paddingRight) },
        ...part('header'),
        ...part('footer'),
        imported: true,
      };
    }
    return { html: sanitizeHtml(html), pageSetup };
  } finally {
    stage.remove();
  }
}
