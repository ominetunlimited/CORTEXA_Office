import { useEffect, useRef, useState } from 'react';

/** Shows a PDF page by page on a canvas, for browsers and Android WebViews that cannot show PDFs themselves. pdf.js is loaded only when this is used. */
export default function PdfPages({ blob }: { blob: Blob }) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  useEffect(() => {
    let live = true; const el = host.current; if (!el) return;
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
        pdfjs.GlobalWorkerOptions.workerSrc = worker;
        const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
        el.replaceChildren();
        const scale = Math.min(2, Math.max(1, (window.devicePixelRatio || 1))) * ((el.clientWidth || 340) / 595);
        for (let i = 1; i <= doc.numPages && live; i++) {
          const page = await doc.getPage(i); const vp = page.getViewport({ scale: scale * (595 / page.getViewport({ scale: 1 }).width) });
          const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
          c.style.cssText = 'width:100%;height:auto;display:block;margin-bottom:8px;background:#fff;border:1px solid #E2E5ED;border-radius:4px';
          c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Page ${i} of ${doc.numPages}`);
          el.appendChild(c); await page.render({ canvasContext: c.getContext('2d')!, viewport: vp }).promise;
        }
        if (live) setState('ready');
      } catch { if (live) setState('failed'); }
    })();
    return () => { live = false; };
  }, [blob]);
  return (
    <div className="p-2">
      {state === 'loading' && <p className="text-[12.5px] text-ink-soft p-2" role="status">Preparing preview…</p>}
      {state === 'failed' && <p className="text-[12.5px] text-clay-700 p-2" role="alert">The preview could not be drawn here. Use Download PDF and open the file.</p>}
      <div ref={host} />
    </div>
  );
}
