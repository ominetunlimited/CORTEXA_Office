import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { ORG_BRANDING_EVENT, loadOrgBranding, resolveOrgLogo } from '../lib/org-branding';
import { IcChevD, IcShield } from './icons';

/* Compact organisation identity: logo, name, descriptor. The menu shows the
   organisation this account belongs to. Accounts currently belong to one
   organisation, so there is no switch action until multi-organisation
   membership exists in the data layer.                                   */
export function OrgIdentity() {
  const { org, canUser, nav } = useStore();
  const [open, setOpen] = useState(false);
  const [brandTick, setBrandTick] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onBrand = () => setBrandTick((t) => t + 1);
    window.addEventListener(ORG_BRANDING_EVENT, onBrand);
    return () => window.removeEventListener(ORG_BRANDING_EVENT, onBrand);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (!org) return null;
  void brandTick;
  const brand = loadOrgBranding();
  const logoSrc = resolveOrgLogo(org);
  const displayName = brand.name || org.name;
  const descriptor = brand.desc || [org.type, org.country].filter(Boolean).join(' · ');
  const canAdmin = canUser('manageOrg');

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}
        className="flex items-center gap-2.5 max-w-[300px] rounded-xl border border-line bg-card px-2.5 py-1.5 cursor-pointer hover:border-pine-300 transition-colors text-left">
        {logoSrc
          ? <img src={logoSrc} alt="" className="size-9 rounded-lg object-contain bg-white border border-line-soft shrink-0" />
          : <span aria-hidden className="size-9 rounded-lg grid place-items-center text-white text-[12px] font-bold shrink-0" style={{ background: brand.accent || org.brand?.primary || '#0A72C2' }}>{org.logoInitials}</span>}
        <span className="min-w-0">
          <span className="block text-[13px] font-semibold text-ink truncate">{displayName}</span>
          <span className="block text-[10.5px] text-ink-faint truncate">{descriptor}</span>
        </span>
        <IcChevD size={14} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 mt-2 w-[280px] z-40 card p-3 shadow-lg anim-pop">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-ink-faint mb-1.5">Your organisation</p>
          <p className="text-[13px] font-semibold text-ink">{org.name}</p>
          <p className="text-[11.5px] text-ink-soft mt-0.5">{descriptor}</p>
          {org.email && <p className="text-[11.5px] text-ink-faint mt-1.5 truncate">{org.email}</p>}
          <p className="text-[11px] text-ink-faint mt-2 leading-relaxed">Other organisations you are invited to will be listed here.</p>
          {canAdmin && (
            <button role="menuitem" onClick={() => { setOpen(false); nav({ name: 'admin' }); }}
              className="mt-3 w-full btn-ghost justify-center"><IcShield size={14} /> Organisation settings</button>
          )}
        </div>
      )}
    </div>
  );
}
