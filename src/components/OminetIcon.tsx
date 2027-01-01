import React, { useId } from 'react';
import { OMINET_ICONS, type OminetIconName } from './ominet-icons-data';

/* Ominet Digital Universal Icon System — React renderer.
   Supports:
     variant: 'outline' (default) | 'solid' | 'branded'
     state:   'selected' | 'disabled' | 'loading' | 'success' | 'error'
   Colours resolve through CSS tokens (--icon-primary, --icon-accent, --icon-knockout,
   --icon-gb0..2, --icon-gc0..2) so every icon adapts automatically across Dark Ash,
   Clear White, Warm Paper, Soft Contrast, and forced-colors mode. */

export type OminetIconVariant = 'outline' | 'solid' | 'branded';
export type OminetIconState = 'selected' | 'disabled' | 'loading' | 'success' | 'error';

export interface OminetIconProps extends Omit<React.SVGProps<SVGSVGElement>, 'name'> {
  name: OminetIconName;
  variant?: OminetIconVariant;
  size?: number;
  strokeWidth?: number;
  title?: string;
  state?: OminetIconState;
}

const AC = 'var(--icon-accent,#0B8CD0)';
const KO = 'var(--icon-knockout,#FFFFFF)';

function Gradient({ id, stops }: { id: string; stops: readonly [string, string, string] }) {
  return (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="2" y1="2" x2="22" y2="22">
      <stop offset="0" style={{ stopColor: stops[0] }} />
      <stop offset="0.5" style={{ stopColor: stops[1] }} />
      <stop offset="1" style={{ stopColor: stops[2] }} />
    </linearGradient>
  );
}

export function OminetIcon({
  name,
  variant = 'outline',
  size = 20,
  strokeWidth = 1.75,
  title,
  state,
  className,
  style,
  ...rest
}: OminetIconProps) {
  const uid = useId().replace(/:/g, '');
  const ic = OMINET_ICONS[name];
  if (!ic) return null;

  const B = `oi-gb-${uid}`;
  const C = `oi-gc-${uid}`;

  const palette: Record<OminetIconVariant, Record<'b' | 'k' | 'c' | 'l' | 'a', readonly [string, string]>> = {
    outline: {
      b: ['none', 'currentColor'],
      k: ['none', AC],
      c: ['none', AC],
      l: ['none', 'currentColor'],
      a: ['none', AC],
    },
    solid: {
      b: ['currentColor', 'currentColor'],
      k: ['none', KO],
      c: [AC, AC],
      l: ['none', 'currentColor'],
      a: ['none', AC],
    },
    branded: {
      b: [`url(#${B})`, 'none'],
      k: ['none', '#FFFFFF'],
      c: [`url(#${C})`, 'none'],
      l: ['none', `url(#${B})`],
      a: ['none', `url(#${C})`],
    },
  };

  const T = palette[variant];
  const label = title;

  return (
    <svg
      className={className ? `oi-icon ${className}` : 'oi-icon'}
      data-state={state}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      role={label ? 'img' : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      style={style}
      {...rest}
    >
      {label && <title>{label}</title>}
      {variant === 'branded' && (
        <defs>
          <Gradient id={B} stops={['var(--icon-gb0,#05E1F7)', 'var(--icon-gb1,#2B58E8)', 'var(--icon-gb2,#8E0FEF)']} />
          <Gradient id={C} stops={['var(--icon-gc0,#D24CF7)', 'var(--icon-gc1,#E23A7E)', 'var(--icon-gc2,#F5A04F)']} />
        </defs>
      )}
      {ic.p.map((tuple, i) => {
        const layer = tuple[0];
        const d = tuple[1];
        const customW = tuple.length > 2 ? tuple[2] : undefined;
        const sw = customW ?? (variant === 'solid' && layer === 'l' ? 2.25 : strokeWidth);
        return (
          <path
            key={i}
            d={d}
            fill={T[layer][0]}
            stroke={T[layer][1]}
            strokeWidth={sw}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      })}
    </svg>
  );
}

export default OminetIcon;
