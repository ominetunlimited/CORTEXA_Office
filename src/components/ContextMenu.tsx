/* One right-click menu for the whole system. Screens say what can be done with the thing that was clicked; this
   draws it, keeps it on screen, and gives the same menu to a mouse (right-click), a finger (press and hold) and a
   keyboard (the Menu key or Shift+F10). A menu only ever offers what the person could do another way. */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type HTMLAttributes, type KeyboardEvent as ReactKeys, type MouseEvent as ReactMouse, type PointerEvent as ReactPointer } from 'react';
import { createPortal } from 'react-dom';

export interface MenuItem { label: string; onSelect: () => void; hint?: string; disabled?: boolean; danger?: boolean; checked?: boolean }
/** '-' draws a line; a string starting "# " is a small heading. Falsy entries are skipped, so conditions read inline. */
export type MenuEntry = MenuItem | string | false | null | undefined;

interface Open { x: number; y: number; label: string; items: (MenuItem | string)[]; back: HTMLElement | null; key: number }

let current: Open | null = null;
let count = 0;
const listeners = new Set<() => void>();
const set = (next: Open | null) => { current = next; listeners.forEach((l) => l()); };

function tidy(entries: MenuEntry[]) {
  const out: (MenuItem | string)[] = [];
  for (const e of entries) {
    if (!e) continue;
    if (e === '-' && (!out.length || out[out.length - 1] === '-')) continue;
    out.push(e);
  }
  while (out[out.length - 1] === '-') out.pop();
  return out;
}

export function openMenu(x: number, y: number, entries: MenuEntry[], label = 'Actions') {
  const items = tidy(entries);
  if (!items.some((i) => typeof i !== 'string')) return false;
  set({ x, y, label, items, back: document.activeElement as HTMLElement | null, key: ++count });
  return true;
}
export const closeMenu = () => set(null);

/* Where typing matters, the device's own menu (cut, paste, spelling) is the better one. */
const typing = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]');

/** Press-and-hold: one at a time across the page. */
let held: { timer: number; x: number; y: number; fired: number } = { timer: 0, x: 0, y: 0, fired: 0 };
const cancelHold = () => { window.clearTimeout(held.timer); held.timer = 0; };

/**
 * Props that give an element a context menu. `build` runs at the moment of opening, so it sees the thing as it is
 * then; returning nothing leaves the browser's own menu alone.
 */
export function contextMenu(build: (target: HTMLElement) => MenuEntry[] | null | undefined, label?: string): HTMLAttributes<HTMLElement> {
  const show = (target: HTMLElement, x: number, y: number) => openMenu(x, y, build(target) ?? [], label);
  return {
    onContextMenu: (e: ReactMouse<HTMLElement>) => {
      if (e.defaultPrevented || typing(e.target)) return;
      cancelHold();
      if (Date.now() - held.fired < 800) { e.preventDefault(); return; } // the hold already opened it
      /* the Menu key sends no position */
      const r = e.currentTarget.getBoundingClientRect();
      if (show(e.target as HTMLElement, e.clientX || r.left + 12, e.clientY || r.top + 12)) e.preventDefault();
    },
    onKeyDown: (e: ReactKeys<HTMLElement>) => {
      if (!(e.key === 'F10' && e.shiftKey) || typing(e.target)) return;
      const t = e.target as HTMLElement, r = t.getBoundingClientRect();
      if (show(t, r.left + 12, r.bottom - 4)) { e.preventDefault(); e.stopPropagation(); }
    },
    onPointerDown: (e: ReactPointer<HTMLElement>) => {
      if (e.pointerType !== 'touch' || typing(e.target)) return;
      if (!e.isPrimary) { cancelHold(); return; } // a second finger is a pinch, not a long press
      /* events bubble outwards: the innermost menu keeps the hold, or an outer one would cancel it */
      const native = e.nativeEvent as PointerEvent & { menuClaimed?: boolean };
      if (native.menuClaimed) return;
      native.menuClaimed = true;
      cancelHold();
      const target = e.target as HTMLElement, x = e.clientX, y = e.clientY;
      held = { x, y, fired: held.fired, timer: window.setTimeout(() => {
        if (!show(target, x, y)) return;
        held.fired = Date.now();
        /* lifting the finger must not also count as a tap on what is underneath */
        const swallow = (ev: Event) => { ev.preventDefault(); ev.stopPropagation(); };
        window.addEventListener('click', swallow, { capture: true, once: true });
        window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 700);
      }, 550) };
    },
    onPointerMove: (e: ReactPointer<HTMLElement>) => { if (held.timer && Math.hypot(e.clientX - held.x, e.clientY - held.y) > 10) cancelHold(); },
    onPointerUp: cancelHold,
    onPointerCancel: cancelHold,
  };
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function MenuHost() {
  const menu = useSyncExternalStore(subscribe, () => current);
  return menu ? createPortal(<Menu key={menu.key} menu={menu} />, document.body) : null;
}

function Menu({ menu }: { menu: Open }) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const [narrow] = useState(() => window.innerWidth < 560);
  const typed = useRef({ text: '', at: 0 });

  const buttons = () => Array.from(box.current?.querySelectorAll<HTMLButtonElement>('button[role^="menuitem"]:not(:disabled)') ?? []);
  const close = (focusBack = true) => { closeMenu(); if (focusBack) menu.back?.focus?.({ preventScroll: true }); };

  useLayoutEffect(() => {
    const el = box.current!;
    const { width, height } = el.getBoundingClientRect();
    /* the point asked for may be off screen (the foot of a tall page reached by keyboard), so bring it on first */
    const fit = (want: number, size: number, max: number) => { const p = Math.min(Math.max(want, 8), max - 8); return Math.max(8, p + size + 8 > max ? (p - size > 8 ? p - size : max - size - 8) : p); };
    setAt({ left: fit(menu.x, width, window.innerWidth), top: fit(menu.y, height, window.innerHeight) });
  }, [menu]);
  useEffect(() => { if (at || narrow) buttons()[0]?.focus({ preventScroll: true }); }, [at, narrow]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) closeMenu(); };
    /* registered on window in the capture phase so an editor underneath never sees these keys */
    const keys = (e: KeyboardEvent) => {
      const all = buttons(), i = all.indexOf(document.activeElement as HTMLButtonElement);
      const go = (n: number) => all[(n + all.length) % all.length]?.focus();
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowDown') go(i + 1);
      else if (e.key === 'ArrowUp') go(i < 0 ? -1 : i - 1);
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(-1);
      else if (e.key === 'Tab') close();
      else if (e.key === 'Enter' || e.key === ' ') { if (i >= 0) all[i].click(); }
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
        const now = Date.now();
        typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
        const from = typed.current.text.length > 1 ? Math.max(i, 0) : i + 1;
        [...all.slice(from), ...all.slice(0, from)].find((b) => b.dataset.label?.startsWith(typed.current.text))?.focus();
      }
      e.preventDefault(); e.stopPropagation();
    };
    const away = () => closeMenu();
    const scrolled = (e: Event) => { if (!box.current?.contains(e.target as Node)) closeMenu(); };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', keys, true);
    window.addEventListener('resize', away);
    window.addEventListener('blur', away);
    /* not at once: the right-click that opened the menu may itself have scrolled something */
    const t = window.setTimeout(() => window.addEventListener('scroll', scrolled, true), 120);
    return () => {
      document.removeEventListener('pointerdown', outside, true); window.removeEventListener('keydown', keys, true);
      window.removeEventListener('resize', away); window.removeEventListener('blur', away);
      window.clearTimeout(t); window.removeEventListener('scroll', scrolled, true);
    };
  }, [menu]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {narrow && <div className="fixed inset-0 z-[89] bg-black/40" />}
      <div ref={box} role="menu" aria-label={menu.label} onContextMenu={(e) => e.preventDefault()}
        className={narrow
          ? 'fixed inset-x-0 bottom-0 z-[90] max-h-[70vh] overflow-y-auto rounded-t-2xl border-t border-line bg-card p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-2xl'
          : 'fixed z-[90] min-w-[200px] max-w-[300px] max-h-[calc(100vh-16px)] overflow-y-auto rounded-lg border border-line bg-card p-1 shadow-xl'}
        style={narrow ? undefined : at ?? { left: menu.x, top: menu.y, visibility: 'hidden' }}>
        {menu.items.map((item, n) => typeof item === 'string'
          ? item.startsWith('# ')
            ? <p key={n} className="px-2.5 pt-1.5 pb-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">{item.slice(2)}</p>
            : <hr key={n} className="my-1 border-line-soft" />
          : (
            <button key={n} type="button" role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={item.checked} disabled={item.disabled}
              data-label={item.label.toLowerCase()} tabIndex={-1}
              onClick={() => { close(); item.onSelect(); }}
              onPointerEnter={(e) => { if (e.pointerType === 'mouse') e.currentTarget.focus({ preventScroll: true }); }}
              className={`flex w-full items-center gap-3 rounded-md px-2.5 text-left cursor-pointer focus:bg-line-soft focus:outline-none disabled:opacity-40 disabled:cursor-default ${narrow ? 'py-3 text-[15px]' : 'py-1.5 text-[13px]'} ${item.danger ? 'text-clay-700' : 'text-ink'}`}>
              <span className="w-3 shrink-0 text-center" aria-hidden="true">{item.checked ? '✓' : ''}</span>
              <span className="flex-1">{item.label}</span>
              {item.hint && !narrow && <span aria-hidden="true" className="text-[11px] text-ink-faint">{item.hint}</span>}
            </button>
          ))}
      </div>
    </>
  );
}
