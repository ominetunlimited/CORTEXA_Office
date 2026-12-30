import React, { useEffect, useState } from 'react';
import { BrandSymbol } from '../components/brand';
import {
  ORG_BRANDING_EVENT,
  brandInitials,
  hasCustomOrgBranding,
  loadOrgBranding,
  type OrgBranding,
} from '../lib/org-branding';
import { IcArrowLeft, IcHome, IcSearch } from '../components/icons';

export function BrandLogoBadge({ size = 56, orgNameFallback }: { size?: number; orgNameFallback?: string }) {
  const [branding, setBranding] = useState<OrgBranding>(() => loadOrgBranding());
  const [isDark, setIsDark] = useState<boolean>(
    () => typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark',
  );

  useEffect(() => {
    const sync = () => setBranding(loadOrgBranding());
    window.addEventListener(ORG_BRANDING_EVENT, sync);
    window.addEventListener('storage', sync);
    const mo = new MutationObserver(() => {
      setIsDark(document.documentElement.getAttribute('data-theme') === 'dark');
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      window.removeEventListener(ORG_BRANDING_EVENT, sync);
      window.removeEventListener('storage', sync);
      mo.disconnect();
    };
  }, []);

  const hasCustom = hasCustomOrgBranding(branding);
  const label = branding.name?.trim() || orgNameFallback || 'CORTEXA Office';

  return (
    <div className="inline-flex flex-col items-center gap-2.5">
      <div
        className="rounded-[16px] border border-line bg-card grid place-items-center overflow-hidden p-2"
        style={{ width: size, height: size }}
      >
        {hasCustom && branding.logo ? (
          <img
            src={branding.logo}
            alt={label}
            className="w-full h-full object-contain"
          />
        ) : hasCustom ? (
          <span
            className="w-full h-full rounded-[10px] grid place-items-center font-display font-bold text-white text-[18px] tracking-tight"
            style={{ backgroundColor: branding.accent || '#170f42' }}
          >
            {brandInitials(label)}
          </span>
        ) : (
          <BrandSymbol surface={isDark ? 'onDark' : 'onLight'} size={Math.round(size * 0.62)} />
        )}
      </div>
      <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-faint">
        {label}
      </span>
    </div>
  );
}

export function NotFound({
  path,
  orgName,
  onHome,
  onSearch,
  embedded = false,
}: {
  path?: string;
  orgName?: string;
  onHome: () => void;
  onSearch?: () => void;
  embedded?: boolean;
}) {
  const displayPath = path || (typeof window !== 'undefined' ? window.location.pathname : '/');

  return (
    <div
      className={
        embedded
          ? 'min-h-[64vh] flex items-center justify-center px-4 py-12'
          : 'min-h-screen bg-paper text-ink flex items-center justify-center px-6 py-12 relative overflow-hidden'
      }
    >
      {/* Subtle hairline orbital rings behind the frame */}
      {!embedded && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden flex items-center justify-center">
          <div className="w-[540px] h-[540px] rounded-full border border-line/60 cx-geo-orbit" />
          <div className="absolute w-[380px] h-[380px] rounded-full border border-dashed border-line/80 cx-geo-orbit-rev" />
        </div>
      )}

      <div className="relative z-10 w-full max-w-lg card p-8 sm:p-10 text-center anim-pop">
        <div className="flex justify-center mb-6">
          <BrandLogoBadge size={68} orgNameFallback={orgName} />
        </div>

        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-pine-600 tabular-nums">
          Error 404
        </p>
        <h1 className="font-editorial font-medium text-[clamp(28px,4vw,38px)] leading-[1.08] tracking-[-0.035em] text-ink mt-2 text-balance">
          This page could not be found
        </h1>
        <p className="text-[13.5px] text-ink-soft leading-relaxed mt-3 max-w-sm mx-auto">
          The link you followed may have been moved, renamed, or cleared from the active register.
          {displayPath && displayPath !== '/' && (
            <span className="block mt-2 font-mono text-[11.5px] text-ink-faint break-all">
              Requested: {displayPath}
            </span>
          )}
        </p>

        <div className="h-px bg-line-soft my-7" />

        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button type="button" onClick={onHome} className="btn-primary">
            <IcHome size={14} /> Return to workspace
          </button>
          {onSearch && (
            <button type="button" onClick={onSearch} className="btn-ghost">
              <IcSearch size={14} /> Search register
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined' && window.history.length > 1) {
                window.history.back();
              } else {
                onHome();
              }
            }}
            className="btn-ghost"
          >
            <IcArrowLeft size={14} /> Go back
          </button>
        </div>
      </div>
    </div>
  );
}
