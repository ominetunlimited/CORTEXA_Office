/* The file exactly as it arrived: read only, nothing converted, scaled to the screen. */
import { useEffect, useRef, useState } from 'react';
import { renderAsync } from 'docx-preview';
import { PREVIEW_OPTIONS } from './lib/docxImport';

export default function DocxView({ data, onReady }: { data: ArrayBuffer; onReady?: (host: HTMLElement) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const el = host.current!;
    let observer: ResizeObserver | undefined;
    const fit = () => {
      const pages = el.querySelector<HTMLElement>('.docx-wrapper');
      const page = el.querySelector<HTMLElement>('section.docx');
      if (pages && page) pages.style.setProperty('zoom', String(Math.min(1, (el.clientWidth - 8) / (page.offsetWidth + 60))));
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
    <div ref={host} className="office-original h-full overflow-auto" />
  </>;
}
