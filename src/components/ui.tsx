import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cx, highlightParts } from '../lib/utils';
import type { Meta } from '../lib/types';
import { ROLE_META, type Role } from '../lib/types';
import { useStore } from '../lib/store';
import { IcX, IcCheck, IcAlert } from './icons';

/* ── scroll reveal ── */
export function Reveal({ children, className, delay = 0, ...rest }: { children: React.ReactNode; className?: string; delay?: number } & React.HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ob = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setInView(true); ob.disconnect(); } }, { threshold: 0.05 });
    ob.observe(el);
    return () => ob.disconnect();
  }, []);
  return (
    <div {...rest} ref={ref} className={cx('reveal', inView && 'is-in', className)} style={delay ? { transitionDelay: `${delay}ms` } : undefined}>
      {children}
    </div>
  );
}

/* ── count-up number ── */
export function CountUp({ value, className }: { value: number; className?: string }) {
  const [n, setN] = useState(value);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const dur = 420;
    const from = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      setN(Math.round(from + (value - from) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className={cx('tabular-nums', className)}>{n}</span>;
}

/* ── status label (text-first, colour-assisted) ── */
export function Chip({ meta, label, className }: { meta: Meta; label?: string; className?: string }) {
  return (
    <span className={cx('chip', meta.chip, className)}>
      <span className={cx('dot', meta.dot)} aria-hidden="true" />
      {label ?? meta.label}
    </span>
  );
}

export function RoleBadge({ role }: { role: Role }) {
  return <span className={cx('chip capitalize', ROLE_META[role])}>{role}</span>;
}

export function Avatar({ name, color, size = 28, className, photo }: { name: string; color: string; size?: number; className?: string; photo?: string }) {
  const ini = name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
  return (
    <span
      className={cx('inline-flex items-center justify-center rounded-full font-display font-semibold text-white shrink-0 overflow-hidden select-none', className)}
      style={{ width: size, height: size, background: color, fontSize: Math.max(10, Math.round(size * 0.36)) }}
      title={name}
    >
      {photo && /^data:image\/(jpeg|png|webp);base64,/.test(photo) ? <img src={photo} alt="" className="w-full h-full rounded-full object-cover" /> : ini}
    </span>
  );
}

function useEscape(open: boolean, onClose: () => void) {
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') latest.current(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open]);
}

/* ── overlay primitives ── */
export function Modal({ open, onClose, title, subtitle, children, footer, w = 'max-w-xl' }: {
  open: boolean; onClose: () => void; title: React.ReactNode; subtitle?: React.ReactNode;
  children: React.ReactNode; footer?: React.ReactNode; w?: string;
}) {
  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, [open]);
  useEscape(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6">
      <div className="absolute inset-0 bg-[#0d0c1a]/50 backdrop-blur-[2px] anim-fade" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}
        className={cx('relative bg-card border border-line rounded-t-[16px] sm:rounded-[16px] shadow-[0_24px_64px_-20px_rgba(13,12,26,0.35)] w-full anim-pop flex flex-col max-h-[92vh] max-h-[92dvh]', w)}>
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-line">
          <div className="min-w-0">
            <h3 className="font-display font-semibold text-[16px] text-ink leading-snug tracking-[-0.015em]">{title}</h3>
            {subtitle && <p className="text-[12.5px] text-ink-faint mt-1 leading-snug">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="btn-ghost btn-sm !px-1.5" aria-label="Close dialog"><IcX size={15} /></button>
        </div>
        <div className="px-6 py-5 overflow-y-auto">{children}</div>
        {footer && (
          <div className="px-6 py-3.5 border-t border-line flex items-center justify-end gap-2 bg-paper rounded-b-[8px] pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({ open, onClose, title, subtitle, children, w = 'max-w-md', footer }: {
  open: boolean; onClose: () => void; title: React.ReactNode; subtitle?: React.ReactNode;
  children: React.ReactNode; w?: string; footer?: React.ReactNode;
}) {
  useEscape(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-[#0d0c1a]/38 backdrop-blur-[1px] anim-fade" onClick={onClose} />
      <div className={cx('absolute right-0 top-0 bottom-0 w-full bg-card border-l border-line shadow-[-20px_0_48px_-24px_rgba(13,12,26,0.3)] anim-slide-left flex flex-col', w)}>
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-line shrink-0">
          <div className="min-w-0">
            <h3 className="font-display font-semibold text-[16px] text-ink leading-snug tracking-[-0.015em]">{title}</h3>
            {subtitle && <p className="text-[12.5px] text-ink-faint mt-1 leading-snug">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="btn-ghost btn-sm !px-1.5 shrink-0" aria-label="Close panel"><IcX size={15} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="px-6 py-3.5 border-t border-line bg-paper shrink-0 pb-[calc(0.875rem+env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Confirm({ open, onClose, onConfirm, title, body, confirmLabel = 'Confirm', tone = 'danger' }: {
  open: boolean; onClose: () => void; onConfirm: () => void; title: string; body: React.ReactNode;
  confirmLabel?: string; tone?: 'danger' | 'primary';
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} w="max-w-md"
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className={tone === 'danger' ? 'btn-danger' : 'btn-primary'} onClick={() => { onConfirm(); onClose(); }}>{confirmLabel}</button>
        </>
      }>
      <div className="flex gap-3 text-[13.5px] text-ink-soft leading-relaxed">
        <span className={cx('mt-0.5 shrink-0', tone === 'danger' ? 'text-clay-600' : 'text-pine-600')}><IcAlert size={18} /></span>
        <div>{body}</div>
      </div>
    </Modal>
  );
}

/* ── empty state ── */
export function EmptyState({ icon, title, body, children }: { icon: React.ReactNode; title: string; body: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6">
      <div className="w-11 h-11 rounded-lg bg-surface-elevated border border-line flex items-center justify-center text-ink-soft mb-3.5">{icon}</div>
      <h4 className="font-display font-semibold text-[15px] text-ink tracking-tight">{title}</h4>
      <p className="text-[13px] text-ink-faint mt-1.5 max-w-sm leading-relaxed">{body}</p>
      {children && <div className="mt-5">{children}</div>}
    </div>
  );
}

/* ── form helpers ── */
export function Field({ label, req, children, hint, error }: { label: string; req?: boolean; children: React.ReactNode; hint?: string; error?: string }) {
  return (
    <div>
      <label className="label">{label}{req && <span className="text-clay-600 ml-0.5">*</span>}</label>
      {children}
      {hint && !error && <p className="text-[11.5px] text-ink-faint mt-1">{hint}</p>}
      {error && <p className="text-[11.5px] text-clay-600 font-medium mt-1">{error}</p>}
    </div>
  );
}

export function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { v: T; label: React.ReactNode }[] }) {
  return (
    <div className="inline-flex bg-surface-elevated border border-line rounded-[6px] p-0.5 gap-0.5">
      {options.map((o) => (
        <button key={o.v} onClick={() => onChange(o.v)}
          className={cx('px-3 h-7 rounded-[4px] text-[12px] font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap',
            value === o.v ? 'bg-card text-ink border border-line' : 'text-ink-faint hover:text-ink border border-transparent')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      onClick={() => !disabled && onChange(!checked)}
      disabled={disabled}
      className="cx-morph-toggle"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-state={checked ? 'on' : 'off'}
    >
      <span className="cx-morph-toggle-thumb" aria-hidden="true">
        <svg viewBox="0 0 12 12" className="w-2.5 h-2.5 overflow-visible" fill="none">
          {/* Off glyph: hairline dash */}
          <path
            d="M3.5 6h5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            className="cx-morph-glyph-off"
          />
          {/* On glyph: morphing drawn checkmark */}
          <path
            d="M2.5 6.3 4.9 8.7 9.6 3.5"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="cx-morph-glyph-check"
          />
        </svg>
      </span>
    </button>
  );
}

export function MorphCheckbox({ checked, onChange, disabled, label, className }: {
  checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: React.ReactNode; className?: string;
}) {
  return (
    <label className={cx('inline-flex items-center gap-2.5 text-[13px] text-ink select-none', disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer', className)}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label && <span>{label}</span>}
    </label>
  );
}

export function Tabs({ tabs, active, onChange }: { tabs: { id: string; label: string; count?: number }[]; active: string; onChange: (id: string) => void }) {
  return (
    <div className="flex items-center gap-1 border-b border-line overflow-x-auto">
      {tabs.map((t) => (
        <button key={t.id} onClick={() => onChange(t.id)}
          className={cx('relative px-3.5 py-2.5 text-[13px] font-medium whitespace-nowrap cursor-pointer transition-colors',
            active === t.id ? 'text-ink font-semibold' : 'text-ink-faint hover:text-ink')}>
          {t.label}
          {typeof t.count === 'number' && (
            <span className={cx('ml-1.5 text-[11px] font-mono tabular-nums', active === t.id ? 'text-pine-600' : 'text-ink-faint')}>
              {t.count}
            </span>
          )}
          {active === t.id && <span className="absolute left-0 right-0 -bottom-px h-[2px] bg-pine-600 rounded-full" />}
        </button>
      ))}
    </div>
  );
}

/* ── page head — Direction 03 editorial masthead ── */
export function PageHead({ kicker, title, sub, children }: { kicker?: string; title: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-5 pb-6 mb-7 border-b border-line">
      <div className="min-w-0">
        {kicker && <p className="cx-overline mb-2.5">{kicker}</p>}
        <h1 className="font-editorial font-medium text-[clamp(30px,3.6vw,46px)] leading-[1.04] text-ink tracking-[-0.04em] text-balance">{title}</h1>
        {sub && <p className="text-[13px] text-ink-soft mt-2.5 max-w-2xl leading-[1.7]">{sub}</p>}
      </div>
      {children && <div className="flex items-center gap-2.5 flex-wrap shrink-0">{children}</div>}
    </div>
  );
}

/* ── key/value ── */
export function KV({ k, v, mono }: { k: string; v: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2.5 border-b border-line-soft last:border-0">
      <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-ink-faint shrink-0">{k}</span>
      <span className={cx('text-[13px] text-ink text-right min-w-0 break-words', mono && 'ref')}>{v}</span>
    </div>
  );
}

/* ── highlight ── */
export function Hi({ text, q }: { text: string; q?: string }) {
  if (!q) return <>{text}</>;
  return (
    <>
      {highlightParts(text, q).map((p, i) => (p.hit ? <mark key={i} className="bg-brass-100 text-inherit rounded-[2px] px-px">{p.text}</mark> : <React.Fragment key={i}>{p.text}</React.Fragment>))}
    </>
  );
}

/* ── uiverse-inspired animated status badges for toasts & completions ── */
type ToastGlyphKind = 'check' | 'download' | 'seal' | 'copy' | 'error' | 'info';

function detectToastGlyph(msg: string, kind: 'success' | 'error' | 'info'): ToastGlyphKind {
  if (kind === 'error') return 'error';
  if (kind === 'info') return 'info';
  const low = msg.toLowerCase();
  if (/\b(download|export|exported|pdf|saved copy|generated report|printed)\b/.test(low)) return 'download';
  if (/\b(copied|clipboard|copy)\b/.test(low)) return 'copy';
  if (/\b(approved|signed|stamped|verified|elevated|audit ok|quorum|confirmed|unlocked|completed|finished)\b/.test(low)) return 'seal';
  return 'check';
}

export function StatusGlyph({ kind, size = 24 }: { kind: ToastGlyphKind; size?: number }) {
  return (
    <span className={cx('cx-ui-badge', kind === 'error' && 'cx-ui-err-shake')} style={{ width: size, height: size }} aria-hidden="true">
      {(kind === 'seal' || kind === 'download') && <span className="cx-ui-burst" />}
      {kind === 'check' && (
        <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.9" className="cx-ui-circle" opacity="0.9" />
          <path d="M7.5 12.4l3 3 6-6.2" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className="cx-ui-check" />
        </svg>
      )}
      {kind === 'seal' && (
        <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.9" className="cx-ui-circle" />
          <circle cx="12" cy="12" r="6.8" stroke="currentColor" strokeWidth="0.9" strokeDasharray="2 2.4" opacity="0.45" />
          <path d="M7.6 12.3l2.9 3 6-6.2" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="cx-ui-check" />
        </svg>
      )}
      {kind === 'download' && (
        <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
          <path d="M4.5 16.5v1.8A1.7 1.7 0 0 0 6.2 20h11.6a1.7 1.7 0 0 0 1.7-1.7v-1.8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
          <path d="M12 4.5v8.5m0 0-3.2-3.2M12 13l3.2-3.2" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="cx-ui-dl-arrow" />
          <path d="M7.8 11.4l2.8 2.8 5.8-5.8" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className="cx-ui-dl-check" />
        </svg>
      )}
      {kind === 'copy' && (
        <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
          <rect x="8" y="8" width="11.5" height="11.5" rx="2.5" stroke="currentColor" strokeWidth="1.8" className="cx-ui-circle" />
          <path d="M5.5 15.5V6.8A2.3 2.3 0 0 1 7.8 4.5h8.7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.55" />
          <path d="M10.7 13.9l2.1 2.1 4-4.2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="cx-ui-check" />
        </svg>
      )}
      {kind === 'error' && (
        <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.9" className="cx-ui-circle" />
          <path d="M8.8 8.8l6.4 6.4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="cx-ui-cross-a" />
          <path d="M15.2 8.8l-6.4 6.4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="cx-ui-cross-b" />
        </svg>
      )}
      {kind === 'info' && (
        <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.9" className="cx-ui-circle" />
          <path d="M12 11v5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <circle cx="12" cy="7.8" r="1.1" fill="currentColor" />
        </svg>
      )}
    </span>
  );
}

const TOAST_LABEL: Record<ToastGlyphKind, string> = {
  check: 'Completed',
  seal: 'Verified',
  download: 'Ready',
  copy: 'Copied',
  error: 'Action blocked',
  info: 'Notice',
};

/* ── toasts ── */
export function ToastHost() {
  const { toasts, dismissToast } = useStore();
  return (
    <div className="fixed bottom-5 right-5 z-[70] flex flex-col gap-2.5 w-[min(92vw,376px)]" aria-live="polite">
      {toasts.map((t) => {
        const glyph = detectToastGlyph(t.msg, t.kind);
        return (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className={cx(
              'cx-toast-card flex items-start gap-3 rounded-[14px] border px-4 pt-3.5 pb-4 shadow-[0_18px_42px_-18px_rgba(13,12,26,0.45)] text-[12.5px] font-medium backdrop-blur-sm',
              t.kind === 'success' && 'bg-[#170f42] border-[#05e1f7]/35 text-white',
              t.kind === 'error' && 'bg-clay-600 border-clay-500 text-white',
              t.kind === 'info' && 'bg-card border-line text-ink',
            )}
          >
            <span className={cx('mt-0.5 shrink-0', t.kind === 'success' ? 'text-[#05e1f7]' : t.kind === 'error' ? 'text-white' : 'text-pine-600')}>
              <StatusGlyph kind={glyph} size={23} />
            </span>
            <span className="flex-1 min-w-0 leading-snug">
              <span className={cx('block font-mono text-[9.5px] uppercase tracking-[0.14em] mb-0.5 opacity-70')}>
                {TOAST_LABEL[glyph]}
              </span>
              <span className="block">{t.msg}</span>
            </span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="opacity-60 hover:opacity-100 cursor-pointer shrink-0 p-0.5 rounded transition-opacity"
              aria-label="Dismiss notification"
            >
              <IcX size={13} />
            </button>
            <span aria-hidden="true" className={cx('cx-toast-bar', t.kind === 'success' ? 'text-[#05e1f7]' : t.kind === 'error' ? 'text-white' : 'text-pine-600')}>
              <span className="cx-toast-bar-fill" />
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* ── reusable uiverse-inspired interactive action buttons & completion banner ── */
export function PulseDots({ className }: { className?: string }) {
  return (
    <span className={cx('cx-ui-dots', className)} aria-hidden="true">
      <i /><i /><i />
    </span>
  );
}

export function ActionMorphButton({
  onClick,
  idleLabel,
  workingLabel = 'Working',
  doneLabel = 'Done',
  idleIcon,
  variant = 'primary',
  size,
  className,
  disabled,
  resetMs = 2000,
}: {
  onClick: () => void | Promise<void>;
  idleLabel: string;
  workingLabel?: string;
  doneLabel?: string;
  idleIcon?: React.ReactNode;
  variant?: 'primary' | 'ghost' | 'brass';
  size?: 'sm';
  className?: string;
  disabled?: boolean;
  resetMs?: number;
}) {
  const [phase, setPhase] = useState<'idle' | 'working' | 'done'>('idle');
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => { if (timerRef.current) window.clearTimeout(timerRef.current); }, []);

  const run = async () => {
    if (disabled || phase === 'working') return;
    setPhase('working');
    try {
      await Promise.resolve(onClick());
      setPhase('done');
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setPhase('idle'), resetMs);
    } catch {
      setPhase('idle');
    }
  };

  const base = variant === 'primary' ? 'btn-primary' : variant === 'brass' ? 'btn-brass' : 'btn-ghost';
  return (
    <button
      type="button"
      onClick={run}
      disabled={disabled || phase === 'working'}
      className={cx(
        base,
        size === 'sm' && 'btn-sm',
        phase === 'done' && '!bg-moss-600 !border-moss-600 !text-white',
        className,
      )}
    >
      {phase === 'working' && <><span className="cx-ui-spinner" aria-hidden="true" /><span>{workingLabel}</span></>}
      {phase === 'done' && <><StatusGlyph kind="check" size={16} /><span>{doneLabel}</span></>}
      {phase === 'idle' && <>{idleIcon}<span>{idleLabel}</span></>}
    </button>
  );
}

export function CopyActionButton({
  text,
  label = 'Copy link',
  copiedLabel = 'Copied',
  className,
  onCopied,
}: {
  text: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
  onCopied?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  useEffect(() => () => { if (timerRef.current) window.clearTimeout(timerRef.current); }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* fallback silently */
    }
    setCopied(true);
    onCopied?.();
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <button
      type="button"
      onClick={copy}
      className={cx(
        'btn-ghost btn-sm transition-colors',
        copied && '!border-moss-600 !text-moss-700 !bg-moss-50',
        className,
      )}
    >
      {copied ? <StatusGlyph kind="copy" size={15} /> : null}
      <span>{copied ? copiedLabel : label}</span>
    </button>
  );
}

export function CompletionBanner({
  title,
  detail,
  kind = 'seal',
  action,
  className,
}: {
  title: string;
  detail?: string;
  kind?: ToastGlyphKind;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cx(
        'cx-completion-banner rounded-[14px] border border-moss-600/35 bg-moss-50/75 px-4 py-3.5 flex flex-wrap items-center gap-3',
        className,
      )}
    >
      <span className="text-moss-600 shrink-0">
        <StatusGlyph kind={kind} size={26} />
      </span>
      <div className="flex-1 min-w-[180px]">
        <p className="text-[13px] font-semibold text-ink">{title}</p>
        {detail && <p className="text-[11.5px] text-ink-soft mt-0.5 leading-snug">{detail}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/* ── editorial metric tile ── */
export function Stat({ label, value, sub, tone = 'neutral', onClick }: {
  label: string; value: number; sub?: React.ReactNode;
  tone?: 'neutral' | 'pine' | 'brass' | 'clay' | 'steel';
  onClick?: () => void;
}) {
  const tones: Record<string, string> = {
    neutral: 'text-ink',
    pine: 'text-pine-600',
    brass: 'text-brass-600',
    clay: 'text-clay-600',
    steel: 'text-steel-600',
  };
  return (
    <button
      onClick={onClick}
      disabled={!onClick}
      className={cx(
        'text-left rounded-[16px] p-5 border border-line bg-card transition-[border-color,background-color] duration-150 w-full',
        onClick && 'hover:border-pine-600 hover:bg-surface-elevated/50 cursor-pointer group',
      )}
    >
      <p className="cx-kicker group-hover:text-ink transition-colors">{label}</p>
      <p className={cx('font-editorial font-medium text-[38px] leading-none mt-3 tabular-nums tracking-[-0.04em]', tones[tone])}>
        <CountUp value={value} />
      </p>
      {sub && <p className="text-[11px] text-ink-faint mt-2 leading-tight">{sub}</p>}
    </button>
  );
}

/* ── skeleton loaders ── */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx('skeleton rounded-lg', className)} />;
}

export function TableSkeleton({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading records" className="card overflow-hidden">
      <div className="px-4 py-3 border-b border-line flex items-center gap-4 bg-surface-elevated/55">
        {Array.from({ length: cols }).map((_, i) => (
          <Skeleton key={i} className={cx('h-2.5 rounded', i === 0 ? 'w-20' : i === cols - 1 ? 'w-16 ml-auto' : 'flex-1 max-w-[140px]')} />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="px-4 py-3.5 border-b border-line-soft last:border-0 flex items-center gap-4">
          <Skeleton className="w-7 h-7 rounded-full shrink-0" />
          <Skeleton className={cx('h-3 rounded', r % 3 === 0 ? 'w-2/5' : r % 3 === 1 ? 'w-1/2' : 'w-1/3')} />
          <Skeleton className="h-3 flex-1 hidden sm:block rounded max-w-[180px]" />
          <Skeleton className="h-3 w-16 hidden md:block rounded ml-auto" />
        </div>
      ))}
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading workspace" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-line">
        <div className="space-y-2.5">
          <Skeleton className="h-2.5 w-28 rounded" />
          <Skeleton className="h-9 w-72 max-w-full rounded-md" />
          <Skeleton className="h-3 w-96 max-w-full rounded" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-28 rounded-[10px]" />
          <Skeleton className="h-9 w-32 rounded-[10px]" />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Skeleton className="lg:col-span-8 h-48 rounded-[20px]" />
        <Skeleton className="lg:col-span-4 h-48 rounded-[20px]" />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card p-5 space-y-3">
            <Skeleton className="h-2.5 w-20 rounded" />
            <Skeleton className="h-8 w-16 rounded-md" />
            <Skeleton className="h-2.5 w-28 rounded" />
          </div>
        ))}
      </div>

      <TableSkeleton rows={5} cols={4} />
      <span className="sr-only">Loading workspace…</span>
    </div>
  );
}

export function SplitViewSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading split view" className="grid lg:grid-cols-12 gap-4">
      <div className="lg:col-span-5 card p-5 space-y-4">
        <Skeleton className="h-3 w-28 rounded" />
        <Skeleton className="h-5 w-3/4 rounded" />
        <div className="space-y-3 pt-2 border-t border-line-soft">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex gap-3">
              <Skeleton className="w-7 h-7 rounded-full shrink-0" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3 w-1/3 rounded" />
                <Skeleton className="h-3 w-5/6 rounded" />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="lg:col-span-7 card p-6 space-y-4">
        <div className="flex justify-between items-center pb-4 border-b border-line-soft">
          <Skeleton className="h-4 w-44 rounded" />
          <Skeleton className="h-7 w-24 rounded-md" />
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export function WorkspaceBootSkeleton() {
  return (
    <div role="status" aria-live="polite" aria-label="Opening your workspace" className="min-h-screen flex bg-paper">
      <aside className="hidden lg:flex w-[84px] shrink-0 bg-[var(--cx-rail)] flex-col items-center py-5 gap-4 border-r border-white/10">
        <div className="w-10 h-10 rounded-[12px] bg-white/10 animate-pulse" />
        <div className="w-8 h-px bg-white/10 my-1" />
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="w-11 h-11 rounded-[13px] bg-white/10 animate-pulse" />
        ))}
      </aside>
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-[68px] border-b border-line bg-card/85 px-5 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Skeleton className="w-7 h-7 rounded-md lg:hidden" />
            <Skeleton className="h-4 w-40 rounded" />
          </div>
          <div className="flex items-center gap-2.5">
            <Skeleton className="h-8 w-44 rounded-lg hidden sm:block" />
            <Skeleton className="w-8 h-8 rounded-full" />
          </div>
        </header>
        <main className="flex-1 max-w-[1360px] w-full mx-auto px-5 lg:px-8 py-7">
          <DashboardSkeleton />
        </main>
      </div>
      <span className="sr-only">Opening your workspace…</span>
    </div>
  );
}

export function useSettling(key: string, ms = 260): boolean {
  const [settling, setSettling] = useState(true);
  useEffect(() => {
    setSettling(true);
    const t = window.setTimeout(() => setSettling(false), ms);
    return () => window.clearTimeout(t);
  }, [key, ms]);
  return settling;
}

/** Tactile date token: weekday over serif day number. */
export function DayBox({ iso, tone = 'blue' }: { iso: string; tone?: 'blue' | 'navy' }) {
  const d = new Date(iso + 'T00:00:00');
  return (
    <div className={cx(
      'w-11 h-11 rounded-[12px] flex flex-col items-center justify-center shrink-0 border',
      tone === 'navy'
        ? 'bg-[#170f42] text-white border-[#170f42]'
        : 'bg-surface-elevated text-ink border-line',
    )} aria-hidden="true">
      <small className="text-[8px] font-mono uppercase font-medium tracking-[0.12em] opacity-75 leading-none">
        {d.toLocaleDateString('en-GB', { weekday: 'short' })}
      </small>
      <b className="font-editorial font-medium text-[16px] leading-none mt-1 tabular-nums">
        {String(d.getDate()).padStart(2, '0')}
      </b>
    </div>
  );
}
