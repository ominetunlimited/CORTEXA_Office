import React, { useState } from 'react';
import { Field, Modal, Toggle } from './ui';
import { ImageCropperModal } from './ImageCropperModal';
import { IcCheck, IcEdit, IcEye, IcPlus, IcSearch, IcTrash } from './icons';
import { cx } from '../lib/utils';
import { LOGO_MIME_TYPES } from '../lib/org-branding';
import { STUDIO_ASSETS } from '../lib/studio-assets';
import {
  formatPlanPrice,
  type BlogCategory,
  type BlogPost,
  type BlogStatus,
  type CurrencyCode,
  type FeatureFlag,
  type FeatureStatus,
  type OminetPlatformState,
  type PaymentConfig,
  type PlanConfig,
  type PromoCode,
} from '../lib/ominet-platform';

const CURRENCIES: CurrencyCode[] = ['NGN', 'USD', 'GBP', 'EUR'];
const BLOG_CATEGORIES: BlogCategory[] = ['Product Update', 'Guide', 'Announcement', 'Security', 'Case Study'];
const BLOG_STATUSES: BlogStatus[] = ['draft', 'published', 'scheduled'];

/* ── 1. Plans, Pricing & Free Trial Periods ───────────────────────────── */
export function PlansManagerPanel({
  state,
  onCommit,
  onViewTenantsForPlan,
}: {
  state: OminetPlatformState;
  onCommit: (next: OminetPlatformState, action: string, target: string, msg?: string) => void;
  onViewTenantsForPlan: (tier: string) => void;
}) {
  const [editing, setEditing] = useState<PlanConfig | null>(null);
  const [creating, setCreating] = useState(false);

  const savePlan = (plan: PlanConfig) => {
    const exists = state.plans.some((p) => p.id === plan.id);
    const nextPlans = exists
      ? state.plans.map((p) => (p.id === plan.id ? plan : p))
      : [...state.plans, plan];
    onCommit(
      { ...state, plans: nextPlans },
      exists ? `Updated plan (${plan.freeTrialDays}d trial)` : `Created plan (${plan.freeTrialDays}d trial)`,
      plan.tier,
      `${plan.tier} plan saved & published to landing page`,
    );
    setEditing(null);
    setCreating(false);
  };

  const deletePlan = (plan: PlanConfig) => {
    if (state.plans.length <= 1) return;
    onCommit(
      { ...state, plans: state.plans.filter((p) => p.id !== plan.id) },
      'Removed plan tier',
      plan.tier,
      `${plan.tier} removed`,
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12.5px] text-ink-soft">
          Configure subscription plans, monthly/annual pricing, <strong>free trial periods</strong>, grace days, and included features. Active plans sync to the public Welcome page.
        </p>
        <button type="button" className="btn-primary btn-sm" onClick={() => setCreating(true)}>
          <IcPlus size={13} /> New plan
        </button>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5 items-stretch">
        {state.plans.map((p) => {
          const tenantCount = state.tenants.filter((t) => t.plan === p.tier).length;
          return (
            <div
              key={p.id}
              className={cx(
                'card p-5 flex flex-col justify-between gap-4',
                p.highlighted && 'border-pine-600/70',
                !p.active && 'opacity-65',
              )}
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-mono uppercase tracking-[0.1em] text-ink-faint">
                    {p.active ? (p.highlighted ? 'Recommended' : 'Active') : 'Hidden'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onViewTenantsForPlan(p.tier)}
                    className="text-[10.5px] font-mono text-pine-600 hover:underline cursor-pointer"
                  >
                    {tenantCount} org{tenantCount === 1 ? '' : 's'}
                  </button>
                </div>
                <div>
                  <h3 className="font-display font-bold text-[18px] text-ink">{p.tier}</h3>
                  <p className="font-display font-bold text-[22px] text-ink tabular-nums mt-0.5">
                    {formatPlanPrice(p.monthlyPrice, p.currency)}
                    {p.monthlyPrice > 0 && <span className="text-[11px] font-normal text-ink-faint"> / mo</span>}
                  </p>
                  {p.annualPrice > 0 && (
                    <p className="text-[11px] text-ink-faint font-mono tabular-nums">
                      {formatPlanPrice(p.annualPrice, p.currency)} / yr
                    </p>
                  )}
                </div>

                <div className="rounded-[9px] border border-line bg-surface-elevated/45 px-3 py-2 text-[11.5px]">
                  <p className="font-semibold text-ink">
                    {p.freeTrialDays > 0 ? `${p.freeTrialDays}-day free trial` : 'No trial period'}
                  </p>
                  <p className="text-ink-faint text-[10.5px]">
                    {p.graceDays > 0 ? `${p.graceDays}d grace · ` : ''}
                    {p.requireCardForTrial ? 'Card required' : 'No card required'}
                  </p>
                </div>

                <p className="text-[12px] text-ink-soft leading-relaxed">{p.tagline}</p>
                <p className="text-[11px] font-mono text-ink-faint">
                  {p.maxSeats === 0 ? 'Unlimited seats' : `Up to ${p.maxSeats} seats`} · {p.storageLabel} · {p.features.length} features
                </p>
              </div>

              <div className="flex items-center gap-1.5 pt-3 border-t border-line-soft">
                <button type="button" className="btn-ghost btn-sm flex-1" onClick={() => setEditing(p)}>
                  <IcEdit size={12} /> Configure
                </button>
                {state.plans.length > 1 && (
                  <button
                    type="button"
                    className="btn-ghost btn-sm !text-clay-600 !px-2"
                    aria-label={`Delete ${p.tier}`}
                    onClick={() => deletePlan(p)}
                  >
                    <IcTrash size={12} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {(editing || creating) && (
        <PlanEditorModal
          initial={editing}
          features={state.features}
          onClose={() => { setEditing(null); setCreating(false); }}
          onSave={savePlan}
        />
      )}
    </div>
  );
}

function PlanEditorModal({
  initial,
  features,
  onClose,
  onSave,
}: {
  initial: PlanConfig | null;
  features: FeatureFlag[];
  onClose: () => void;
  onSave: (p: PlanConfig) => void;
}) {
  const [tier, setTier] = useState(initial?.tier ?? '');
  const [tagline, setTagline] = useState(initial?.tagline ?? '');
  const [monthlyPrice, setMonthlyPrice] = useState(initial?.monthlyPrice ?? 0);
  const [annualPrice, setAnnualPrice] = useState(initial?.annualPrice ?? 0);
  const [currency, setCurrency] = useState<CurrencyCode>(initial?.currency ?? 'NGN');
  const [freeTrialDays, setFreeTrialDays] = useState(initial?.freeTrialDays ?? 14);
  const [graceDays, setGraceDays] = useState(initial?.graceDays ?? 7);
  const [requireCardForTrial, setRequireCardForTrial] = useState(initial?.requireCardForTrial ?? false);
  const [maxSeats, setMaxSeats] = useState(initial?.maxSeats ?? 50);
  const [storageLabel, setStorageLabel] = useState(initial?.storageLabel ?? '100 GB vault');
  const [highlighted, setHighlighted] = useState(initial?.highlighted ?? false);
  const [active, setActive] = useState(initial?.active ?? true);
  const [selected, setSelected] = useState<string[]>(initial?.features ?? ['registry', 'office_suite', 'internal_chat']);

  const toggleFeat = (key: string) =>
    setSelected((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-2xl"
      title={initial ? `Configure ${initial.tier} plan` : 'Create app plan'}
      subtitle="Set pricing, free trial duration, grace window, and included features."
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!tier.trim()}
            onClick={() => onSave({
              id: initial?.id ?? `plan_${Date.now()}`,
              tier: tier.trim(),
              tagline: tagline.trim(),
              monthlyPrice: Math.max(0, Number(monthlyPrice) || 0),
              annualPrice: Math.max(0, Number(annualPrice) || 0),
              currency,
              freeTrialDays: Math.max(0, Number(freeTrialDays) || 0),
              graceDays: Math.max(0, Number(graceDays) || 0),
              requireCardForTrial,
              maxSeats: Math.max(0, Number(maxSeats) || 0),
              storageLabel: storageLabel.trim() || '50 GB vault',
              highlighted,
              active,
              features: selected,
            })}
          >
            Save plan
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid sm:grid-cols-[1fr_110px] gap-3">
          <Field label="Plan name" req><input className="input" value={tier} onChange={(e) => setTier(e.target.value)} placeholder="e.g. Professional" /></Field>
          <Field label="Currency">
            <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value as CurrencyCode)}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Tagline"><input className="input" value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="Short summary shown to organisations" /></Field>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Monthly price"><input type="number" min={0} className="input" value={monthlyPrice} onChange={(e) => setMonthlyPrice(Number(e.target.value))} /></Field>
          <Field label="Annual price"><input type="number" min={0} className="input" value={annualPrice} onChange={(e) => setAnnualPrice(Number(e.target.value))} /></Field>
          <Field label="Free trial (days)"><input type="number" min={0} max={365} className="input" value={freeTrialDays} onChange={(e) => setFreeTrialDays(Number(e.target.value))} /></Field>
          <Field label="Grace period (days)"><input type="number" min={0} max={180} className="input" value={graceDays} onChange={(e) => setGraceDays(Number(e.target.value))} /></Field>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Max seats (0 = unlimited)"><input type="number" min={0} className="input" value={maxSeats} onChange={(e) => setMaxSeats(Number(e.target.value))} /></Field>
          <Field label="Storage allowance"><input className="input" value={storageLabel} onChange={(e) => setStorageLabel(e.target.value)} placeholder="100 GB vault" /></Field>
        </div>

        <div className="flex flex-wrap items-center gap-5 pt-1">
          <label className="flex items-center gap-2 text-[12.5px]">
            <Toggle checked={active} onChange={setActive} /> <span>Active / public</span>
          </label>
          <label className="flex items-center gap-2 text-[12.5px]">
            <Toggle checked={highlighted} onChange={setHighlighted} /> <span>Recommended badge</span>
          </label>
          <label className="flex items-center gap-2 text-[12.5px]">
            <Toggle checked={requireCardForTrial} onChange={setRequireCardForTrial} /> <span>Require card for trial</span>
          </label>
        </div>

        <div className="pt-3 border-t border-line-soft space-y-2">
          <p className="text-[12px] font-semibold text-ink">Included features ({selected.length})</p>
          <div className="grid sm:grid-cols-2 gap-2 max-h-[200px] overflow-y-auto pr-1">
            {features.map((f) => {
              const on = selected.includes(f.key);
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => toggleFeat(f.key)}
                  className={cx(
                    'flex items-center justify-between gap-2 p-2 rounded-[9px] border text-left text-[12px] cursor-pointer transition-colors',
                    on ? 'border-pine-600/70 bg-surface-elevated text-ink font-medium' : 'border-line text-ink-soft hover:text-ink',
                  )}
                >
                  <span className="truncate">{f.name}</span>
                  {on && <IcCheck size={13} className="text-pine-600 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ── 2. Payment Gateways, Bank Details & Promo Codes ──────────────────── */
export function PaymentsPanel({
  state,
  onCommit,
}: {
  state: OminetPlatformState;
  onCommit: (next: OminetPlatformState, action: string, target: string, msg?: string) => void;
}) {
  const [pay, setPay] = useState<PaymentConfig>(state.payments);
  const [promoOpen, setPromoOpen] = useState(false);

  const saveConfig = (nextPay: PaymentConfig, action: string, target: string, msg?: string) => {
    setPay(nextPay);
    onCommit({ ...state, payments: nextPay }, action, target, msg);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-brass-300 bg-brass-50/70 px-4 py-3 text-[12px] text-ink-soft">
        <strong className="text-ink">Security note:</strong> Gateway toggles, currencies, tax, bank instructions, and promo codes are configured here inside the encrypted vault. Live secret API keys (Paystack / Flutterwave / Stripe) are never entered in browser UI — configure them in server environment variables during deployment.
      </div>

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        {/* Gateways */}
        <div className="card p-5 space-y-3">
          <div className="pb-2 border-b border-line-soft">
            <h3 className="font-display font-bold text-[15px] text-ink">Payment gateways</h3>
            <p className="text-[11.5px] text-ink-faint">Enable processors and switch between test/live mode flags.</p>
          </div>
          {pay.gateways.map((gw) => (
            <div key={gw.id} className="p-3 rounded-[11px] border border-line bg-surface-elevated/35 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[13px] font-semibold text-ink">{gw.name}</p>
                  <p className="text-[11px] font-mono text-ink-faint">{gw.currencies}</p>
                </div>
                <Toggle
                  checked={gw.enabled}
                  onChange={(v) =>
                    saveConfig(
                      { ...pay, gateways: pay.gateways.map((g) => (g.id === gw.id ? { ...g, enabled: v } : g)) },
                      `${v ? 'Enabled' : 'Disabled'} payment gateway`,
                      gw.name,
                      `${gw.name} ${v ? 'enabled' : 'disabled'}`,
                    )
                  }
                />
              </div>
              <p className="text-[11.5px] text-ink-soft">{gw.note}</p>
              <div className="flex items-center gap-2">
                {(['test', 'live'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() =>
                      saveConfig(
                        { ...pay, gateways: pay.gateways.map((g) => (g.id === gw.id ? { ...g, mode } : g)) },
                        `Switched ${gw.name} to ${mode} mode`,
                        gw.name,
                        `${gw.name} set to ${mode} mode`,
                      )
                    }
                    className={cx(
                      'px-2.5 py-1 rounded-[7px] text-[10.5px] font-mono uppercase border cursor-pointer',
                      gw.mode === mode ? 'border-pine-600/70 bg-card text-ink font-semibold' : 'border-line text-ink-faint',
                    )}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Billing rules & Bank transfer */}
        <div className="space-y-4">
          <div className="card p-5 space-y-3">
            <h3 className="font-display font-bold text-[15px] text-ink pb-2 border-b border-line-soft">Billing &amp; tax rules</h3>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Default currency">
                <select className="input" value={pay.defaultCurrency} onChange={(e) => setPay({ ...pay, defaultCurrency: e.target.value as CurrencyCode })}>
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
              <Field label="VAT / Tax (%)"><input type="number" step="0.5" min={0} max={50} className="input" value={pay.vatPercent} onChange={(e) => setPay({ ...pay, vatPercent: Number(e.target.value) || 0 })} /></Field>
              <Field label="Invoice prefix"><input className="input font-mono uppercase" maxLength={6} value={pay.invoicePrefix} onChange={(e) => setPay({ ...pay, invoicePrefix: e.target.value.toUpperCase() })} /></Field>
              <Field label="Settlement days"><input type="number" min={0} max={60} className="input" value={pay.settlementDays} onChange={(e) => setPay({ ...pay, settlementDays: Number(e.target.value) || 0 })} /></Field>
            </div>
            <Field label="Billing contact email"><input className="input" type="email" value={pay.billingEmail} onChange={(e) => setPay({ ...pay, billingEmail: e.target.value })} /></Field>

            <div className="pt-2 border-t border-line-soft space-y-2.5">
              <p className="text-[12px] font-semibold text-ink">Bank transfer / invoice instructions</p>
              <Field label="Bank name"><input className="input" value={pay.bankDetails.bankName} onChange={(e) => setPay({ ...pay, bankDetails: { ...pay.bankDetails, bankName: e.target.value } })} /></Field>
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Account name"><input className="input" value={pay.bankDetails.accountName} onChange={(e) => setPay({ ...pay, bankDetails: { ...pay.bankDetails, accountName: e.target.value } })} /></Field>
                <Field label="Account number"><input className="input font-mono" value={pay.bankDetails.accountNumber} onChange={(e) => setPay({ ...pay, bankDetails: { ...pay.bankDetails, accountNumber: e.target.value } })} /></Field>
              </div>
              <Field label="Payment note"><input className="input" value={pay.bankDetails.note} onChange={(e) => setPay({ ...pay, bankDetails: { ...pay.bankDetails, note: e.target.value } })} /></Field>
            </div>

            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => saveConfig(pay, 'Updated billing & bank settings', 'Payments', 'Billing settings saved to encrypted vault')}
            >
              Save billing settings
            </button>
          </div>

          {/* Promo codes */}
          <div className="card p-5 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-line-soft">
              <h3 className="font-display font-bold text-[14.5px] text-ink">Discount &amp; promo codes ({pay.promos.length})</h3>
              <button type="button" className="btn-ghost btn-sm" onClick={() => setPromoOpen(true)}><IcPlus size={12} /> Add code</button>
            </div>
            <div className="divide-y divide-line-soft">
              {pay.promos.map((pr) => (
                <div key={pr.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-semibold font-mono text-ink">{pr.code} <span className="font-sans font-normal text-pine-600">· {pr.percentOff}% off</span></p>
                    <p className="text-[11px] text-ink-faint">{pr.usedCount}/{pr.maxUses} used · expires {pr.expiresAt}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Toggle
                      checked={pr.active}
                      onChange={(v) =>
                        saveConfig(
                          { ...pay, promos: pay.promos.map((x) => (x.id === pr.id ? { ...x, active: v } : x)) },
                          `${v ? 'Activated' : 'Paused'} promo code`,
                          pr.code,
                          `${pr.code} ${v ? 'active' : 'paused'}`,
                        )
                      }
                    />
                    <button
                      type="button"
                      className="btn-ghost btn-sm !text-clay-600 !px-1.5"
                      aria-label={`Remove ${pr.code}`}
                      onClick={() =>
                        saveConfig(
                          { ...pay, promos: pay.promos.filter((x) => x.id !== pr.id) },
                          'Removed promo code',
                          pr.code,
                          `${pr.code} removed`,
                        )
                      }
                    >
                      <IcTrash size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {promoOpen && (
        <AddPromoModal
          onClose={() => setPromoOpen(false)}
          onAdd={(pr) => {
            saveConfig({ ...pay, promos: [pr, ...pay.promos] }, `Created promo code (${pr.percentOff}% off)`, pr.code, `${pr.code} added`);
            setPromoOpen(false);
          }}
        />
      )}
    </div>
  );
}

function AddPromoModal({ onClose, onAdd }: { onClose: () => void; onAdd: (p: PromoCode) => void }) {
  const [code, setCode] = useState('');
  const [percentOff, setPercentOff] = useState(20);
  const [maxUses, setMaxUses] = useState(50);
  const [expiresAt, setExpiresAt] = useState('2027-12-31');
  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-sm"
      title="Create promo code"
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!code.trim()}
            onClick={() => onAdd({
              id: `pr_${Date.now()}`,
              code: code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
              percentOff: Math.min(100, Math.max(1, percentOff)),
              maxUses: Math.max(1, maxUses),
              usedCount: 0,
              expiresAt,
              active: true,
            })}
          >
            Create code
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Promo code" req><input className="input font-mono uppercase" value={code} onChange={(e) => setCode(e.target.value)} placeholder="GOVT25" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Discount (%)"><input type="number" min={1} max={100} className="input" value={percentOff} onChange={(e) => setPercentOff(Number(e.target.value))} /></Field>
          <Field label="Max uses"><input type="number" min={1} className="input" value={maxUses} onChange={(e) => setMaxUses(Number(e.target.value))} /></Field>
        </div>
        <Field label="Expires on"><input type="date" className="input" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

/* ── 3. Ecosystem Features & Rollout Controls ─────────────────────────── */
export function FeaturesPanel({
  state,
  onCommit,
}: {
  state: OminetPlatformState;
  onCommit: (next: OminetPlatformState, action: string, target: string, msg?: string) => void;
}) {
  const [q, setQ] = useState('');
  const [addOpen, setAddOpen] = useState(false);

  const filtered = state.features.filter((f) => {
    if (!q.trim()) return true;
    const qq = q.toLowerCase();
    return [f.name, f.key, f.area, f.description].some((v) => v.toLowerCase().includes(qq));
  });

  const updateFlag = (id: string, patch: Partial<FeatureFlag>, label: string) => {
    const nextFeatures = state.features.map((f) => (f.id === id ? { ...f, ...patch } : f));
    onCommit({ ...state, features: nextFeatures }, `Updated feature flag (${label})`, nextFeatures.find((x) => x.id === id)?.name ?? id);
  };

  return (
    <div className="space-y-3">
      <div className="card p-3 flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-2 flex-1 min-w-[200px] px-2.5 h-[36px] rounded-[9px] border border-line bg-surface-elevated/50">
          <IcSearch size={14} className="text-ink-faint shrink-0" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search platform features, keys, or areas…"
            className="bg-transparent border-0 outline-none text-[12.5px] text-ink w-full"
          />
        </div>
        <button type="button" className="btn-primary btn-sm" onClick={() => setAddOpen(true)}>
          <IcPlus size={13} /> Add feature
        </button>
      </div>

      <div className="card divide-y divide-line-soft overflow-hidden">
        {filtered.map((f) => (
          <div key={f.id} className="p-4 flex flex-wrap items-center gap-4">
            <div className="flex-1 min-w-[220px]">
              <p className="text-[13.5px] font-semibold text-ink">
                {f.name}{' '}
                <span className="font-mono text-[10.5px] font-normal text-ink-faint">· {f.key} · {f.area}</span>
              </p>
              <p className="text-[12px] text-ink-soft mt-0.5">{f.description}</p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <label className="flex items-center gap-2 text-[11px] font-mono text-ink-faint">
                <span>Rollout {f.rolloutPercent}%</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={f.rolloutPercent}
                  onChange={(e) => updateFlag(f.id, { rolloutPercent: Number(e.target.value) }, `${e.target.value}%`)}
                  className="w-20 accent-pine-600 cursor-pointer"
                />
              </label>
              <select
                className="input !w-auto !py-1 !px-2 text-[12px]"
                value={f.status}
                onChange={(e) => updateFlag(f.id, { status: e.target.value as FeatureStatus }, e.target.value)}
              >
                <option value="enabled">Enabled</option>
                <option value="plan-gated">Plan-gated</option>
                <option value="beta">Beta</option>
                <option value="disabled">Disabled</option>
              </select>
            </div>
          </div>
        ))}
      </div>

      {addOpen && (
        <AddFeatureModal
          onClose={() => setAddOpen(false)}
          onAdd={(f) => {
            onCommit({ ...state, features: [f, ...state.features] }, 'Added feature flag', f.name, `${f.name} added`);
            setAddOpen(false);
          }}
        />
      )}
    </div>
  );
}

function AddFeatureModal({ onClose, onAdd }: { onClose: () => void; onAdd: (f: FeatureFlag) => void }) {
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [area, setArea] = useState('Suite');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<FeatureStatus>('beta');
  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-md"
      title="Add feature flag"
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!name.trim()}
            onClick={() => onAdd({
              id: `ft_${Date.now()}`,
              key: (key.trim() || name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')).slice(0, 32),
              name: name.trim(),
              area: area.trim() || 'Core',
              description: description.trim() || 'Platform-managed capability.',
              status,
              rolloutPercent: status === 'disabled' ? 0 : 100,
            })}
          >
            Add feature
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Feature name" req><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Digital Signatures v2" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Feature key"><input className="input font-mono" value={key} onChange={(e) => setKey(e.target.value)} placeholder="esign_v2" /></Field>
          <Field label="Area"><input className="input" value={area} onChange={(e) => setArea(e.target.value)} /></Field>
        </div>
        <Field label="Description"><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label="Initial status">
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value as FeatureStatus)}>
            <option value="enabled">Enabled</option>
            <option value="beta">Beta</option>
            <option value="plan-gated">Plan-gated</option>
            <option value="disabled">Disabled</option>
          </select>
        </Field>
      </div>
    </Modal>
  );
}

/* ── 4. Blog & Platform Updates CMS (with cover image cropper) ────────── */
export function BlogCmsPanel({
  state,
  actorName,
  onCommit,
}: {
  state: OminetPlatformState;
  actorName: string;
  onCommit: (next: OminetPlatformState, action: string, target: string, msg?: string) => void;
}) {
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [editing, setEditing] = useState<BlogPost | null>(null);
  const [creating, setCreating] = useState(false);
  const [preview, setPreview] = useState<BlogPost | null>(null);

  const filtered = state.blog
    .filter((b) => (!statusFilter || b.status === statusFilter))
    .filter((b) => {
      if (!q.trim()) return true;
      const qq = q.toLowerCase();
      return [b.title, b.category, b.author, b.excerpt].some((v) => v.toLowerCase().includes(qq));
    })
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

  const savePost = (post: BlogPost) => {
    const exists = state.blog.some((b) => b.id === post.id);
    const nextBlog = exists ? state.blog.map((b) => (b.id === post.id ? post : b)) : [post, ...state.blog];
    onCommit(
      { ...state, blog: nextBlog },
      exists ? `Updated blog post (${post.status})` : `Created blog post (${post.status})`,
      post.title,
      post.status === 'published' ? 'Published to public Welcome page' : 'Blog post saved',
    );
    setEditing(null);
    setCreating(false);
  };

  return (
    <div className="space-y-4">
      <div className="card p-3 flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-2 flex-1 min-w-[200px] px-2.5 h-[36px] rounded-[9px] border border-line bg-surface-elevated/50">
          <IcSearch size={14} className="text-ink-faint shrink-0" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search blog posts, guides, announcements…"
            className="bg-transparent border-0 outline-none text-[12.5px] text-ink w-full"
          />
        </div>
        <select className="input !w-auto !py-1.5 text-[12.5px]" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option value="published">Published</option>
          <option value="draft">Draft</option>
          <option value="scheduled">Scheduled</option>
        </select>
        <button type="button" className="btn-primary btn-sm" onClick={() => setCreating(true)}>
          <IcPlus size={13} /> New article
        </button>
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4 items-stretch">
        {filtered.map((post) => (
          <article key={post.id} className="card overflow-hidden flex flex-col">
            <div className="relative h-40 bg-[#140e38] overflow-hidden shrink-0">
              {post.coverImage ? (
                <img src={post.coverImage} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full grid place-items-center text-[11px] font-mono text-white/50">NO COVER</div>
              )}
            </div>
            <div className="p-4 flex-1 flex flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono">
                  <span className="text-ink-faint uppercase">{post.category}</span>
                  <span className={cx(post.status === 'published' ? 'text-pine-600' : post.status === 'scheduled' ? 'text-brass-600' : 'text-ink-faint')}>
                    {post.status}{post.featured ? ' · featured' : ''}
                  </span>
                </div>
                <h3 className="font-display font-bold text-[14.5px] text-ink leading-snug">{post.title}</h3>
                <p className="text-[12px] text-ink-soft line-clamp-2">{post.excerpt}</p>
                <p className="text-[11px] text-ink-faint font-mono">{post.author} · {post.publishedAt} · {post.readMinutes} min read</p>
              </div>
              <div className="flex items-center gap-1.5 pt-2.5 border-t border-line-soft">
                <button type="button" className="btn-ghost btn-sm" onClick={() => setPreview(post)}><IcEye size={12} /> Preview</button>
                <button type="button" className="btn-ghost btn-sm" onClick={() => setEditing(post)}><IcEdit size={12} /> Edit</button>
                <button
                  type="button"
                  className="btn-ghost btn-sm !text-clay-600 ml-auto !px-2"
                  aria-label={`Delete ${post.title}`}
                  onClick={() => onCommit({ ...state, blog: state.blog.filter((b) => b.id !== post.id) }, 'Deleted blog post', post.title, 'Article deleted')}
                >
                  <IcTrash size={12} />
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>

      {(editing || creating) && (
        <BlogEditorModal
          initial={editing}
          defaultAuthor={actorName}
          onClose={() => { setEditing(null); setCreating(false); }}
          onSave={savePost}
        />
      )}

      {preview && (
        <Modal
          open
          onClose={() => setPreview(null)}
          w="max-w-2xl"
          title={preview.title}
          subtitle={`${preview.category} · ${preview.author} · ${preview.publishedAt} · ${preview.readMinutes} min read`}
          footer={<button type="button" className="btn-primary" onClick={() => setPreview(null)}>Close preview</button>}
        >
          <div className="space-y-4">
            {preview.coverImage && (
              <img src={preview.coverImage} alt="" className="w-full aspect-[16/9] object-cover rounded-xl border border-line" />
            )}
            <p className="text-[14px] font-medium text-ink leading-relaxed">{preview.excerpt}</p>
            <div className="text-[13.5px] text-ink-soft leading-relaxed whitespace-pre-wrap border-t border-line-soft pt-3">
              {preview.body}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function BlogEditorModal({
  initial,
  defaultAuthor,
  onClose,
  onSave,
}: {
  initial: BlogPost | null;
  defaultAuthor: string;
  onClose: () => void;
  onSave: (p: BlogPost) => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [category, setCategory] = useState<BlogCategory>(initial?.category ?? 'Product Update');
  const [author, setAuthor] = useState(initial?.author ?? defaultAuthor);
  const [excerpt, setExcerpt] = useState(initial?.excerpt ?? '');
  const [body, setBody] = useState(initial?.body ?? '');
  const [coverImage, setCoverImage] = useState(initial?.coverImage ?? STUDIO_ASSETS.civicWorkspace);
  const [status, setStatus] = useState<BlogStatus>(initial?.status ?? 'draft');
  const [featured, setFeatured] = useState(initial?.featured ?? false);
  const [publishedAt, setPublishedAt] = useState(initial?.publishedAt ?? new Date().toISOString().slice(0, 10));
  const [cropSrc, setCropSrc] = useState('');

  const onPickCover = (file?: File) => {
    if (!file || !LOGO_MIME_TYPES.includes(file.type)) return;
    const reader = new FileReader();
    reader.onload = () => { if (typeof reader.result === 'string') setCropSrc(reader.result); };
    reader.readAsDataURL(file);
  };

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || `post-${Date.now()}`;
  const readMinutes = Math.max(1, Math.round((body.trim().split(/\s+/).filter(Boolean).length || 80) / 180));

  return (
    <>
      <Modal
        open
        onClose={onClose}
        w="max-w-2xl"
        title={initial ? 'Edit blog article' : 'Write new article'}
        subtitle="Published articles appear live on the CORTEXA Welcome page."
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className="btn-primary"
              disabled={!title.trim() || !excerpt.trim()}
              onClick={() => onSave({
                id: initial?.id ?? `post_${Date.now()}`,
                title: title.trim(),
                slug,
                category,
                author: author.trim() || defaultAuthor,
                excerpt: excerpt.trim(),
                body: body.trim() || excerpt.trim(),
                coverImage,
                status,
                featured,
                readMinutes,
                publishedAt,
                updatedAt: new Date().toISOString(),
              })}
            >
              {status === 'published' ? 'Save & publish' : 'Save article'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Article title" req><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Launching Sovereign Offline Sync" /></Field>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Field label="Category">
              <select className="input" value={category} onChange={(e) => setCategory(e.target.value as BlogCategory)}>
                {BLOG_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Status">
              <select className="input" value={status} onChange={(e) => setStatus(e.target.value as BlogStatus)}>
                {BLOG_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="Publish date"><input type="date" className="input" value={publishedAt} onChange={(e) => setPublishedAt(e.target.value)} /></Field>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Author"><input className="input" value={author} onChange={(e) => setAuthor(e.target.value)} /></Field>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-[12.5px]">
                <Toggle checked={featured} onChange={setFeatured} /> <span>Feature on landing page</span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl border border-line bg-surface-elevated/35">
            {coverImage && <img src={coverImage} alt="" className="w-28 h-16 rounded-lg object-cover border border-line shrink-0" />}
            <div className="space-y-1 flex-1 min-w-[180px]">
              <p className="text-[12px] font-semibold text-ink">Cover image (16:9 cropped)</p>
              <label className="btn-ghost btn-sm cursor-pointer inline-flex">
                <span>Upload &amp; crop cover</span>
                <input type="file" accept={LOGO_MIME_TYPES.join(',')} className="sr-only" onChange={(e) => { onPickCover(e.target.files?.[0]); e.currentTarget.value = ''; }} />
              </label>
            </div>
          </div>

          <Field label="Short excerpt" req><textarea className="input !h-16 py-2" value={excerpt} onChange={(e) => setExcerpt(e.target.value)} placeholder="One or two sentences summarising the article" /></Field>
          <Field label="Article body"><textarea className="input !h-36 py-2" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write the full update or announcement…" /></Field>
        </div>
      </Modal>

      <ImageCropperModal
        open={Boolean(cropSrc)}
        src={cropSrc}
        title="Crop blog cover image"
        defaultPreset="banner"
        allowPresets={['banner']}
        defaultBg="dark"
        onCancel={() => setCropSrc('')}
        onApply={(url) => { setCoverImage(url); setCropSrc(''); }}
      />
    </>
  );
}
