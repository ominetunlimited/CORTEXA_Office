import React, { useEffect, useState } from 'react';
import { BrandHorizontal } from './brand';
import { STUDIO_ASSETS } from '../lib/studio-assets';
import '../launch.css';

/* 22nd-century opening sequence:
   Precision orbital rings settle over the deep-navy CORTEXA canvas with the
   architectural glass-and-titanium backdrop, followed by the official lockup,
   editorial tagline, and a smooth single-pass rule. Shown once per session,
   skippable anytime via button, click, or Escape/Enter/Space, and omitted
   entirely for prefers-reduced-motion users. */

const KEY = 'cortexa.launched';
let pending: boolean | null = null;

function wantsLaunch(): boolean {
  if (pending !== null) return pending;
  let seen = false;
  try { seen = !!window.sessionStorage.getItem(KEY); } catch { /* ignore */ }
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
    window.setTimeout(() => setActive(false), 580);
  };

  useEffect(() => {
    if (!active) return;
    const t = window.setTimeout(finish, 2650);
    const onKey = (e: KeyboardEvent) => {
      if (['Escape', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        finish();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.clearTimeout(t); window.removeEventListener('keydown', onKey); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  if (!active) return null;
  return (
    <div
      className={`lx${out ? ' out' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="CORTEXA Office is starting"
      onClick={finish}
    >
      <img
        src={STUDIO_ASSETS.orbitalEmblem}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        className="lx-backdrop"
      />
      <div className="lx-vignette" aria-hidden="true" />
      <svg className="lx-orbit-svg" viewBox="0 0 600 600" aria-hidden="true">
        <circle cx="300" cy="300" r="190" className="lx-ring lx-ring-1" />
        <circle cx="300" cy="300" r="245" className="lx-ring lx-ring-2" />
        <circle cx="300" cy="300" r="292" className="lx-ring lx-ring-3" />
        <circle cx="300" cy="110" r="4" className="lx-node" />
      </svg>

      <div className="lx-inner">
        <BrandHorizontal surface="onDark" height={96} className="lx-lockup" />
        <p className="lx-editorial">Clarity first. Then everything moves.</p>
        <span className="lx-rule" aria-hidden="true" />
        <p className="lx-caption">Institutional workspace · Built by Ominet Digital</p>
      </div>

      <div className="lx-footer">
        <p className="lx-loader" aria-hidden="true">
          <span className="lx-dots"><i /><i /><i /></span>
          Preparing your workspace
        </p>
        <button
          type="button"
          className="lx-skip"
          onClick={(e) => { e.stopPropagation(); finish(); }}
        >
          Skip intro
        </button>
      </div>
    </div>
  );
}
