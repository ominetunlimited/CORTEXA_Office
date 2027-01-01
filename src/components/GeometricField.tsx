import React from 'react';

/* Ambient, dynamically animated 22nd-century geometric shapes.
   Pure vector linework + subtle translucent facets tuned to stay calm behind
   every atmosphere (Dark Ash, Clear White, Warm Paper, Soft Contrast) and
   automatically freeze under prefers-reduced-motion. */
export function GeometricField({
  variant = 'workspace',
  className = '',
}: {
  variant?: 'workspace' | 'hero' | 'lock';
  className?: string;
}) {
  const strokeMain = variant === 'workspace' ? 'var(--cx-accent, #0b8cd0)' : '#05e1f7';
  const strokeAlt = variant === 'workspace' ? 'var(--color-brass-500, #c48332)' : '#a5a6ff';
  const opacity = variant === 'workspace' ? 'opacity-[0.14]' : variant === 'lock' ? 'opacity-[0.28]' : 'opacity-[0.36]';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none overflow-hidden select-none ${variant === 'workspace' ? 'fixed inset-0 z-0' : 'absolute inset-0'} ${opacity} ${className}`}
    >
      {/* Top-right orbital rings & faceted nodes */}
      <svg
        viewBox="0 0 600 600"
        className="absolute -top-28 -right-28 w-[480px] h-[480px] lg:w-[620px] lg:h-[620px]"
        fill="none"
      >
        <g className="cx-geo-orbit">
          <circle cx="300" cy="300" r="240" stroke={strokeMain} strokeWidth="0.9" strokeDasharray="6 14" />
          <circle cx="540" cy="300" r="3.5" fill={strokeMain} />
          <polygon points="300,52 308,66 292,66" stroke={strokeAlt} strokeWidth="1" fill="none" />
        </g>
        <g className="cx-geo-orbit-rev">
          <circle cx="300" cy="300" r="172" stroke={strokeAlt} strokeWidth="0.8" strokeDasharray="2 10" />
          <rect x="294" y="122" width="12" height="12" rx="2" transform="rotate(45 300 128)" stroke={strokeMain} strokeWidth="1" />
        </g>
        <g className="cx-geo-breathe">
          <polygon
            points="300,190 395,245 395,355 300,410 205,355 205,245"
            stroke={strokeMain}
            strokeWidth="0.9"
            fill="none"
          />
        </g>
      </svg>

      {/* Bottom-left floating geometric prism */}
      <svg
        viewBox="0 0 420 420"
        className="cx-geo-float-a absolute -bottom-24 -left-16 w-[300px] h-[300px] lg:w-[400px] lg:h-[400px]"
        fill="none"
      >
        <polygon points="210,36 364,125 364,295 210,384 56,295 56,125" stroke={strokeMain} strokeWidth="0.9" />
        <polygon points="210,88 318,150 318,270 210,332 102,270 102,150" stroke={strokeAlt} strokeWidth="0.7" strokeDasharray="5 9" />
        <line x1="210" y1="36" x2="210" y2="384" stroke={strokeMain} strokeWidth="0.5" opacity="0.5" />
        <line x1="56" y1="125" x2="364" y2="295" stroke={strokeAlt} strokeWidth="0.5" opacity="0.45" />
      </svg>

      {/* Mid-stage floating diamond lattice */}
      {variant !== 'lock' && (
        <svg
          viewBox="0 0 240 240"
          className="cx-geo-float-b hidden md:block absolute top-[44%] right-[14%] w-[180px] h-[180px]"
          fill="none"
        >
          <rect x="64" y="64" width="112" height="112" rx="18" transform="rotate(45 120 120)" stroke={strokeMain} strokeWidth="0.8" />
          <rect x="88" y="88" width="64" height="64" rx="10" transform="rotate(45 120 120)" stroke={strokeAlt} strokeWidth="0.7" strokeDasharray="4 6" />
          <circle cx="120" cy="120" r="3" fill={strokeMain} />
        </svg>
      )}
    </div>
  );
}
