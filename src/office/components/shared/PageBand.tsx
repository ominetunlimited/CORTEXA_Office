/* The header or footer, edited directly on the page. Ctrl+B, I and U work inside it. */
import { useEffect, useRef } from 'react';
import { sanitizeHtml } from '../../lib/wordInterop';

export const textToHtml = (text?: string) => (text ? `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>` : '');

export function PageBand({ label, html, readOnly, onChange }: { label: 'Header' | 'Footer'; html: string; readOnly: boolean; onChange: (html: string, text: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current!;
    if (document.activeElement !== el) el.innerHTML = sanitizeHtml(html); // never rewrite under the cursor
  }, [html]);
  return (
    <div ref={box} role="textbox" aria-label={label} aria-readonly={readOnly} data-placeholder={readOnly ? '' : `Click to add a ${label.toLowerCase()}`}
      contentEditable={!readOnly} suppressContentEditableWarning
      onInput={(e) => onChange(sanitizeHtml(e.currentTarget.innerHTML), e.currentTarget.textContent ?? '')}
      className={`cortexa-band cortexa-prose ${label === 'Header' ? 'mb-3' : 'mt-6'}`} />
  );
}
