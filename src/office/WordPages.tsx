/* A Word document drawn as its real pages, for reading only. Same content list and page engine as the editor. */
import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import { wordContent } from './components/word/wordContent';
import { Pagination, type PageSpec, type PageState } from './components/word/pagination';
import { textToHtml } from './components/shared/PageBand';
import { sanitizeHtml } from './lib/wordInterop';
import { MARGIN_PRESETS_MM, MM_TO_PX, resolveFontOption, resolvePaperDimensions } from './data/officeStandards';
import { DEFAULT_WORD_PAGE_SETUP } from './data/templates';
import type { WordPageSetup } from './types/office';
import { usePinchZoom } from './usePinchZoom';
import './office.css';

function read(body: string): { html: string; setup: WordPageSetup } {
  try {
    const x = JSON.parse(body);
    if (typeof x.html === 'string') return { html: x.html, setup: { ...DEFAULT_WORD_PAGE_SETUP, ...x.pageSetup } };
  } catch { /* plain text */ }
  return { html: body.split('\n').map(textToHtml).map((p) => p || '<p></p>').join(''), setup: DEFAULT_WORD_PAGE_SETUP };
}

export default function WordPages({ body, onPages }: { body: string; onPages?: (n: number) => void }) {
  const [{ html, setup }] = useState(() => read(body));
  const dim = resolvePaperDimensions(setup.paperSize, setup.orientation);
  const mm = setup.margins === 'custom' && setup.customMarginsMm ? setup.customMarginsMm : MARGIN_PRESETS_MM[setup.margins === 'custom' ? 'normal' : setup.margins] || MARGIN_PRESETS_MM.normal;
  const px = (v: number) => Math.round(v * MM_TO_PX);
  const paginated = (setup.columns ?? 1) <= 1;
  const header = sanitizeHtml(setup.headerHtml ?? textToHtml(setup.headerText));
  const footer = sanitizeHtml(setup.footerHtml ?? textToHtml(setup.footerText));
  const spec: PageSpec = { on: paginated, pageHeight: dim.pxH, top: px(mm.top), bottom: px(mm.bottom), left: px(mm.left), right: px(mm.right), header, footer, pageNumbers: !!setup.showPageNumbers };
  const [paging, setPaging] = useState<PageState>({ pages: 1, breaks: [], bodyHeight: 0, lastFill: 0 });
  const editor = useEditor({
    extensions: [Pagination.configure({ spec: () => spec, onPages: setPaging }), ...wordContent()],
    content: sanitizeHtml(html),
    editable: false,
    editorProps: { attributes: { class: 'cortexa-prose', lang: 'en-GB' } },
  });
  useEffect(() => { onPages?.(paging.pages); }, [paging.pages]); // eslint-disable-line react-hooks/exhaustive-deps

  /* fit the sheet to the width there is; the person's own zoom is on top of that */
  const surface = useRef<HTMLDivElement | null>(null), sheet = useRef<HTMLDivElement>(null);
  const fit = useRef(1), own = useRef(1);
  const show = (z: number) => { if (sheet.current) sheet.current.style.zoom = String(fit.current * z); };
  const pinch = usePinchZoom({ value: () => own.current, preview: show, commit: (z) => { own.current = z; }, content: () => sheet.current, min: 0.6, max: 4 });
  useEffect(() => {
    const el = surface.current!;
    const measure = () => { if (!el.clientWidth) return; fit.current = Math.min(1, (el.clientWidth - 24) / dim.pxW); show(own.current); };
    const sizes = new ResizeObserver(measure); sizes.observe(el); measure();
    return () => sizes.disconnect();
  }, [dim.pxW]); // eslint-disable-line react-hooks/exhaustive-deps
  const attach = useRef((el: HTMLDivElement | null) => { surface.current = el; pinch(el); }).current;

  return (
    <div ref={attach} tabIndex={0} aria-label="Document pages" data-testid="preview-pages" className="h-full overflow-auto bg-line-soft p-3">
      <div ref={sheet} dir={setup.textDirection || 'ltr'}
        className={`cx-preview-paper cortexa-word-shell ${paginated ? 'cx-paged' : ''} ${setup.imported ? 'cortexa-imported' : ''} ${setup.theme ? `cortexa-theme-${setup.theme}` : ''} relative mx-auto shadow`}
        style={{ width: dim.pxW, minHeight: dim.pxH, overflow: paginated ? 'clip' : undefined, backgroundColor: setup.pageBgColor || '#FFFFFF', fontFamily: resolveFontOption(setup.fontFamily).cssStack,
          paddingTop: spec.top, paddingBottom: spec.bottom, paddingLeft: spec.left, paddingRight: spec.right, columnCount: setup.columns, textIndent: setup.firstLineIndentMm ? px(setup.firstLineIndentMm) : undefined }}>
        <div aria-label="Header" className="cortexa-band cortexa-prose mb-3" dangerouslySetInnerHTML={{ __html: header }} />
        <div className="relative">
          <EditorContent editor={editor} />
          {paginated && <div aria-hidden="true" style={{ height: paging.lastFill }} />}
        </div>
        {paginated && setup.showPageNumbers && <span aria-hidden="true" className="cx-num" style={{ bottom: Math.max(4, spec.bottom / 2 - 8) }}>Page {paging.pages}</span>}
        <div aria-label="Footer" className="cortexa-band cortexa-prose mt-6" dangerouslySetInnerHTML={{ __html: footer }} />
      </div>
    </div>
  );
}
