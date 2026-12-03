import React from 'react';
/* Line icons for the welcome page (kept apart from the app icon set). */
const mk = (d: string[]) => function Icon() {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d.map((p, i) => <path key={i} d={p} />)}</svg>;
};
export const IcFile = mk(['M6 3h8l5 5v13H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z', 'M14 3v5h5M8 13h8M8 17h6']);
export const IcStamp = mk(['M4 5h16v14H4zM8 9h8M8 13h5M8 17h4', 'm15 15 2 2 4-5']);
export const IcBranch = mk(['M4 4h6v6H4zM14 14h6v6h-6zM14 4h6v6h-6zM7 10v4h10v-4M17 14v-2']);
export const IcCheckSquare = mk(['M8 3v3m8-3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13H4V6a1 1 0 0 1 1-1Z', 'M8 12h3m2 0h3m-8 4h3']);
export const IcCalendar = mk(['M4 5h16v14H4zM4 9h16M8 3v4m8-4v4', 'M8 13h3m2 0h3m-8 3h3']);
export const IcScan = mk(['M4 8V4h4m8 0h4v4M4 16v4h4m8 0h4v-4', 'M8 12h8m-4-4v8']);
export const IcArchive = mk(['M3 7h7l2 2h9v10H3z', 'M3 7V5h7l2 2']);
export const IcChart = mk(['M4 19V5m0 14h17M8 16v-4m4 4V8m4 8v-6m4 6V4']);
export function IcArrowRightSafe() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14m-6-6 6 6-6 6" /></svg>;
}
