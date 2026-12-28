/* The correction menu, and the dictionary and thesaurus panel. */
import { useEffect, useRef, useState } from 'react';
import { learn, loadSpeller, lookup, type Sense } from './lexicon';
import type { ProofTarget } from './extension';

export function ProofMenu() {
  const [target, setTarget] = useState<ProofTarget | null>(null);
  const [options, setOptions] = useState<string[] | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const t = (e as CustomEvent<ProofTarget>).detail;
      setTarget(t); setOptions(null);
      void loadSpeller().then((s) => setOptions(s.suggest(t.word).slice(0, 7)));
    };
    const off = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as HTMLElement).closest('[data-proof-menu]')) setTarget(null); };
    window.addEventListener('cortexa:proof', on); window.addEventListener('pointerdown', off); window.addEventListener('keydown', off);
    return () => { window.removeEventListener('cortexa:proof', on); window.removeEventListener('pointerdown', off); window.removeEventListener('keydown', off); };
  }, []);
  if (!target) return null;
  const pick = (w: string) => { target.replace(w); setTarget(null); };
  return (
    <div data-proof-menu role="menu" aria-label="Spelling" className="card fixed z-[80] w-56 p-1 text-sm shadow-xl" style={{ left: Math.min(target.x, window.innerWidth - 232), top: Math.min(target.y + 4, window.innerHeight - 320) }}>
      <p className="px-2 py-1 text-xs text-ink-soft">“{target.word}”</p>
      {options === null && <p className="px-2 py-1 text-xs">Looking…</p>}
      {options?.length === 0 && <p className="px-2 py-1 text-xs">No suggestions</p>}
      {options?.map((o) => <button key={o} role="menuitem" className="block w-full rounded px-2 py-1 text-left font-semibold hover:bg-line-soft" onClick={() => pick(o)}>{o}</button>)}
      <button role="menuitem" className="mt-1 block w-full border-t border-line px-2 py-1 text-left text-xs" onClick={() => { void learn(target.word).then(target.recheck); setTarget(null); }}>Add to dictionary</button>
    </div>
  );
}

export function WordFinder({ initial }: { initial: string }) {
  const [q, setQ] = useState(initial);
  const [result, setResult] = useState<{ word: string; senses: Sense[] } | null>(null);
  const range = useRef(window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0).cloneRange() : null);
  const search = (w: string) => { setQ(w); if (w.trim()) void lookup(w).then(setResult); };
  useEffect(() => { if (initial) search(initial); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const use = (w: string) => {
    // Puts the synonym where the looked-up word was selected.
    const r = range.current;
    if (!r || r.collapsed) return;
    const host = (r.startContainer.parentElement as HTMLElement | null)?.closest<HTMLElement>('[contenteditable=true]');
    if (!host) return;
    host.focus(); const s = window.getSelection()!; s.removeAllRanges(); s.addRange(r); document.execCommand('insertText', false, w);
  };
  return (
    <div className="space-y-2">
      <form onSubmit={(e) => { e.preventDefault(); search(q); }} className="flex gap-1">
        <input className="input min-w-0 flex-1" aria-label="Word to look up" placeholder="Look up a word" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn-primary btn-sm">Find</button>
      </form>
      {result && !result.senses.length && <p className="text-xs">No entry for “{result.word}”.</p>}
      {result?.senses.map(([pos, meaning, synonyms], i) => (
        <div key={i} className="border-t border-line pt-1">
          <p className="text-xs"><b>{result.word}</b> <i className="text-ink-soft">{pos}</i>. {meaning}</p>
          <div className="flex flex-wrap gap-1 pt-1">{synonyms.map((s) => <button key={s} className="rounded border border-line px-1.5 py-0.5 text-xs" title="Use this word" onClick={() => use(s)}>{s}</button>)}</div>
        </div>
      ))}
      <p className="text-[10px] text-ink-soft">Meanings and synonyms: WordNet, Princeton University.</p>
    </div>
  );
}
