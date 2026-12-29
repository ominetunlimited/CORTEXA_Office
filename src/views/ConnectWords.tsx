/* Selected words in a Word, text or CSV file: choosing them, and showing the ones already commented on.
   A position is counted in characters from the start of the shown text. The file is one immutable version, so it
   does not move; if a future renderer counts differently, the quoted words are searched for instead. */
import { useEffect, useState } from 'react';
import type { TextAnchor } from '../lib/connect-service';

export interface WordMark extends TextAnchor { id: string; n: number; resolved: boolean }
export interface Words { start: number; quote: string }

const textNodes = (host: HTMLElement) => {
  const walk = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, {
    acceptNode: (t) => (t.parentElement?.closest('style,script') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const out: Text[] = [];
  while (walk.nextNode()) out.push(walk.currentNode as Text);
  return out;
};

function unwrap(host: HTMLElement) {
  host.querySelectorAll('mark[data-connect]').forEach((m) => {
    m.querySelector(':scope > sup[data-connect-n]')?.remove();
    m.replaceWith(...Array.from(m.childNodes));
  });
  host.normalize();
}

function paint(host: HTMLElement, mark: WordMark, picked: boolean, onPick: (id: string) => void) {
  /* number labels from marks already painted are not part of the file's text */
  const nodes = textNodes(host).filter((t) => !t.parentElement?.hasAttribute('data-connect-n'));
  const all = nodes.map((t) => t.data).join('');
  let start = all.startsWith(mark.quote, mark.start) ? mark.start : all.indexOf(mark.quote);
  if (start < 0) return;
  const end = start + mark.quote.length;
  let at = 0;
  let labelled = false;
  for (const node of nodes) {
    const from = Math.max(start - at, 0), to = Math.min(end - at, node.length);
    at += node.length;
    if (to <= from) continue;
    const range = document.createRange();
    range.setStart(node, from); range.setEnd(node, to);
    const el = document.createElement('mark');
    el.dataset.connect = mark.id;
    el.className = `cn-words${mark.resolved ? ' cn-words-done' : ''}${picked ? ' cn-words-picked' : ''}`;
    el.onclick = () => onPick(mark.id);
    range.surroundContents(el);
    if (!labelled) {
      labelled = true;
      el.id = `mark-${mark.id}`;
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', `Mark ${mark.n}${mark.resolved ? ', resolved' : ''}: ${mark.quote.slice(0, 80)}`);
      el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(mark.id); } };
      const n = document.createElement('sup');
      n.dataset.connectN = '';
      n.textContent = String(mark.n);
      n.className = 'cn-words-n';
      el.prepend(n);
    }
  }
}

/** Draws the marks over `host` once its text is there, and reports what the reader has selected in it. */
export function useWords(host: HTMLElement | null, marks: WordMark[], picked: string | null, focus: string | null, onPick: (id: string) => void) {
  const [selected, setSelected] = useState<Words | null>(null);
  const key = JSON.stringify([marks, picked]);
  useEffect(() => {
    if (!host) return;
    unwrap(host);
    [...marks].sort((a, b) => a.start - b.start).forEach((m) => paint(host, m, m.id === picked, onPick));
    return () => unwrap(host);
  }, [host, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (host && focus) document.getElementById(`mark-${focus}`)?.scrollIntoView({ block: 'center' });
  }, [host]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setSelected(null);
    if (!host) return;
    const read = () => {
      const s = window.getSelection();
      if (!s || s.isCollapsed || !s.rangeCount) return;
      const r = s.getRangeAt(0);
      if (!host.contains(r.startContainer) || !host.contains(r.endContainer)) return;
      let at = 0, from = -1, to = -1, all = '';
      for (const node of textNodes(host)) {
        if (node.parentElement?.hasAttribute('data-connect-n')) continue;
        if (r.intersectsNode(node)) {
          if (from < 0) from = at + (node === r.startContainer ? r.startOffset : 0);
          to = at + (node === r.endContainer ? r.endOffset : node.length);
        }
        all += node.data;
        at += node.length;
      }
      if (from < 0 || to <= from) return;
      const raw = all.slice(from, to);
      const quote = raw.trim();
      if (quote) setSelected({ start: from + raw.indexOf(quote), quote });
    };
    document.addEventListener('selectionchange', read);
    /* Touching the document again starts a new choice; pressing the button outside it must not lose the old one. */
    const reset = () => setSelected(null);
    host.addEventListener('pointerdown', reset);
    return () => { document.removeEventListener('selectionchange', read); host.removeEventListener('pointerdown', reset); };
  }, [host]);
  return { selected, clear: () => { setSelected(null); window.getSelection()?.removeAllRanges(); } };
}
