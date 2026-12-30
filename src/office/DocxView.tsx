/* The file exactly as it arrived: read only, nothing converted, scaled to the screen. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { renderAsync } from 'docx-preview';
import { PREVIEW_OPTIONS } from './lib/docxImport';
import { usePinchZoom } from './usePinchZoom';

export default function DocxView({ data, onReady }: { data: ArrayBuffer; onReady?: (host: HTMLElement) => void }) {
  const host = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState('');
  const fitted = useRef(1), own = useRef(1);
  const show = (z: number) => host.current?.querySelector<HTMLElement>('.docx-wrapper')?.style.setProperty('zoom', String(fitted.current * z));
  const pinch = usePinchZoom({ value: () => own.current, preview: show, commit: (z) => { own.current = z; }, content: (el) => el.querySelector('.docx-wrapper'), min: 0.5, max: 4 });
  const attach = useCallback((el: HTMLDivElement | null) => { host.current = el; pinch(el); }, [pinch]);
  useEffect(() => {
    const el = host.current!;
    let observer: ResizeObserver | undefined;
    const fit = () => {
      const pages = el.querySelector<HTMLElement>('.docx-wrapper');
      const page = el.querySelector<HTMLElement>('section.docx');
      if (pages && page) { fitted.current = Math.min(1, (el.clientWidth - 8) / (page.offsetWidth + 60)); show(own.current); }
    };
    renderAsync(data.slice(0), el, el, PREVIEW_OPTIONS)
      .then(() => {
        // Word draws bullets with the Symbol and Wingdings fonts, which most devices lack.
        el.querySelectorAll('style').forEach((st) => { st.textContent = (st.textContent ?? '').replace(/[\uf0b7\uf0a7\uf0d8]/g, '•').replace(/font-family:\s*["']?(Symbol|Wingdings)["']?;?/g, ''); });
        fit(); observer = new ResizeObserver(fit); observer.observe(el); onReady?.(el); })
      .catch(() => setError('This file could not be displayed. Download it to open it in Word.'));
    return () => { observer?.disconnect(); el.innerHTML = ''; };
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps -- onReady is only told once per file
  return <>
    {error && <p role="alert" className="p-4 text-sm text-red-700">{error}</p>}
    <div ref={attach} className="office-original h-full overflow-auto" />
  </>;
}
