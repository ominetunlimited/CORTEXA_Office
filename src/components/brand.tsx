import React from 'react';

/* Official CORTEXA logo files, served from /brand/svg. The brand guide forbids
   stretching, rotating or recolouring, so these components only choose the
   correct supplied variant and scale it proportionally.
   onDark  -> bright palette, transparent (navy / dark surfaces)
   onLight -> deeper palette, transparent (white / cream surfaces) */
type Surface = 'onDark' | 'onLight';

const SYMBOL: Record<Surface, string> = {
  onDark: '/brand/svg/cortexa-office-symbol-dark-transparent.svg',
  onLight: '/brand/svg/cortexa-office-symbol-light-transparent.svg',
};
const HORIZONTAL: Record<Surface, string> = {
  onDark: '/brand/svg/cortexa-office-logo-horizontal-dark-transparent.svg',
  onLight: '/brand/svg/cortexa-office-logo-horizontal-light-transparent.svg',
};

export function BrandSymbol({ surface, size = 34, className }: { surface: Surface; size?: number; className?: string }) {
  return <img src={SYMBOL[surface]} width={size} height={size} alt="" aria-hidden="true" className={className} draggable={false} />;
}

/* Official horizontal lockup (symbol + wordmark), aspect ratio 1400:500 preserved */
export function BrandHorizontal({ surface, height = 40, className }: { surface: Surface; height?: number; className?: string }) {
  return (
    <img src={HORIZONTAL[surface]} height={height} width={Math.round((height * 1400) / 500)} alt="CORTEXA Office" className={className} draggable={false} />
  );
}

/* Compact lockup used in the app shell: official symbol + live wordmark text,
   as in the approved desktop and mobile designs. */
export function BrandLockup({ surface, size = 34, sub }: { surface: Surface; size?: number; sub?: string }) {
  const dark = surface === 'onDark';
  return (
    <span className="inline-flex items-center gap-2.5 min-w-0">
      <BrandSymbol surface={surface} size={size} className="shrink-0" />
      <span className="min-w-0 leading-none">
        <span className={`block font-display font-extrabold tracking-[-0.04em] text-[17px] ${dark ? 'text-white' : 'text-ink'}`}>CORTEXA</span>
        <span className={`block mt-1 text-[9.5px] font-bold tracking-[0.26em] ${dark ? 'text-pine-200' : 'text-ink-faint'}`}>{sub ?? 'OFFICE'}</span>
      </span>
    </span>
  );
}
