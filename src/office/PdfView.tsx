/* The stored PDF, every page, drawn as it is. Nothing is converted or changed. */
import { useEffect, useRef, useState } from 'react';
import { getPdfInfo, renderPdfPageToCanvas } from './lib/pdfEngine';

export default function PdfView({ bytes }: { bytes: Uint8Array }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    const el = host.current!;
    (async () => {
      const { pageCount } = await getPdfInfo(bytes.slice(0));
      for (let n = 1; n <= pageCount && live; n++) {
        const canvas = document.createElement('canvas');
        await renderPdfPageToCanvas(bytes.slice(0), n, canvas, 1.6);
        canvas.className = 'office-pdf-page';
        canvas.style.cssText = 'display:block;width:100%;max-width:900px;height:auto;margin:0 auto 12px;background:#fff';
        if (live) el.appendChild(canvas);
      }
    })().catch(() => live && setError('This PDF could not be displayed. It may be damaged or password protected.'));
    return () => { live = false; el.innerHTML = ''; };
  }, [bytes]);
  return <div className="h-full overflow-auto p-2 md:p-4">{error && <p role="alert" className="text-sm text-red-700">{error}</p>}<div ref={host} /></div>;
}
