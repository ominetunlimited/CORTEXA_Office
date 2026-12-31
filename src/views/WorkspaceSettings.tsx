import { BACKEND_MODE } from '../lib/supabase';
import { DOC_LANGS, docLangFor } from '../docs/i18n';
import { LOCK_BACKGROUNDS, normalisePolicy } from '../lib/lock';
import React, { useCallback, useEffect, useState } from 'react';
import * as idn from '../lib/identity';
import { useStore } from '../lib/store';
import { SECTORS } from '../lib/sectors';
import { Toggle, Field, Skeleton } from '../components/ui';
import { cx, fmtDateTime } from '../lib/utils';

/* Server-backed workspace settings. Shown in backend mode only: in demo mode
   there is no server, so these screens would be decorative and are not offered. */

const TERM_LABELS: Record<string, string> = {
  head_of_organisation: 'Head of the organisation', chief_administrator: 'Chief administrator', governing_body: 'Governing body',
  registry: 'Registry', staff: 'Staff', unit: 'Departments are called', funder: 'Funders are called',
};

function useLoad<T>(fn: () => Promise<idn.Result<T>>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);
  useEffect(() => {
    let alive = true;
    run().then((r) => { if (!alive) return; if (r.ok) { setData((r.data ?? null) as T | null); setErr(''); } else setErr(r.error ?? 'Could not load.'); });
    return () => { alive = false; };
  }, [run, tick]);
  return { data, err, reload: () => setTick((t) => t + 1) };
}

export function WorkspaceTab() {
  const { org, sector, toast, reloadWorkspace } = useStore();
  const orgId = org?.id ?? '';
  const upg = useLoad(() => idn.templateUpgradeStatus(orgId), [orgId]);
  const terms = sector?.terminology ?? {};
  const options = sector?.term_options ?? {};
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { setDraft({ ...terms }); }, [sector]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!org) return null;

  const changed = Object.keys(draft).some((k) => draft[k] !== terms[k]);
  const save = async () => {
    setBusy(true);
    const r = await idn.updateOrgConfig(orgId, 'terminology', draft);
    setBusy(false);
    if (!r.ok) return toast(r.error ?? 'Could not save.', 'error');
    toast('Terminology saved.', 'success');
    await reloadWorkspace();
  };
  const upgrade = async () => {
    setBusy(true);
    const r = await idn.applyTemplateUpgrade(orgId);
    setBusy(false);
    if (!r.ok) return toast(r.error ?? 'Could not apply the update.', 'error');
    toast((r.data?.length ?? 0) > 0 ? `Update applied. ${r.data!.length} new item${r.data!.length === 1 ? '' : 's'} added.` : 'Update applied.', 'success');
    upg.reload(); await reloadWorkspace();
  };
  const sectorName = SECTORS.find((s) => s.key === (org.sector ?? ''))?.name ?? sector?.name ?? 'Not chosen';

  return (
    <div className="max-w-3xl space-y-4">
      <section className="card p-4">
        <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-faint">Workspace type</p>
        <p className="text-[15px] font-semibold text-ink mt-1">{sectorName}</p>
        <p className="text-[12px] text-ink-soft mt-1 max-w-xl">{sector?.description}</p>
        {upg.data && <p className="text-[11.5px] text-ink-faint mt-2">Template version {upg.data.current}{upg.data.available ? `, version ${upg.data.latest} is available` : ', up to date'}.</p>}
        {upg.err && <p className="text-[11.5px] text-clay-600 mt-2" role="alert">{upg.err}</p>}
        {upg.data?.available && (
          <div className="mt-3 rounded-lg bg-line-soft p-3">
            <p className="text-[12.5px] text-ink">An update to your {sectorName.toLowerCase()} template is available.</p>
            <p className="text-[11.5px] text-ink-soft mt-1">It only adds things your workspace does not have yet. Nothing you have changed is overwritten, and new modules arrive switched off.</p>
            {upg.data.additions.length > 0 && <p className="text-[11.5px] text-ink-faint mt-1">Adds: {upg.data.additions.join(', ')}</p>}
            <button className="btn btn-primary btn-sm mt-2" disabled={busy} onClick={upgrade}>Apply update</button>
          </div>
        )}
      </section>

      {BACKEND_MODE && (
        <section className="card p-4">
          <p className="text-[13px] font-semibold text-ink">Document language</p>
          <p className="text-[12px] text-ink-soft mt-1 mb-3">The language that receipts, invoices and letters are printed in by default. Each document can still be changed when it is issued. Hausa, Yoruba and Igbo are not available yet.</p>
          <select className="input max-w-xs" aria-label="Organisation document language" value={docLangFor(org.language)} onChange={async (e) => {
            const r = await idn.setOrgLanguage(orgId, e.target.value); if (!r.ok) return toast(r.error ?? 'Could not save.', 'error');
            toast('Document language saved.', 'success'); await reloadWorkspace();
          }}>{DOC_LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}{l.native !== l.name ? ` (${l.native})` : ''}</option>)}</select>
        </section>
      )}

      <section className="card p-4">
        <p className="text-[13px] font-semibold text-ink">Terminology</p>
        <p className="text-[12px] text-ink-soft mt-1 mb-3">Choose the words your institution actually uses. Screens that support it will follow.</p>
        <div className="grid sm:grid-cols-2 gap-3">
          {Object.keys(terms).map((k) => (
            <Field key={k} label={TERM_LABELS[k] ?? k.replace(/_/g, ' ')}>
              {options[k] ? (
                <select className="input" value={draft[k] ?? ''} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}>
                  {Array.from(new Set([terms[k], ...options[k]])).map((o) => <option key={o}>{o}</option>)}
                </select>
              ) : (
                <input className="input" maxLength={80} value={draft[k] ?? ''} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
              )}
            </Field>
          ))}
        </div>
        <button className="btn btn-primary btn-sm mt-3" disabled={!changed || busy} onClick={save}>Save terminology</button>
      </section>

      <Specialisation orgId={orgId} />

      <ConfigHistory orgId={orgId} />

      <LockPolicySection orgId={orgId} />
    </div>
  );
}

/** Turn a preview path such as "departments:food_safety" into plain words. */
function additionText(paths: string[]): string[] {
  const by: Record<string, string[]> = {};
  for (const p of paths) {
    const [sec, item] = p.split(':');
    const top = sec.split('.')[0];
    (by[top] ??= []).push(item ? item.replace(/_/g, ' ') : '');
  }
  return Object.entries(by).map(([sec, items]) => {
    const named = items.filter(Boolean);
    return `${sectionName(sec)}: ${named.length ? named.join(', ') : 'new section'}`;
  });
}

function Specialisation({ orgId }: { orgId: string }) {
  const { toast, reloadWorkspace } = useStore();
  const list = useLoad(() => idn.subsectorOverlays(orgId), [orgId]);
  const [pick, setPick] = useState<string | null>(null);
  const [adds, setAdds] = useState<string[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const rows = (list.data ?? []) as idn.SubsectorOverlay[];
  const applied = rows.find((r) => r.applied);
  if (list.data && rows.length === 0) return null;
  const preview = async (key: string) => {
    setPick(key); setAdds(null); setErr('');
    const r = await idn.previewSubsectorOverlay(orgId, key);
    if (r.ok) setAdds(r.data ?? []); else setErr(r.error ?? 'Could not preview.');
  };
  const apply = async () => {
    if (!pick) return;
    setBusy(true);
    const r = await idn.applySubsectorOverlay(orgId, pick);
    setBusy(false);
    if (!r.ok) return toast(r.error ?? 'Could not apply.', 'error');
    toast('Specialisation added to your workspace.', 'success');
    setPick(null); setAdds(null); list.reload(); await reloadWorkspace();
  };
  return (
    <section className="card p-4" aria-labelledby="cfg-subsector">
      <p id="cfg-subsector" className="text-[13px] font-semibold text-ink">Specialisation</p>
      <p className="text-[12px] text-ink-soft mt-1 mb-3">A specialisation adds departments, workflows, document types and reports that suit your kind of organisation. It only adds. Nothing you have is removed, and any module it suggests stays switched off until you turn it on. You can undo it from the configuration history.</p>
      {list.err && <p className="text-[11.5px] text-clay-600" role="alert">{list.err}</p>}
      {!list.err && !list.data && <div className="space-y-2 py-2" role="status" aria-label="Loading"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" /></div>}
      {applied && <p className="text-[12.5px] text-ink mb-2">Applied: <span className="font-semibold">{applied.label}</span></p>}
      {!applied && rows.length > 0 && (
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.key} className="py-2 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12.5px] text-ink">{r.label}</p>
                <p className="text-[11.5px] text-ink-faint">{r.description}</p>
              </div>
              <button className="btn btn-sm shrink-0" aria-pressed={pick === r.key} onClick={() => preview(r.key)}>Preview</button>
            </li>
          ))}
        </ul>
      )}
      {pick && !applied && (
        <div className="mt-3 rounded-lg bg-line-soft p-3" role="region" aria-live="polite" aria-label="Specialisation preview">
          <p className="text-[12.5px] font-semibold text-ink">What would be added</p>
          {err && <p className="text-[11.5px] text-clay-600" role="alert">{err}</p>}
          {adds && adds.length === 0 && <p className="text-[11.5px] text-ink-soft mt-1">Your workspace already has everything in this specialisation.</p>}
          {adds && additionText(adds).map((t) => <p key={t} className="text-[11.5px] text-ink-soft mt-1">{t}</p>)}
          <div className="flex gap-2 mt-2">
            <button className="btn btn-primary btn-sm" disabled={busy || !adds || adds.length === 0} onClick={apply}>Add to my workspace</button>
            <button className="btn btn-sm" disabled={busy} onClick={() => { setPick(null); setAdds(null); }}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}

const SECTION_LABEL: Record<string, string> = {
  terminology: 'Terminology', departments: 'Departments', roles: 'Roles', dashboard: 'Dashboard priorities', workflows: 'Workflows',
  document_categories: 'Document categories', correspondence_categories: 'Correspondence categories', reports: 'Reports',
  notifications: 'Notifications', metadata: 'Record fields', structure: 'Structure', term_options: 'Term choices', onboarding: 'Onboarding',
  subsectors: 'Subsectors', modules: 'Module recommendations', privacy: 'Privacy safeguards',
};
const sectionName = (k: string) => SECTION_LABEL[k] ?? k.replace(/_/g, ' ');
const CHANGE_WORD: Record<string, string> = { added: 'would be added', removed: 'would be removed', changed: 'would change' };

function ConfigHistory({ orgId }: { orgId: string }) {
  const { toast, reloadWorkspace } = useStore();
  const hist = useLoad(() => idn.configRevisions(orgId), [orgId]);
  const [pick, setPick] = useState<number | null>(null);
  const [diff, setDiff] = useState<idn.ConfigDiffRow[] | null>(null);
  const [diffErr, setDiffErr] = useState('');
  const [busy, setBusy] = useState(false);
  const rows = (hist.data ?? []) as idn.ConfigRevision[];
  const preview = async (rev: number) => {
    setPick(rev); setDiff(null); setDiffErr('');
    const r = await idn.configRevisionDiff(orgId, rev);
    if (r.ok) setDiff(r.data ?? []); else setDiffErr(r.error ?? 'Could not preview.');
  };
  const roll = async () => {
    if (pick == null) return;
    setBusy(true);
    const r = await idn.rollbackOrgConfig(orgId, pick);
    setBusy(false);
    if (!r.ok) return toast(r.error ?? 'Could not roll back.', 'error');
    toast(`Restored revision ${pick}.`, 'success');
    setPick(null); setDiff(null); hist.reload(); await reloadWorkspace();
  };
  const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); };
  const reasonText = (r: idn.ConfigRevision) => r.reason === 'edit' ? 'Edited' : r.reason === 'created' ? 'Workspace created' : r.reason === 'baseline' ? 'Starting point' : r.reason === 'template_upgrade' ? 'Template update' : r.reason.startsWith('rollback') ? `Restored revision ${r.reason.replace(/\D/g, '')}` : r.reason;
  return (
    <section className="card p-4" aria-labelledby="cfg-history">
      <p id="cfg-history" className="text-[13px] font-semibold text-ink">Configuration history</p>
      <p className="text-[12px] text-ink-soft mt-1 mb-3">Every change to how your workspace is set up is kept. You can preview what going back would change, then restore it. Privacy safeguards always stay as they are today, and history is never deleted.</p>
      {hist.err && <p className="text-[11.5px] text-clay-600" role="alert">{hist.err}</p>}
      {!hist.err && !hist.data && <p className="text-[12px] text-ink-faint">Loading history…</p>}
      {rows.length > 0 && (
        <ul className="divide-y divide-line">
          {rows.slice(0, 20).map((r) => (
            <li key={r.revision} className="py-2 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12.5px] text-ink">Revision {r.revision}{r.current ? ' (current)' : ''}: {reasonText(r)}</p>
                <p className="text-[11.5px] text-ink-faint">{when(r.at)}{r.actor ? ` by ${r.actor}` : ''}{r.sections.length ? `. ${r.sections.slice(0, 4).map(sectionName).join(', ')}${r.sections.length > 4 ? ' and more' : ''}` : ''}</p>
              </div>
              {!r.current && <button className="btn btn-sm shrink-0" aria-pressed={pick === r.revision} onClick={() => preview(r.revision)}>Preview</button>}
            </li>
          ))}
        </ul>
      )}
      {pick != null && (
        <div className="mt-3 rounded-lg bg-line-soft p-3" role="region" aria-live="polite" aria-label={`Preview of revision ${pick}`}>
          <p className="text-[12.5px] font-semibold text-ink">Going back to revision {pick}</p>
          {diffErr && <p className="text-[11.5px] text-clay-600" role="alert">{diffErr}</p>}
          {diff && diff.filter((d) => d.section !== 'privacy').length === 0 && <p className="text-[11.5px] text-ink-soft mt-1">Nothing would change.</p>}
          {diff && diff.filter((d) => d.section !== 'privacy').map((d) => (
            <p key={d.section} className="text-[11.5px] text-ink-soft mt-1">
              <span className="font-semibold text-ink">{sectionName(d.section)}</span> {CHANGE_WORD[d.change]}.
              {d.added.length > 0 && ` Back: ${d.added.join(', ')}.`}{d.removed.length > 0 && ` Gone: ${d.removed.join(', ')}.`}
            </p>
          ))}
          <div className="flex gap-2 mt-2">
            <button className="btn btn-primary btn-sm" disabled={busy || !diff || diff.filter((d) => d.section !== 'privacy').length === 0} onClick={roll}>Restore this revision</button>
            <button className="btn btn-sm" disabled={busy} onClick={() => { setPick(null); setDiff(null); }}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}

const STATE_NOTE: Record<string, string> = { locked: 'Not in your plan', planned: 'Coming later', off: 'Off', active: 'On' };

export function ServerModulesTab() {
  const { org, toast, reloadWorkspace, canUser } = useStore();
  const orgId = org?.id ?? '';
  const mods = useLoad(() => idn.listModules(orgId), [orgId]);
  const [busy, setBusy] = useState('');
  if (!org) return null;
  const toggle = async (key: string, on: boolean) => {
    setBusy(key);
    const r = await idn.setOrgModule(orgId, key, on);
    setBusy('');
    if (!r.ok) return toast(r.error ?? 'Could not change the module.', 'error');
    mods.reload(); await reloadWorkspace();
  };
  const rows = mods.data ?? [];
  const pillars = Array.from(new Set(rows.map((r) => r.pillar)));
  return (
    <div className="max-w-4xl">
      <p className="text-[12.5px] text-ink-soft max-w-2xl mb-4">Switch modules on or off for this workspace. Core modules are always on. Switching a module off hides it but keeps its records. Changes are written to the audit trail.</p>
      {mods.err && <p className="text-[12px] text-clay-600 mb-3" role="alert">{mods.err}</p>}
      {pillars.map((p) => (
        <div key={p} className="mb-5">
          <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-faint mb-2">{p}</p>
          <div className="grid sm:grid-cols-2 gap-2.5">
            {rows.filter((r) => r.pillar === p).map((m) => {
              const switchable = !m.isCore && (m.state === 'active' || m.state === 'off');
              return (
                <div key={m.key} className={cx('card p-3 flex items-center gap-3', !switchable && 'opacity-80')}>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-semibold text-ink">{m.name}</p>
                    <p className="text-[11px] text-ink-faint">{m.isCore ? 'Core, always on' : STATE_NOTE[m.state]}</p>
                  </div>
                  {m.isCore ? <span className="text-[10.5px] font-semibold uppercase tracking-wide text-ink-faint">Core</span> : <Toggle checked={m.state === 'active'} disabled={!switchable || !canUser('manageOrg') || busy === m.key} onChange={(v) => toggle(m.key, v)} />}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

const LIMIT_LABEL: Record<string, string> = { 'users.seats': 'Staff seats', 'storage.gb': 'Managed storage', 'ai.requests': 'AI requests per quarter' };
const fmtLimit = (k: string, v: number | null) => {
  if (v == null) return 'Unlimited';
  if (k.includes('storage')) return `${v} GB`;
  return v.toLocaleString();
};

export function PlanTab() {
  const { org, toast } = useStore();
  const orgId = org?.id ?? '';
  const sub = useLoad(() => idn.getSubscription(orgId), [orgId]);
  const ent = useLoad(() => idn.myEntitlements(orgId), [orgId]);
  const prof = useLoad(() => idn.getBillingProfile(orgId), [orgId]);
  const [f, setF] = useState<idn.BillingProfileRow>({ email: '', contact: '', legalName: '', taxId: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (prof.data) setF(prof.data); }, [prof.data]);
  if (!org) return null;

  const s = sub.data;
  const limits = (ent.data ?? []).filter((e) => e.kind === 'limit');
  const trial = async () => {
    setBusy(true);
    const r = await idn.startTrial(orgId);
    setBusy(false);
    if (!r.ok) return toast(r.error ?? 'Could not start the trial.', 'error');
    toast('Trial started.', 'success'); sub.reload(); ent.reload();
  };
  const saveProfile = async () => {
    setBusy(true);
    const r = await idn.updateBillingProfile(orgId, f);
    setBusy(false);
    if (!r.ok) return toast(r.error ?? 'Could not save.', 'error');
    toast('Billing details saved.', 'success'); prof.reload();
  };

  return (
    <div className="max-w-3xl space-y-4">
      <section className="card p-4">
        <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-faint">Current plan</p>
        {s ? (
          <>
            <p className="text-[18px] font-semibold text-ink mt-1">{s.planName}</p>
            <p className="text-[12px] text-ink-soft mt-0.5 capitalize">{s.status.replace(/_/g, ' ')}{s.status === 'trialing' && s.trialEndsAt ? `. Trial ends ${fmtDateTime(s.trialEndsAt)}` : ''}</p>
            {s.status === 'free' && !s.trialUsed && <button className="btn btn-primary btn-sm mt-3" disabled={busy} onClick={trial}>Start free trial</button>}
            {s.status === 'free' && s.trialUsed && <p className="text-[11.5px] text-ink-faint mt-2">This organisation has already used its trial. Paid plans arrive with the payments stage.</p>}
          </>
        ) : <p className="text-[12px] text-ink-soft mt-1">{sub.err || 'Loading'}</p>}
      </section>

      <section className="card p-4">
        <p className="text-[13px] font-semibold text-ink mb-2">Usage against your plan</p>
        {ent.err && <p className="text-[12px] text-clay-600" role="alert">{ent.err}</p>}
        <div className="grid sm:grid-cols-3 gap-2.5">
          {limits.map((e) => (
            <div key={e.key} className="rounded-lg bg-line-soft p-3">
              <p className="text-[11px] text-ink-faint">{LIMIT_LABEL[e.key] ?? e.key}</p>
              <p className="text-[15px] font-semibold text-ink tabular-nums">{e.used != null ? `${e.used} of ` : ''}{fmtLimit(e.key, e.limit)}</p>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-ink-faint mt-3">Limits shown are provisional and may change before paid plans launch.</p>
      </section>

      {prof.data && (
        <section className="card p-4">
          <p className="text-[13px] font-semibold text-ink">Billing identity</p>
          <p className="text-[12px] text-ink-soft mt-1 mb-3">The organisation owns the subscription. This email receives invoices and billing notices.</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Billing email" req><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Billing contact"><input className="input" value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></Field>
            <Field label="Legal name"><input className="input" value={f.legalName} onChange={(e) => setF({ ...f, legalName: e.target.value })} /></Field>
            <Field label="Tax ID"><input className="input" value={f.taxId} onChange={(e) => setF({ ...f, taxId: e.target.value })} /></Field>
          </div>
          <button className="btn btn-primary btn-sm mt-3" disabled={busy || !f.email} onClick={saveProfile}>Save billing details</button>
        </section>
      )}
    </div>
  );
}

function LockPolicySection({ orgId }: { orgId: string }) {
  const { sector, toast, reloadWorkspace } = useStore();
  const current = normalisePolicy(sector?.lock_screen);
  const [mode, setMode] = useState<'user' | 'fixed'>(current.mode);
  const [bg, setBg] = useState(current.background ?? LOCK_BACKGROUNDS[0].key);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setMode(current.mode); setBg(current.background ?? LOCK_BACKGROUNDS[0].key); }, [sector]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = mode !== current.mode || (mode === 'fixed' && bg !== current.background);
  const save = async () => {
    setBusy(true);
    const r = await idn.updateOrgConfig(orgId, 'lock_screen', mode === 'fixed' ? { mode, background: bg } : { mode });
    setBusy(false);
    if (!r.ok) return toast(r.error ?? 'Could not save.', 'error');
    toast('Lock screen setting saved.', 'success');
    await reloadWorkspace();
  };
  return (
    <section className="card p-4">
      <p className="text-[13px] font-semibold text-ink">Lock screen</p>
      <p className="text-[12px] text-ink-soft mt-1 mb-3">The lock screen always shows your organisation's name and mark with the CORTEXA logo in the corner. Choose whether people may pick their own background.</p>
      <fieldset className="space-y-2">
        <legend className="sr-only">Who chooses the lock screen background</legend>
        <label className="flex items-center gap-2 text-[13px] cursor-pointer"><input type="radio" name="lock-mode" checked={mode === 'user'} onChange={() => setMode('user')} /> Each person chooses their own</label>
        <label className="flex items-center gap-2 text-[13px] cursor-pointer"><input type="radio" name="lock-mode" checked={mode === 'fixed'} onChange={() => setMode('fixed')} /> The same background for everyone</label>
      </fieldset>
      {mode === 'fixed' && (
        <div className="mt-3">
          <p className="label mb-1.5">Choose fixed organisation wallpaper</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {LOCK_BACKGROUNDS.map((b) => (
              <button
                key={b.key}
                type="button"
                onClick={() => setBg(b.key)}
                className={cx(
                  'rounded-lg overflow-hidden border-2 text-left cursor-pointer transition-all',
                  bg === b.key ? 'border-pine-600 shadow-sm' : 'border-line hover:border-line-strong',
                )}
              >
                {b.src ? (
                  <img src={b.src} alt={b.label} className="h-14 w-full object-cover" />
                ) : (
                  <span className="block h-14 w-full" style={{ background: b.css }} aria-hidden="true" />
                )}
                <span className="block text-[11px] font-medium px-2 py-1 text-ink truncate">{b.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <button className="btn btn-primary btn-sm mt-3" disabled={!changed || busy} onClick={save}>Save lock screen setting</button>
    </section>
  );
}

const LEVELS = ['Public', 'Internal', 'Confidential', 'Highly Confidential'] as const;

/** Stage 9B: what staff may keep on their own devices. The database enforces it; this screen only edits it. */
export function OfflinePolicyTab() {
  const { org, offlinePolicy, savePolicy, canUser } = useStore();
  const [p, setP] = useState(offlinePolicy);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setP(offlinePolicy); }, [offlinePolicy]);
  if (!org) return null;
  if (!p) return <p className="text-[12.5px] text-ink-faint">Loading the offline policy…</p>;
  const can = canUser('manageOrg');
  const num = (v: string, lo: number, hi: number, fb: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fb; };
  return (
    <div className="max-w-2xl space-y-4">
      <p className="text-[12.5px] text-ink-soft">Decide what staff may keep on their own phones and computers for work without a connection. The rules are enforced by the server when a copy is taken, and devices remove copies that no longer comply the next time they connect. Tasks and notes written offline are not affected by this policy. Every change is written to the audit trail.</p>
      <div className="card p-4 flex items-center gap-3">
        <div className="flex-1"><p className="text-[13px] font-semibold text-ink">Allow offline copies of documents</p><p className="text-[11px] text-ink-faint">Switching this off removes existing copies from devices when they next connect.</p></div>
        <Toggle checked={p.enabled} disabled={!can} onChange={(v) => setP({ ...p, enabled: v })} />
      </div>
      <div className="card p-4 grid sm:grid-cols-2 gap-4">
        <Field label="Highest security level allowed offline">
          <select className="input" disabled={!can || !p.enabled} value={p.maxSecurity} onChange={(e) => setP({ ...p, maxSecurity: e.target.value as typeof p.maxSecurity })}>
            {LEVELS.map((l) => <option key={l}>{l}</option>)}
          </select>
        </Field>
        <Field label="Copies expire after (days)"><input className="input" type="number" min={1} max={90} disabled={!can || !p.enabled} value={p.expiryDays} onChange={(e) => setP({ ...p, expiryDays: num(e.target.value, 1, 90, 14) })} /></Field>
        <Field label="Largest single file (MB)"><input className="input" type="number" min={1} max={200} disabled={!can || !p.enabled} value={p.maxFileMb} onChange={(e) => setP({ ...p, maxFileMb: num(e.target.value, 1, 200, 25) })} /></Field>
        <Field label="Total offline files per device (MB)"><input className="input" type="number" min={10} max={2000} disabled={!can || !p.enabled} value={p.maxTotalMb} onChange={(e) => setP({ ...p, maxTotalMb: num(e.target.value, 10, 2000, 200) })} /></Field>
      </div>
      {p.enabled && securityRankLocal(p.maxSecurity) >= 2 && <p className="text-[12px] text-clay-700" role="note">Confidential material on a lost or shared device is a real risk. Offline copies are encrypted in the browser, which keeps casual readers out, but this is not a substitute for device encryption and screen locks.</p>}
      <button className="btn-primary" disabled={!can || busy || JSON.stringify(p) === JSON.stringify(offlinePolicy)} onClick={async () => { setBusy(true); await savePolicy(p); setBusy(false); }}>Save offline policy</button>
    </div>
  );
}
const securityRankLocal = (s: string) => (LEVELS as readonly string[]).indexOf(s);
