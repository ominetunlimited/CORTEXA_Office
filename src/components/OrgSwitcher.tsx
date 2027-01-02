import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { cx } from '../lib/utils';
import { IcChevD } from './icons';

/* Organisation menu for people who belong to more than one. Keyboard use follows the standard
   menu pattern: arrows, Home, End, Escape, Tab. */
export function OrgSwitcher({ label, page }: { label: string; page?: string }) {
  const { org, orgChoices, switchOrganisation } = useStore();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const items = () => Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);
  const close = (refocus: boolean) => { setOpen(false); if (refocus) window.setTimeout(() => trigger.current?.focus(), 0); };
  useEffect(() => {
    if (!open) return;
    const all = items();
    (all.find((i) => i.getAttribute('aria-checked') === 'true') ?? all[0])?.focus();
  }, [open]);

  return (
    <div className="relative min-w-0">
      <button ref={trigger} type="button" title="Switch organisation" aria-haspopup="menu" aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true); } }}
        className="flex items-center gap-1.5 text-[11.5px] text-ink-soft hover:text-ink cursor-pointer min-w-0 max-w-full">
        <span className="truncate max-w-[180px] font-medium text-ink">{label}</span>
        {page && <><span className="opacity-45">/</span><span className="text-ink-faint whitespace-nowrap">{page}</span></>}
        <IcChevD size={12} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div ref={list} role="menu" aria-label="Your organisations" className="absolute left-0 top-7 w-64 card p-1.5 shadow-2xl z-40 anim-pop"
            onKeyDown={(e) => {
              const all = items(); const i = all.indexOf(document.activeElement as HTMLButtonElement);
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
              else if (e.key === 'Tab') close(false);
              else if (e.key === 'ArrowDown') { e.preventDefault(); all[(i + 1) % all.length]?.focus(); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); all[(i - 1 + all.length) % all.length]?.focus(); }
              else if (e.key === 'Home') { e.preventDefault(); all[0]?.focus(); }
              else if (e.key === 'End') { e.preventDefault(); all[all.length - 1]?.focus(); }
            }}>
            {orgChoices.map((c) => (
              <button key={c.id} type="button" role="menuitemradio" aria-checked={c.id === org?.id}
                onClick={() => { setOpen(false); void switchOrganisation(c.id); }}
                className={cx('w-full rounded-[10px] px-3 py-2 text-left text-[12px] cursor-pointer hover:bg-surface-elevated focus:bg-surface-elevated', c.id === org?.id ? 'text-ink font-semibold' : 'text-ink-soft')}>
                <span className="block truncate">{c.name}</span>
                <span className="block text-[10px] text-ink-faint truncate">{c.roleName}{c.id === org?.id ? ' · current' : ''}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
