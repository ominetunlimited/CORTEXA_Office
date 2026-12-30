/* The stored PDF, every page, drawn as it is. Nothing is converted or changed. */
import { useEffect, useRef, useState } from 'react';
import { getPdfInfo, renderPdfPageToCanvas } from './lib/pdfEngine';
import { usePinchZoom } from './usePinchZoom';

export default function PdfView({ bytes }: { bytes: Uint8Array }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const zoom = useRef(1);
  const show = (z: number) => { const el = host.current; if (el) { el.style.width = `${z * 100}%`; el.style.setProperty('--z', String(z)); } };
  const pinch = usePinchZoom({ value: () => zoom.current, preview: show, commit: (z) => { zoom.current = z; }, content: () => host.current, min: 0.5 });
  useEffect(() => {
    let live = true;
    const el = host.current!;
    (async () => {
      const { pageCount } = await getPdfInfo(bytes.slice(0));
      for (let n = 1; n <= pageCount && live; n++) {
        const canvas = document.createElement('canvas');
        await renderPdfPageToCanvas(bytes.slice(0), n, canvas, 1.6);
        canvas.className = 'office-pdf-page';
        canvas.style.cssText = 'display:block;width:100%;max-width:calc(900px * var(--z, 1));height:auto;margin:0 auto 12px;background:#fff';
        if (live) el.appendChild(canvas);
      }
    })().catch(() => live && setError('This PDF could not be displayed. It may be damaged or password protected.'));
    return () => { live = false; el.innerHTML = ''; zoom.current = 1; el.style.width = ''; el.style.removeProperty('--z'); };
  }, [bytes]);
  return <div ref={pinch} className="h-full overflow-auto p-2 md:p-4">{error && <p role="alert" className="text-sm text-red-700">{error}</p>}<div ref={host} /></div>;
}
