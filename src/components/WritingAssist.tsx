/* "Check writing" for every multi-line box in CORTEXA: spelling and rule-based grammar, on this device only. */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface Fix { start: number; end: number; original: string; options: string[]; message: string }

async function review(text: string): Promise<Fix[]> {
  const [{ loadSpeller, isCorrect }, { analyzeWriting }] = await Promise.all([import('../office/proofing/lexicon'), import('../office/lib/writingIntelligence')]);
  const fixes: Fix[] = [];
  const speller = await loadSpeller().catch(() => null);
  if (speller) for (const m of text.matchAll(/[A-Za-zÀ-ÿ]+(?:['’][A-Za-z]+)*/g)) {
    const around = `${text[m.index! - 1] ?? ''}${text[m.index! + m[0].length] ?? ''}`;
    if (/[\d@/_]/.test(around) || isCorrect(speller, m[0])) continue;
    fixes.push({ start: m.index!, end: m.index! + m[0].length, original: m[0], options: speller.suggest(m[0]).slice(0, 4), message: 'Spelling' });
    if (fixes.length >= 30) break;
  }
  for (const i of analyzeWriting(text).issues) {
    if (i.category === 'spelling' || fixes.some((f) => i.startIndex < f.end && i.endIndex > f.start)) continue;
    fixes.push({ start: i.startIndex, end: i.endIndex, original: text.slice(i.startIndex, i.endIndex), options: i.suggestion && i.suggestion !== i.original ? [i.suggestion] : [], message: i.message });
  }
  return fixes.sort((a, b) => a.start - b.start).slice(0, 40);
}

/** React only notices a programmatic change made through the native setter followed by an input event. */
function replace(box: HTMLTextAreaElement, fix: Fix, value: string) {
  if (box.value.slice(fix.start, fix.end) !== fix.original) return; // the text moved on since the check
  const next = box.value.slice(0, fix.start) + value + box.value.slice(fix.end);
  if (box.maxLength > 0 && next.length > box.maxLength) return;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, next);
  box.dispatchEvent(new Event('input', { bubbles: true }));
}

export function WritingAssist() {
  const [box, setBox] = useState<HTMLTextAreaElement | null>(null);
  const [fixes, setFixes] = useState<Fix[] | null | 'busy'>(null);
  const [, moved] = useState(0);
  useEffect(() => {
    const focus = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-writing-assist]')) return;
      setBox(t instanceof HTMLTextAreaElement && !t.readOnly && !t.disabled && !t.closest('[data-no-assist]') ? t : null);
      setFixes(null);
    };
    const shift = () => moved((n) => n + 1);
    document.addEventListener('focusin', focus); window.addEventListener('scroll', shift, true); window.addEventListener('resize', shift);
    return () => { document.removeEventListener('focusin', focus); window.removeEventListener('scroll', shift, true); window.removeEventListener('resize', shift); };
  }, []);
  if (!box?.isConnected || box.value.trim().length < 3) return box ? <Watch box={box} onText={() => moved((n) => n + 1)} /> : null;
  const at = box.getBoundingClientRect();
  const run = async () => { setFixes('busy'); setFixes(await review(box.value).catch(() => [])); };
  const apply = async (f: Fix, v: string) => { replace(box, f, v); box.focus(); await run(); };
  return <>
    <Watch box={box} onText={() => { setFixes(null); moved((n) => n + 1); }} />
    {createPortal(
      <div data-writing-assist className="fixed z-[85]" style={{ right: Math.max(8, window.innerWidth - at.right), top: Math.min(at.bottom + 2, window.innerHeight - 40) }} onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" className="card px-2 py-0.5 text-xs font-semibold shadow" onClick={() => (fixes ? setFixes(null) : void run())}>{fixes ? 'Hide checks' : 'Check writing'}</button>
        {fixes && <div className="card absolute right-0 mt-1 max-h-60 w-72 overflow-auto p-2 text-xs shadow-xl" role="region" aria-label="Writing checks">
          {fixes === 'busy' ? <p>Checking…</p> : !fixes.length ? <p>No spelling or grammar points found.</p> : fixes.map((f, i) => (
            <div key={i} className="border-b border-line py-1 last:border-0">
              <p><b>{f.original}</b> <span className="text-ink-soft">{f.message}</span></p>
              <div className="flex flex-wrap gap-1">{f.options.map((o) => <button type="button" key={o} className="rounded border border-line px-1.5 font-semibold" onClick={() => void apply(f, o)}>{o}</button>)}</div>
            </div>
          ))}
        </div>}
      </div>, document.body)}
  </>;
}

function Watch({ box, onText }: { box: HTMLTextAreaElement; onText: () => void }) {
  useEffect(() => { box.addEventListener('input', onText); return () => box.removeEventListener('input', onText); });
  return null;
}
