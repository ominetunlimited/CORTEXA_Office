import React, { useEffect, useState } from 'react';
import { BrandHorizontal } from './brand';
import '../launch.css';

/* Opening sequence (approved Welcome-Onboarding-05 design): the CORTEXA lockup
   rises on deep navy, a brand-colour rule draws beneath it, and the workspace
   "prepares". Shown once per browser session, skippable by button, tap or
   Escape/Enter/Space, and omitted for people who prefer reduced motion. It
   only covers the screen; the application keeps loading underneath. The
   customer's own logo never appears here: CORTEXA is the persistent identity. */

const KEY = 'cortexa.launched';
/* decided once per page load so a re-mount can never replay or cut it short */
let pending: boolean | null = null;

function wantsLaunch(): boolean {
  if (pending !== null) return pending;
  let seen = false;
  try { seen = !!window.sessionStorage.getItem(KEY); } catch { /* storage blocked: still fine to play */ }
  pending = !seen && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return pending;
}

export function LaunchScreen() {
  const [active, setActive] = useState(wantsLaunch);
  const [out, setOut] = useState(false);

  const finish = () => {
    pending = false;
    try { window.sessionStorage.setItem(KEY, '1'); } catch { /* ignore */ }
    setOut(true);
    window.setTimeout(() => setActive(false), 650);
  };

  useEffect(() => {
    if (!active) return;
    const t = window.setTimeout(finish, 3700);
    const onKey = (e: KeyboardEvent) => { if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); finish(); } };
    window.addEventListener('keydown', onKey);
    return () => { window.clearTimeout(t); window.removeEventListener('keydown', onKey); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  if (!active) return null;
  return (
    <div className={`lx${out ? ' out' : ''}`} role="dialog" aria-modal="true" aria-label="CORTEXA Office is starting" onClick={finish}>
      <div className="lx-glow" aria-hidden />
      <div className="lx-inner">
        <BrandHorizontal surface="onDark" height={104} className="lx-lockup" />
        <p className="lx-tag">A more connected way to work</p>
        <span className="lx-rule" aria-hidden />
        <p className="lx-caption">Your workspace is coming together</p>
      </div>
      <p className="lx-loader" aria-hidden><span className="lx-dots"><i /><i /><i /></span> Preparing your workspace</p>
      <button type="button" className="lx-skip" onClick={(e) => { e.stopPropagation(); finish(); }}>Skip intro <span aria-hidden>↗</span></button>
    </div>
  );
}
