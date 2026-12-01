import React, { useEffect, useRef, useState } from 'react';
import '../launch.css';

/* Start-up animation: the approved "Page riffle" design, used on every screen
   size (the "Book opens" variant is deliberately not used).
   Shown once per browser session, skippable by tap, click or Escape/Enter/Space,
   and omitted for people who prefer reduced motion. It only covers the screen;
   the application keeps loading underneath. */

const KEY = 'cortexa.launched';
/* decided once per page load, so a re-mount of the tree can never replay or cut the animation short */
let pending: boolean | null = null;

function wantsLaunch(): boolean {
  if (pending !== null) return pending;
  pending = decide();
  return pending;
}
function decide(): boolean {
  try { if (window.sessionStorage.getItem(KEY)) return false; } catch { /* storage blocked: still fine to play */ }
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const RING = 'M691.7,128.7 A395,395 0 1 0 712.2,637.0 L573.9,637.0 A298,298 0 1 1 620.1,194.1 Z';
const BAND = 'M282.6,121.1 A285,285 0 1 0 339.2,686.7 A298,298 0 0 1 282.6,121.1 Z';
const W1 = 'M262,518 C300,455 335,395 365,350 C390,310 420,292 465,292 H797 C770,345 745,382 700,382 H440 C385,385 335,445 262,518 Z';
const W2 = 'M245,563 C285,520 305,480 335,445 C360,420 395,412 450,412 H790 C770,450 745,495 700,495 H390 C335,500 295,525 245,563 Z';
const W3 = 'M265,570 C310,562 345,583 365,596 C378,604 390,608 410,608 H680 C715,608 735,585 768,527 H400 C345,527 300,550 265,570 Z';

const Defs = () => (
  <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="lxRing" gradientUnits="userSpaceOnUse" x1="5" y1="0" x2="712" y2="0"><stop offset="0" stopColor="#05E1F7" /><stop offset=".5" stopColor="#0B8CD0" /><stop offset="1" stopColor="#8E0FEF" /></linearGradient>
      <linearGradient id="lxBand" gradientUnits="userSpaceOnUse" x1="0" y1="118" x2="0" y2="690"><stop offset="0" stopColor="#2A1A8C" /><stop offset=".55" stopColor="#2540B8" /><stop offset="1" stopColor="#1D78E8" /></linearGradient>
      <linearGradient id="lxW1" gradientUnits="userSpaceOnUse" x1="262" y1="0" x2="797" y2="0"><stop offset="0" stopColor="#0B8CD0" /><stop offset=".5" stopColor="#8E0FEF" /><stop offset="1" stopColor="#E23A7E" /></linearGradient>
      <linearGradient id="lxW2" gradientUnits="userSpaceOnUse" x1="245" y1="0" x2="790" y2="0"><stop offset="0" stopColor="#8E0FEF" /><stop offset=".5" stopColor="#E23A7E" /><stop offset="1" stopColor="#EE6B5E" /></linearGradient>
      <linearGradient id="lxW3" gradientUnits="userSpaceOnUse" x1="265" y1="0" x2="768" y2="0"><stop offset="0" stopColor="#E23A7E" /><stop offset=".5" stopColor="#EE6B5E" /><stop offset="1" stopColor="#F5A04F" /></linearGradient>
      <linearGradient id="lxX1" gradientUnits="userSpaceOnUse" x1="2" y1="0" x2="46" y2="56"><stop offset="0" stopColor="#05E1F7" /><stop offset="1" stopColor="#0B8CD0" /></linearGradient>
      <linearGradient id="lxX2" gradientUnits="userSpaceOnUse" x1="46" y1="0" x2="2" y2="56"><stop offset="0" stopColor="#E23A7E" /><stop offset="1" stopColor="#F5A04F" /></linearGradient>
      <g id="lxSym">
        <path fill="url(#lxRing)" d={RING} /><path fill="url(#lxBand)" d={BAND} />
        <path fill="url(#lxW1)" d={W1} /><path fill="url(#lxW2)" d={W2} /><path fill="url(#lxW3)" d={W3} />
      </g>
    </defs>
  </svg>
);

const Symbol = () => (
  <>
    <path className="p ring" fill="url(#lxRing)" d={RING} />
    <path className="p band" fill="url(#lxBand)" d={BAND} />
    <path className="p w1" fill="url(#lxW1)" d={W1} />
    <path className="p w2" fill="url(#lxW2)" d={W2} />
    <path className="p w3" fill="url(#lxW3)" d={W3} />
  </>
);

const iv = (n: number) => ({ '--i': n } as React.CSSProperties);

const LETTERS: { x: number; k: number; el: React.ReactNode }[] = [
  { x: 0, k: 1, el: <path d="M46.77,12.25 A24.5,24.5 0 1 0 46.77,43.75" /> },
  { x: 72, k: 2, el: <circle cx="28" cy="28" r="24.5" /> },
  { x: 144, k: 3, el: <path d="M3.5,56 V3.5 H30 A12.25,12.25 0 0 1 30,28 H3.5 M26,28 L44,56" /> },
  { x: 208, k: 4, el: <path d="M0,3.5 H44 M22,3.5 V56" /> },
  { x: 268, k: 5, el: <path d="M3.5,0 V56 M3.5,3.5 H40 M3.5,52.5 H40 M3.5,28 H34" /> },
  { x: 324, k: 6, el: <><path d="M2,0 L46,56" stroke="url(#lxX1)" /><path d="M46,0 L2,56" stroke="url(#lxX2)" /></> },
  { x: 388, k: 7, el: <path strokeLinejoin="bevel" d="M2,56 L28,0 L54,56" /> },
];

const OFFICE: { x: number; el: React.ReactNode }[] = [
  { x: 0, el: <circle cx="28" cy="28" r="24.5" /> },
  { x: 96, el: <path d="M3.5,56 V3.5 H40 M3.5,28 H34" /> },
  { x: 180, el: <path d="M3.5,56 V3.5 H40 M3.5,28 H34" /> },
  { x: 264, el: <path d="M3.5,0 V56" /> },
  { x: 311, el: <path d="M46.77,12.25 A24.5,24.5 0 1 0 46.77,43.75" /> },
  { x: 407, el: <path d="M3.5,0 V56 M3.5,3.5 H40 M3.5,52.5 H40 M3.5,28 H34" /> },
];

function PagesScene({ play }: { play: boolean }) {
  return (
    <section className={`lx-scene lx-pages on${play ? ' play' : ''}`} aria-hidden="true">
      <svg className="lg" viewBox="-25 -30 852 1162" focusable="false">
        <Symbol />
        <g style={{ color: 'var(--lx-ink)' }}>
          <g transform="translate(-9.3,900) scale(1.7124)" fill="none" stroke="currentColor" strokeWidth="7" strokeLinejoin="miter" strokeLinecap="butt">
            {LETTERS.map((l) => <g className="l" style={{ '--k': l.k } as React.CSSProperties} key={l.k}><g transform={`translate(${l.x},0)`}>{l.el}</g></g>)}
          </g>
          <g className="o" transform="translate(60.7,1054) scale(.8505)">
            <g fill="none" stroke="currentColor" strokeWidth="9" strokeLinejoin="miter" strokeLinecap="butt">
              {OFFICE.map((o, i) => <g transform={`translate(${o.x},0)`} key={i}>{o.el}</g>)}
            </g>
          </g>
        </g>
      </svg>
      <div style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d', pointerEvents: 'none' }}>
        {Array.from({ length: 7 }, (_, i) => <div className="sh" style={iv(i)} key={i}><i /><b /></div>)}
      </div>
    </section>
  );
}

export function LaunchScreen() {
  const [active, setActive] = useState(wantsLaunch);
  const [play, setPlay] = useState(false);
  const [out, setOut] = useState(false);
  const skipRef = useRef<HTMLButtonElement>(null);

  const finish = () => {
    pending = false;
    try { window.sessionStorage.setItem(KEY, '1'); } catch { /* ignore */ }
    setOut(true);
    window.setTimeout(() => setActive(false), 460);
  };

  useEffect(() => {
    if (!active) return;
    const raf = window.requestAnimationFrame(() => setPlay(true));
    /* the riffle finishes at ~3.2s; hold briefly, then fade */
    const t = window.setTimeout(finish, 3900);
    const onKey = (e: KeyboardEvent) => { if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); finish(); } };
    window.addEventListener('keydown', onKey);
    return () => { window.cancelAnimationFrame(raf); window.clearTimeout(t); window.removeEventListener('keydown', onKey); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  if (!active) return null;
  return (
    <div className={`lx${out ? ' out' : ''}`} role="dialog" aria-modal="true" aria-label="CORTEXA Office is starting" onClick={finish}>
      <Defs />
      <PagesScene play={play} />
      <button ref={skipRef} type="button" className="lx-skip" onClick={(e) => { e.stopPropagation(); finish(); }}>Skip</button>
    </div>
  );
}
