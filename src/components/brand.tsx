import React from 'react';

/* Official CORTEXA logo files (approved transparent set), served from
   /brand/svg. The brand guide forbids stretching, rotating or recolouring,
   so these components only choose the correct supplied variant and scale it
   proportionally.
     onDark  -> *-on-dark.svg   for navy and other dark surfaces
     onLight -> *-on-light.svg  for white, cream and light surfaces
   Aspect ratios come from the files' own viewBoxes:
     symbol      840 : 838   (square)
     horizontal  2383 : 850
     stacked     852 : 1161.5                                                  */
type Surface = 'onDark' | 'onLight';

const base = import.meta.env.BASE_URL;
const file = (kind: 'symbol' | 'logo-horizontal' | 'logo-stacked', s: Surface) =>
  `${base}brand/svg/cortexa-office-${kind}-${s === 'onDark' ? 'on-dark' : 'on-light'}.svg`;

export function BrandSymbol({ surface, size = 34, className }: { surface: Surface; size?: number; className?: string }) {
  return <img src={file('symbol', surface)} width={size} height={size} alt="" aria-hidden="true" className={className} draggable={false} />;
}

/* Official horizontal logo (symbol + wordmark) */
export function BrandHorizontal({ surface, height = 40, className }: { surface: Surface; height?: number; className?: string }) {
  return (
    <img src={file('logo-horizontal', surface)} height={height} width={Math.round((height * 2383) / 850)} alt="CORTEXA Office" className={className} draggable={false} />
  );
}

/* Official stacked logo (symbol above wordmark), for tall, centred layouts */
export function BrandStacked({ surface, height = 160, className }: { surface: Surface; height?: number; className?: string }) {
  return (
    <img src={file('logo-stacked', surface)} height={height} width={Math.round((height * 852) / 1161.5)} alt="CORTEXA Office" className={className} draggable={false} />
  );
}

/* App-shell lockup: the official horizontal logo, never re-typeset text. */
export function BrandLockup({ surface, size = 40 }: { surface: Surface; size?: number }) {
  return <BrandHorizontal surface={surface} height={size} className="shrink-0 max-w-full" />;
}

/* Follows the active theme: dark logo variant on dark surfaces, light variant
   on light ones (brand rule). For logos placed on the page background. */
function useIsDark() {
  const read = () => typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark';
  const [dark, setDark] = React.useState(read);
  React.useEffect(() => {
    const mo = new MutationObserver(() => setDark(read()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, []);
  return dark;
}
export function BrandHorizontalAuto({ height = 40, className }: { height?: number; className?: string }) {
  return <BrandHorizontal surface={useIsDark() ? 'onDark' : 'onLight'} height={height} className={className} />;
}
