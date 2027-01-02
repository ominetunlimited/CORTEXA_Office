import { LOCAL_SUITES } from '../lib/suites';
import React, { useRef, useState } from 'react';
import { SyncList } from '../components/SyncPanel';
import { MyTemporaryAccess } from '../components/AccessGrants';
import { MyAccessTokensCard } from '../components/AccessTokensPanel';
import { usePrefs } from '../lib/usePrefs';
import {
  LOCK_BACKGROUNDS,
  LOCK_EVENT,
  LOCK_MINUTE_CHOICES,
  backgroundFor,
  backgroundStyle,
  clearDeskNotes,
  loadDeskNotes,
  normalisePolicy,
  photoToAvatar,
  type LockBackgroundGroup,
  type LockClockStyle,
} from '../lib/lock';
import { ImageCropperModal } from '../components/ImageCropperModal';
import { LOGO_MIME_TYPES, brandInitials, loadOrgBranding } from '../lib/org-branding';
import { hashSecret } from '../lib/security';
import { CloudConnections } from '../components/CloudStorage';
import { AccountTab } from '../components/AccountLifecycle';
import { NotificationPreferences } from '../components/NotificationSettings';
import { useStore } from '../lib/store';
import { PageHead, Tabs, Field, Chip, Avatar, Confirm, Toggle, Skeleton } from '../components/ui';
import { PasswordField, PasswordMeter, CountrySelect, Spinner, Alert } from '../components/authbits';
import { COUNTRIES } from '../lib/security';
import * as dev from '../lib/devices';
import { cx, relTime, fmtDateTime, fileSizeLabel } from '../lib/utils';
import { getOfflineDocs, removeDocOffline, offlineStorageKb, queueSize } from '../lib/offline';
import {
  platformAuthenticatorAvailable, isEnrolled, enrolledLabel, enrollBiometric, verifyBiometric, clearEnrollment,
} from '../lib/biometrics';
import { IcCheck, IcShield, IcLock, IcLogout, IcClock, IcArchive, IcFile, IcFingerprint, IcBell, IcPin, IcTrash, IcUpload } from '../components/icons';
import {
  getThemeChoice, setThemeChoice, THEME_OPTIONS, type ThemeChoice,
  getDocCanvas, setDocCanvas, DOC_CANVAS_OPTIONS, type DocCanvasMode,
} from '../lib/theme';
import {
  LOCALE_EVENT,
  UI_LOCALES,
  UI_STRINGS,
  getUiLocale,
  setUiLocale,
  type UiLocale,
} from '../lib/i18n-ng';

export function Account() {
  const { me, departments, backend } = useStore();
  const [tab, setTab] = useState('profile');
  if (!me) return null;
  const dept = departments.find((dp) => dp.id === me.departmentId);
  return (
    <div className="max-w-4xl">
      <PageHead kicker="Your account" title="Profile & security"
        sub="Manage how you appear on the register, how you authenticate, and which devices hold live sessions." />
      <div className="card p-4 mb-4 flex items-center gap-4">
        <Avatar name={me.name} color={me.color} size={52} photo={me.photo} />
        <div className="min-w-0">
          <p className="font-display font-bold text-[17px] text-ink">{me.name}</p>
          <p className="text-[12.5px] text-ink-faint">{me.title} · {dept?.name ?? 'No department'}</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className="chip bg-moss-100 text-moss-700"><IcCheck size={11} /> Email verified</span>
          <span className="chip bg-pine-100 text-pine-700">{me.role}</span>
        </div>
      </div>
      <Tabs active={tab} onChange={setTab} tabs={[
        { id: 'profile', label: 'Profile' },
        { id: 'appearance', label: 'Appearance' },
        { id: 'security', label: 'Security' },
        { id: 'lock', label: 'Screen lock' },
        ...(LOCAL_SUITES ? [{ id: 'tokens' as const, label: 'Access tokens' }] : []),
        ...(backend ? [{ id: 'devices', label: 'Devices' }, { id: 'access', label: 'Temporary access' }] : []),
        { id: 'activity', label: 'Login activity' },
        { id: 'notifications', label: 'Notifications' },
        { id: 'cloud', label: 'Cloud storage' },
        { id: 'offline', label: 'Offline files' },
        ...(backend ? [{ id: 'account', label: 'Your data & account' }] : []),
      ]} />
      <div className="pt-4">
        {tab === 'profile' && <ProfileTab />}
        {tab === 'appearance' && <AppearanceTab />}
        {tab === 'security' && <SecurityTab />}
        {tab === 'lock' && <LockTab />}
        {tab === 'tokens' && <MyAccessTokensCard />}
        {tab === 'devices' && backend && <DevicesTab />}
        {tab === 'access' && backend && <MyTemporaryAccess />}
        {tab === 'activity' && <ActivityTab />}
        {tab === 'notifications' && <NotificationPreferences />}
        {tab === 'cloud' && <CloudConnections scope="personal" />}
        {tab === 'offline' && <OfflineTab />}
        {tab === 'account' && backend && <AccountTab />}
      </div>
    </div>
  );
}

/* ── appearance & document reading ───────────────────────────────────── */
function dataUrlToFile(dataUrl: string): File {
  const [head, body] = dataUrl.split(',');
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return new File([bytes], 'photo', { type: head.slice(5, head.indexOf(';')) });
}

function AppearanceTab() {
  const { toast } = useStore();
  const [choice, setChoice] = useState<ThemeChoice>(() => getThemeChoice());
  const [canvas, setCanvas] = useState<DocCanvasMode>(() => getDocCanvas());
  const [locale, setLocale] = useState<UiLocale>(() => getUiLocale());

  React.useEffect(() => {
    const onTheme = () => setChoice(getThemeChoice());
    const onCanvas = () => setCanvas(getDocCanvas());
    const onLocale = () => setLocale(getUiLocale());
    window.addEventListener('cortexa:theme-change', onTheme);
    window.addEventListener('cortexa:canvas-change', onCanvas);
    window.addEventListener(LOCALE_EVENT, onLocale);
    return () => {
      window.removeEventListener('cortexa:theme-change', onTheme);
      window.removeEventListener('cortexa:canvas-change', onCanvas);
      window.removeEventListener(LOCALE_EVENT, onLocale);
    };
  }, []);

  const pickTheme = (next: ThemeChoice) => { setChoice(next); setThemeChoice(next); };
  const pickCanvas = (next: DocCanvasMode) => { setCanvas(next); setDocCanvas(next); };
  const pickLocale = (next: UiLocale) => {
    setLocale(next);
    setUiLocale(next);
    const meta = UI_LOCALES.find((l) => l.code === next);
    toast(`Previewing ${meta?.label ?? next} terms`, 'success');
  };
  const strings = UI_STRINGS[locale];

  return (
    <div className="space-y-5 max-w-3xl">
      <section className="card p-5">
        <h3 className="font-display font-semibold text-[15px] text-ink">Workspace appearance</h3>
        <p className="text-[13px] text-ink-soft mt-1">
          Select one of four calibrated appearance modes, or match your device preference. Changes apply immediately and persist across sessions.
        </p>
        <div role="radiogroup" aria-label="Workspace appearance mode" className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-4">
          {THEME_OPTIONS.map((o) => {
            const active = choice === o.value;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => pickTheme(o.value)}
                className={cx(
                  'rounded-lg border p-3.5 text-left transition-colors cursor-pointer',
                  active ? 'border-pine-600 bg-pine-50/60 ring-1 ring-pine-600' : 'border-line bg-card hover:bg-hover-bg/60',
                )}
              >
                <div className="h-12 rounded-md border border-black/10 overflow-hidden grid grid-cols-[1fr_2.4fr] mb-3" aria-hidden="true">
                  <span style={{ background: o.swatch[2] }} />
                  <span className="p-2 flex flex-col justify-between" style={{ background: o.swatch[0] }}>
                    <span className="h-2 w-3/4 rounded-sm" style={{ background: o.swatch[1], border: '1px solid rgba(0,0,0,0.08)' }} />
                    <span className="h-3 w-full rounded-sm" style={{ background: o.swatch[1], border: '1px solid rgba(0,0,0,0.08)' }} />
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13.5px] font-semibold text-ink">{o.label}</span>
                  {active && <IcCheck size={14} className="text-pine-600 shrink-0" />}
                </div>
                <p className="text-[12px] text-ink-faint mt-1 leading-snug">{o.description}</p>
              </button>
            );
          })}
        </div>
      </section>

      <section className="card p-5">
        <h3 className="font-display font-semibold text-[15px] text-ink">Document canvas</h3>
        <p className="text-[13px] text-ink-soft mt-1">
          Set the reading and editing page colour independently of your workspace appearance. For example, keep Dark Ash active while reading on a warm ivory page.
        </p>
        <div role="radiogroup" aria-label="Document canvas appearance" className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-4">
          {DOC_CANVAS_OPTIONS.map((o) => {
            const active = canvas === o.value;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => pickCanvas(o.value)}
                className={cx(
                  'rounded-lg border p-3 text-left transition-colors cursor-pointer',
                  active ? 'border-pine-600 ring-1 ring-pine-600' : 'border-line hover:border-control',
                )}
              >
                <div
                  className="rounded-md border border-black/10 px-3 py-3 mb-2.5 font-doc"
                  style={{ background: o.swatch, color: o.ink }}
                  aria-hidden="true"
                >
                  <p className="text-[11px] font-semibold leading-tight">Memorandum</p>
                  <p className="text-[9.5px] opacity-75 mt-1 leading-relaxed">
                    Long-form document typography renders comfortably for extended review.
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-ink">{o.label}</span>
                  {active && <IcCheck size={14} className="text-pine-600 shrink-0" />}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="font-display font-semibold text-[15px] text-ink">Interface language</h3>
            <p className="text-[13px] text-ink-soft mt-1">
              A preview of a few office terms in Hausa, Yoruba and Igbo. The rest of CORTEXA stays in English for now, and these terms still need review by native speakers.
            </p>
          </div>
          <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-pine-700 bg-pine-50 border border-pine-200 px-2.5 py-1 rounded">
            {locale.toUpperCase()}
          </span>
        </div>

        <div role="radiogroup" aria-label="Interface language" className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-4">
          {UI_LOCALES.map((opt) => {
            const active = locale === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => pickLocale(opt.code)}
                className={cx(
                  'rounded-lg border p-3.5 text-left transition-colors cursor-pointer',
                  active ? 'border-pine-600 bg-pine-50/60 ring-1 ring-pine-600' : 'border-line bg-card hover:bg-hover-bg/60',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13.5px] font-semibold text-ink">{opt.native}</span>
                  {active && <IcCheck size={14} className="text-pine-600 shrink-0" />}
                </div>
                <p className="text-[11.5px] text-ink-faint mt-1 leading-snug">{opt.note}</p>
              </button>
            );
          })}
        </div>

        <div className="mt-4 rounded-xl border border-line-soft bg-surface-elevated/45 p-3.5">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-faint mb-2">
            Preview ({UI_LOCALES.find((l) => l.code === locale)?.label})
          </p>
          <div className="flex flex-wrap gap-2 text-[12px]">
            <span className="px-2.5 py-1 rounded-md border border-line bg-card text-ink font-medium">{strings.greeting}</span>
            <span className="px-2.5 py-1 rounded-md border border-line bg-card text-ink-soft">{strings.inTray}</span>
            <span className="px-2.5 py-1 rounded-md border border-line bg-card text-ink-soft">{strings.outTray}</span>
            <span className="px-2.5 py-1 rounded-md border border-line bg-card text-ink-soft">{strings.folders}</span>
            <span className="px-2.5 py-1 rounded-md border border-line bg-card text-ink-soft">{strings.approvals}</span>
            <span className="px-2.5 py-1 rounded-md border border-line bg-card text-ink-soft">{strings.finance}</span>
            <span className="px-2.5 py-1 rounded-md border border-line bg-card text-ink-soft">{strings.search}</span>
          </div>
        </div>
      </section>
    </div>
  );
}

/* ── profile ─────────────────────────────────────────────────────────── */
function ProfileTab() {
  const { me, org, nav, canUser, updateProfile, setProfilePhoto, backend } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pBusy, setPBusy] = useState(false);
  const [cropSrc, setCropSrc] = useState('');
  const [name, setName] = useState(me?.name ?? '');
  const [title, setTitle] = useState(me?.title ?? '');
  const [phone, setPhone] = useState((me?.phone ?? '').replace(/^\+\d+\s?/, ''));
  const [country, setCountry] = useState(me?.country ?? 'NG');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const dial = COUNTRIES.find((c) => c.iso2 === country)?.dial ?? '+';
  const orgBrand = loadOrgBranding();
  const orgName = orgBrand.name || org?.name || 'Your organisation';
  const orgLogo = orgBrand.logo || org?.logoUrl || '';

  const save = async () => {
    if (!name.trim()) { setErr('Name cannot be empty.'); return; }
    setErr(''); setBusy(true);
    const r = await updateProfile({ name: name.trim(), title: title.trim(), phone: phone ? `${dial} ${phone}`.trim() : undefined, country });
    if (!r.ok) setErr(r.error ?? 'Could not save your details.');
    setBusy(false);
  };

  const pickPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    if (!LOGO_MIME_TYPES.includes(f.type)) {
      setErr('Choose a JPEG, PNG, or WebP image for your profile picture.');
      return;
    }
    setErr('');
    const reader = new FileReader();
    reader.onload = () => { if (typeof reader.result === 'string') setCropSrc(reader.result); };
    reader.readAsDataURL(f);
  };

  return (
    <div className="space-y-4 max-w-3xl">
      {/* Clear Two-Tier Identity Distinction: Individual vs Mother Organisation */}
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="card p-4 border-pine-600/35 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] tracking-[0.1em] uppercase text-pine-700 font-semibold">Your personal account</span>
            <span className="font-mono text-[9.5px] text-ink-faint">You only</span>
          </div>
          <div className="flex items-center gap-3.5">
            <Avatar name={me?.name ?? ''} color={me?.color ?? '#146355'} size={58} photo={me?.photo} />
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="text-[13px] font-semibold text-ink truncate">Profile picture</p>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Choose a profile picture" onChange={pickPhoto} />
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className="btn-ghost btn-sm" disabled={pBusy} onClick={() => fileRef.current?.click()}>
                  {pBusy ? 'Saving…' : me?.photo ? 'Change & crop' : 'Upload photo'}
                </button>
                {me?.photo && (
                  <button type="button" className="btn-ghost btn-sm !text-clay-600" disabled={pBusy} onClick={async () => { setPBusy(true); await setProfilePhoto(undefined); setPBusy(false); }}>
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>
          <p className="text-[11.5px] text-ink-faint leading-relaxed">
            Appears on <strong>your</strong> account menu, chat messages, minutes, and lock screen only. It never changes your organisation&apos;s logo or anyone else&apos;s dashboard.
          </p>
        </div>

        <div className="card p-4 bg-surface-elevated/45 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] tracking-[0.1em] uppercase text-ink-soft font-semibold">Mother organisation</span>
            <span className="font-mono text-[9.5px] text-ink-faint">All staff</span>
          </div>
          <div className="flex items-center gap-3.5">
            <span className="w-[58px] h-[58px] rounded-xl border border-line bg-white grid place-items-center overflow-hidden shrink-0 font-display font-extrabold text-[18px]" style={{ color: orgBrand.accent }}>
              {orgLogo ? <img src={orgLogo} alt={orgName} className="w-full h-full object-contain p-1.5" /> : brandInitials(orgName)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-ink truncate">{orgName}</p>
              <p className="text-[11px] text-ink-faint mt-0.5 truncate">{me?.title || me?.role} · Invited member</p>
              {canUser('manageOrg') && (
                <button type="button" className="text-[11.5px] font-medium text-pine-700 hover:underline mt-1 cursor-pointer" onClick={() => nav({ name: 'admin' })}>
                  Manage org logo in Admin →
                </button>
              )}
            </div>
          </div>
          <p className="text-[11.5px] text-ink-faint leading-relaxed">
            Set by your Organisation Administrator. Takes effect across <strong>all</strong> invited staff dashboards, sign-in screens, and official report letterheads.
          </p>
        </div>
      </div>

      <div className="card p-5 space-y-4">
        {err && <Alert>{err}</Alert>}
        <Field label="Full name" req>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Job title / Desk assignment">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} readOnly={backend} aria-readonly={backend} />
          {backend && <span className="text-[11.5px] text-ink-faint">Your job title is set by your organisation administrator.</span>}
        </Field>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label={`Telephone (${dial})`}>
            <div className="flex gap-2">
              <span className="input !w-20 text-center ref shrink-0">{dial}</span>
              <input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d\s-]/g, ''))} />
            </div>
          </Field>
          <div><CountrySelect value={country} onChange={setCountry} label="Country" /></div>
        </div>
        <div>
          <p className="label">Individual work email · administrator-controlled</p>
          <p className="text-[13px] text-ink-faint flex items-center gap-2"><IcLock size={13} /> {me?.email} — tied personally to your audit trail (never shared as the org root email).</p>
        </div>
        <button className="btn-primary" onClick={save} disabled={busy}>{busy ? <><Spinner /> Saving…</> : 'Save changes'}</button>
      </div>

      <ImageCropperModal
        open={Boolean(cropSrc)}
        src={cropSrc}
        title="Crop your personal profile photo"
        defaultPreset="circle"
        allowPresets={['circle', 'square']}
        defaultBg="white"
        onCancel={() => setCropSrc('')}
        onApply={async (dataUrl) => {
          setCropSrc('');
          setPBusy(true);
          /* the cropper gives a large PNG; shrink it to the small JPEG the server accepts */
          let small: string;
          try { small = await photoToAvatar(dataUrlToFile(dataUrl)); }
          catch (e) { setErr(e instanceof Error ? e.message : 'That picture could not be read.'); setPBusy(false); return; }
          const r = await setProfilePhoto(small);
          if (!r.ok) setErr(r.error ?? 'Could not save your photo.');
          setPBusy(false);
        }}
      />
    </div>
  );
}

/* ── screen lock ─────────────────────────────────────────────────────── */

function LockTab() {
  const { me, org, db, toast, sector } = useStore();
  const { prefs, loaded, save } = usePrefs(me?.id);
  const policy = normalisePolicy(sector?.lock_screen);
  const fixed = policy.mode === 'fixed';
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [group, setGroup] = useState<'All' | LockBackgroundGroup>('All');
  const [cropSrc, setCropSrc] = useState('');
  const [pinDraft, setPinDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState(prefs.pinnedNote ?? '');
  const [deskNotes, setDeskNotes] = useState(() => (me ? loadDeskNotes(me.id) : []));
  const wpInputRef = useRef<HTMLInputElement>(null);

  const brand = loadOrgBranding();
  const orgName = brand.name || org?.name || 'CORTEXA Office';
  const orgLogo = brand.logo || org?.logoUrl || '';
  const unreadAlerts = me ? (db.notifications ?? []).filter((n) => n.userId === me.id && !n.read).length : 0;

  const activeKey = fixed ? (policy.background ?? 'midnight-geometry') : prefs.lockBackground;
  const activeBg = backgroundFor(activeKey, prefs.customLockWallpaper);
  const filteredBgs = group === 'All'
    ? LOCK_BACKGROUNDS
    : LOCK_BACKGROUNDS.filter((b) => b.group === group);

  const apply = async (patch: Partial<typeof prefs>, msg = 'Setting saved') => {
    setBusy(true); setErr('');
    const r = await save(patch);
    setBusy(false);
    if (!r.ok) setErr(r.error ?? 'Could not save that setting.'); else toast(msg, 'success');
  };

  const onPickWallpaper = (file?: File) => {
    if (!file || !LOGO_MIME_TYPES.includes(file.type)) {
      toast('Choose a PNG, JPG, or WebP image.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => { if (typeof reader.result === 'string') setCropSrc(reader.result); };
    reader.readAsDataURL(file);
  };

  const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

  return (
    <div className="space-y-4">
      {err && <Alert>{err}</Alert>}

      {/* Top Row: Live Preview + Core Lock Controls */}
      <div className="grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4 items-start">
        {/* Live Miniature Lock Screen Preview */}
        <div className="card overflow-hidden">
          <div className="relative h-56 sm:h-64 bg-[#0e0a2b] text-white overflow-hidden">
            {activeBg.src ? (
              <img src={activeBg.src} alt={activeBg.label} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full" style={{ background: backgroundStyle(activeBg) }} />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#080a1f]/88 via-[#080a1f]/35 to-[#080a1f]/60" />

            <div className="relative z-10 h-full flex flex-col justify-between p-4 sm:p-5">
              {/* Top Org Mark */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 rounded-xl bg-white/12 border border-white/20 backdrop-blur-md px-2.5 py-1.5 min-w-0">
                  <span className="w-6 h-6 rounded-md bg-white grid place-items-center overflow-hidden shrink-0 font-display font-bold text-[10px]" style={{ color: brand.accent }}>
                    {orgLogo ? <img src={orgLogo} alt="" className="w-full h-full object-contain p-0.5" /> : brandInitials(orgName)}
                  </span>
                  <span className="text-[11px] font-semibold truncate">{orgName}</span>
                </div>
                {prefs.privacyMask && (
                  <span className="rounded-lg bg-white text-[#101432] px-2 py-0.5 text-[9.5px] font-mono font-semibold inline-flex items-center gap-1">
                    <IcShield size={10} /> PRIVACY ON
                  </span>
                )}
              </div>

              {/* Middle Clock + Mock Alert + Unlock Pill */}
              <div className="flex items-end justify-between gap-4">
                <div>
                  <p className={cx(
                    'leading-none tabular-nums',
                    prefs.clockStyle === 'editorial' && 'font-editorial italic text-[42px] sm:text-[52px]',
                    prefs.clockStyle === 'digital' && 'font-mono font-semibold text-[38px] sm:text-[46px] tracking-tighter',
                    prefs.clockStyle === 'minimal' && 'font-display font-light text-[42px] sm:text-[52px]',
                  )}>
                    {nowTime}
                  </p>
                  {prefs.showNotifications && (
                    <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#0d1130]/65 border border-white/15 backdrop-blur-md px-2.5 py-1 text-[10.5px]">
                      <IcBell size={11} className="text-sky-300" />
                      <span>{unreadAlerts > 0 ? `${unreadAlerts} unread alert${unreadAlerts === 1 ? '' : 's'}` : 'All caught up'}</span>
                    </div>
                  )}
                </div>
                <div className="rounded-xl bg-[#0e1232]/75 border border-white/20 backdrop-blur-md px-3 py-2 text-center shrink-0">
                  <p className="text-[10.5px] font-semibold">{me?.name?.split(' ')[0] ?? 'You'}</p>
                  <p className="text-[9px] font-mono text-white/65 mt-0.5">
                    {prefs.quickPinHash ? 'PIN / PASSWORD' : 'PASSWORD LOCK'}
                  </p>
                </div>
              </div>
            </div>
          </div>
          <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-t border-line-soft">
            <div className="min-w-0">
              <p className="text-[12.5px] font-semibold text-ink truncate">{activeBg.label}</p>
              <p className="text-[11px] text-ink-faint truncate">{activeBg.caption || 'Lock screen preview'}</p>
            </div>
            <button type="button" className="btn-primary btn-sm" onClick={() => window.dispatchEvent(new Event(LOCK_EVENT))}>
              <IcLock size={13} /> Preview &amp; lock now
            </button>
          </div>
        </div>

        {/* Core Controls Card */}
        <div className="card p-5 space-y-4">
          <div>
            <p className="font-display font-bold text-[15px] text-ink">Lock &amp; clock controls</p>
            <p className="text-[12px] text-ink-faint mt-0.5">Shortcut: <span className="font-mono">Ctrl+Alt+L</span> (<span className="font-mono">Cmd+Option+L</span> on Mac). Drafts remain untouched while locked.</p>
          </div>

          <Field label="Lock automatically when idle">
            <select className="input" value={prefs.lockMinutes} disabled={busy || !loaded} onChange={(e) => void apply({ lockMinutes: Number(e.target.value) })} aria-label="Minutes idle before the screen locks">
              {LOCK_MINUTE_CHOICES.map((m) => <option key={m} value={m}>{m === 0 ? 'Never (lock only when I choose)' : m === 60 ? 'After 1 hour' : `After ${m} minute${m === 1 ? '' : 's'}`}</option>)}
            </select>
          </Field>

          <div>
            <p className="label mb-1.5">Clock typography</p>
            <div className="grid grid-cols-3 gap-2">
              {([
                ['editorial', 'Editorial', 'font-editorial italic'],
                ['digital', 'Mono', 'font-mono'],
                ['minimal', 'Minimal', 'font-display font-light'],
              ] as [LockClockStyle, string, string][]).map(([id, lbl, cls]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => void apply({ clockStyle: id }, 'Clock style updated')}
                  className={cx(
                    'rounded-[10px] border p-2.5 text-center cursor-pointer transition-colors',
                    prefs.clockStyle === id ? 'border-pine-600 bg-surface-elevated text-ink' : 'border-line text-ink-soft hover:text-ink',
                  )}
                >
                  <span className={cx('block text-[18px] leading-none', cls)}>09:41</span>
                  <span className="block text-[10.5px] font-medium mt-1">{lbl}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Quick 4-digit PIN (demonstration only: a 4-digit PIN checked in the browser is weaker than the account password) */}
          {LOCAL_SUITES && <div className="pt-2 border-t border-line-soft space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[12.5px] font-semibold text-ink">Quick 4-digit unlock PIN</p>
                <p className="text-[11px] text-ink-faint">Stored salted &amp; hashed on this device for fast desk unlock.</p>
              </div>
              {prefs.quickPinHash && (
                <button type="button" className="btn-ghost btn-sm !text-clay-600" onClick={() => void apply({ quickPinHash: '' }, 'Quick PIN removed')}>
                  Remove
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                placeholder={prefs.quickPinHash ? 'Enter new 4-digit PIN' : 'Set 4-digit PIN'}
                value={pinDraft}
                onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="input font-mono tracking-[0.3em] flex-1"
              />
              <button
                type="button"
                className="btn-ghost btn-sm shrink-0"
                disabled={pinDraft.length !== 4 || busy}
                onClick={() => {
                  const hashed = hashSecret(pinDraft);
                  setPinDraft('');
                  void apply({ quickPinHash: hashed }, 'Quick PIN saved');
                }}
              >
                Save PIN
              </button>
            </div>
          </div>}
        </div>
      </div>

      {/* Wallpaper Gallery (All 12 curated images + 3 gradients + custom upload) */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-display font-bold text-[15px] text-ink">Screen lock wallpaper gallery</p>
            <p className="text-[12px] text-ink-faint mt-0.5">
              {fixed
                ? `Your organisation enforces the same wallpaper for everyone: ${LOCK_BACKGROUNDS.find((b) => b.key === policy.background)?.label ?? activeBg.label}.`
                : '12 architectural wallpapers, 3 offline gradients, or upload and crop your own.'}
            </p>
          </div>
          {!fixed && (
            <div className="flex items-center gap-2">
              <input
                ref={wpInputRef}
                type="file"
                accept={LOGO_MIME_TYPES.join(',')}
                className="sr-only"
                onChange={(e) => { onPickWallpaper(e.target.files?.[0]); e.target.value = ''; }}
              />
              <button type="button" className="btn-ghost btn-sm" onClick={() => wpInputRef.current?.click()}>
                <IcUpload size={13} /> Upload wallpaper
              </button>
            </div>
          )}
        </div>

        {/* Category Filter */}
        <div className="flex flex-wrap gap-1.5">
          {(['All', 'Architecture', 'Executive', 'Spaces', 'Gradients'] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGroup(g)}
              className={cx(
                'px-3 py-1 rounded-[9px] text-[11.5px] font-medium border cursor-pointer transition-colors',
                group === g ? 'bg-surface-elevated border-pine-600/70 text-ink font-semibold' : 'border-line text-ink-soft hover:text-ink',
              )}
            >
              {g}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {/* Custom uploaded wallpaper tile */}
          {prefs.customLockWallpaper && group === 'All' && (
            <button
              type="button"
              disabled={busy || !loaded || fixed}
              onClick={() => void apply({ lockBackground: 'custom' }, 'Custom wallpaper selected')}
              className={cx(
                'group relative rounded-xl overflow-hidden border-2 text-left cursor-pointer transition-all',
                activeKey === 'custom' ? 'border-[var(--cx-accent)] shadow-md' : 'border-line hover:border-line-strong',
              )}
            >
              <img src={prefs.customLockWallpaper} alt="Custom wallpaper" className="h-24 w-full object-cover" />
              <div className="px-2.5 py-2 bg-surface">
                <p className="text-[11.5px] font-semibold text-ink truncate">My Wallpaper</p>
                <p className="text-[10px] text-ink-faint truncate">Custom upload</p>
              </div>
              {activeKey === 'custom' && (
                <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-[var(--cx-accent)] text-white grid place-items-center shadow">
                  <IcCheck size={11} />
                </span>
              )}
            </button>
          )}

          {filteredBgs.map((b) => {
            const selected = activeKey === b.key;
            return (
              <button
                key={b.key}
                type="button"
                aria-pressed={selected}
                disabled={busy || !loaded || fixed}
                onClick={() => void apply({ lockBackground: b.key }, `${b.label} selected`)}
                className={cx(
                  'group relative rounded-xl overflow-hidden border-2 text-left cursor-pointer transition-all disabled:cursor-not-allowed',
                  selected ? 'border-[var(--cx-accent)] shadow-md' : 'border-line hover:border-line-strong',
                )}
              >
                {b.src ? (
                  <img src={b.src} alt={b.label} className="h-24 w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                ) : (
                  <span className="block h-24 w-full" style={{ background: backgroundStyle(b) }} aria-hidden="true" />
                )}
                <div className="px-2.5 py-2 bg-surface">
                  <p className="text-[11.5px] font-semibold text-ink truncate">{b.label}</p>
                  <p className="text-[10px] text-ink-faint truncate">{b.caption || b.group}</p>
                </div>
                {selected && (
                  <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-[var(--cx-accent)] text-white grid place-items-center shadow">
                    <IcCheck size={11} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom Row: Widgets & Privacy + Pinned Reminder & Desk Notes */}
      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <div className="card p-5 space-y-3">
          <div>
            <p className="font-display font-bold text-[15px] text-ink">Notifications &amp; privacy</p>
            <p className="text-[12px] text-ink-faint mt-0.5">Choose what appears on your lock screen when your desk is unattended.</p>
          </div>
          <div className="divide-y divide-line-soft">
            {([
              ['privacyMask', 'Privacy shield', 'Hide sensitive titles & message text until unlocked'],
              ['showNotifications', 'Unread notifications', 'Display unread alerts & category badges'],
              ['showReminders', 'Personal reminders', 'Show upcoming note reminders'],
              ['showMeetings', 'Upcoming meetings', 'Show today’s schedule with countdown'],
              ['showTasks', 'Open tasks', 'Highlight pending assigned tasks'],
              ['showMessages', 'Office Chat & Connect count', 'Display unread message count only'],
            ] as const).map(([key, title, desc]) => (
              <div key={key} className="flex items-center justify-between gap-3 py-2.5">
                <div>
                  <p className="text-[12.5px] font-medium text-ink">{title}</p>
                  <p className="text-[11px] text-ink-faint">{desc}</p>
                </div>
                <Toggle
                  checked={prefs[key]}
                  onChange={(v) => void apply({ [key]: v }, `${title} ${v ? 'enabled' : 'hidden'}`)}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          {/* Pinned Personal Reminder */}
          <div className="card p-5 space-y-3">
            <div>
              <p className="font-display font-bold text-[15px] text-ink flex items-center gap-1.5">
                <IcPin size={14} className="text-pine-600" /> Pinned lock reminder
              </p>
              <p className="text-[12px] text-ink-faint mt-0.5">Show a short status or reminder note right below the clock (e.g. “In boardroom until 3pm”).</p>
            </div>
            <div className="flex gap-2">
              <input
                className="input flex-1"
                maxLength={200}
                placeholder="e.g. At Ministry Annex until 2:30 PM"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
              />
              <button
                type="button"
                className="btn-primary btn-sm shrink-0"
                disabled={busy}
                onClick={() => void apply({ pinnedNote: noteDraft.trim() }, noteDraft.trim() ? 'Reminder pinned' : 'Reminder cleared')}
              >
                Save
              </button>
            </div>
          </div>

          {/* Colleague Desk Notes Inbox */}
          <div className="card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="font-display font-bold text-[15px] text-ink">Colleague desk notes</p>
                <p className="text-[12px] text-ink-faint mt-0.5">Short messages left on your locked screen while you stepped away.</p>
              </div>
              {deskNotes.length > 0 && me && (
                <button
                  type="button"
                  className="btn-ghost btn-sm !text-clay-600"
                  onClick={() => { clearDeskNotes(me.id); setDeskNotes([]); toast('Desk notes cleared', 'info'); }}
                >
                  <IcTrash size={12} /> Clear
                </button>
              )}
            </div>
            {deskNotes.length === 0 ? (
              <p className="text-[12px] text-ink-faint py-2">No colleague notes waiting.</p>
            ) : (
              <div className="space-y-2">
                {deskNotes.map((n) => (
                  <div key={n.id} className="rounded-xl border border-line bg-surface-elevated p-3">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-ink">{n.from}</span>
                      <span className="font-mono text-ink-faint">{fmtDateTime(n.at)}</span>
                    </div>
                    <p className="text-[12.5px] text-ink-soft mt-1">{n.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <p className="text-[11.5px] text-ink-faint">
        The lock is a privacy cover for an unattended desk and does not replace signing out on a shared computer.
        With an idle timer set, automatic sign-out extends to four hours because the lock protects the screen in the meantime.
      </p>

      <ImageCropperModal
        open={Boolean(cropSrc)}
        src={cropSrc}
        title="Crop lock screen wallpaper"
        defaultPreset="banner"
        allowPresets={['banner']}
        defaultBg="dark"
        onCancel={() => setCropSrc('')}
        onApply={(dataUrl) => {
          setCropSrc('');
          void apply({ customLockWallpaper: dataUrl, lockBackground: 'custom' }, 'Custom wallpaper applied');
        }}
      />
    </div>
  );
}

/* ── security ────────────────────────────────────────────────────────── */
function SecurityTab() {
  const { me, changePassword, mySessions, revokeSession, revokeOtherSessions } = useStore();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [conf, setConf] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [revokeAsk, setRevokeAsk] = useState(false);
  const currentId = useStore().db.session.sessionId;

  const submit = async () => {
    setOk(''); setErr('');
    if (!cur || !next) { setErr('Enter your current password and a new password.'); return; }
    if (next !== conf) { setErr('New passwords do not match.'); return; }
    setBusy(true);
    const r = await changePassword(cur, next);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? 'Unable to change password.'); return; }
    setOk('Password changed. All other sessions were signed out.');
    setCur(''); setNext(''); setConf('');
  };

  return (
    <div className="grid lg:grid-cols-2 gap-4 items-start">
      <div className="space-y-4">
        <div className="card p-5">
          <h3 className="font-display font-bold text-[15px] text-ink flex items-center gap-2"><IcLock size={15} className="text-pine-600" /> Password</h3>
          <p className="text-[12px] text-ink-faint mt-1">Salted and hashed — never stored or transmitted in plain text. Changing it revokes other sessions.</p>
          <p className="text-[12px] text-ink-soft mt-2">Last changed: <span className="font-semibold">{me?.pwdChangedAt ? fmtDateTime(me.pwdChangedAt) : '—'}</span></p>
          <div className="space-y-3 mt-4">
            {err && <Alert>{err}</Alert>}
            {ok && <Alert kind="success">{ok}</Alert>}
            <Field label="Current password" req>
              <PasswordField value={cur} onChange={setCur} autoComplete="current-password" />
            </Field>
            <Field label="New password" req>
              <PasswordField value={next} onChange={setNext} autoComplete="new-password" />
              <PasswordMeter pwd={next} showHint />
            </Field>
            <Field label="Confirm new password" req>
              <PasswordField value={conf} onChange={setConf} autoComplete="new-password" />
            </Field>
            <button className="btn-primary" onClick={submit} disabled={busy}>
              {busy ? <><Spinner /> Updating…</> : 'Change password'}
            </button>
          </div>
        </div>

        <div className="card p-5">
          <h3 className="font-display font-bold text-[15px] text-ink flex items-center gap-2"><IcShield size={15} className="text-brass-600" /> Two-factor authentication</h3>
          <div className="flex items-center gap-2 mt-2">
            <Chip meta={{ label: 'Not configured', chip: 'bg-line-soft text-ink-soft', dot: 'bg-ink-faint' }} />
          </div>
          <p className="text-[12px] text-ink-faint mt-2 leading-relaxed">
            The authentication layer is architected for TOTP second factors. In production this enrols an authenticator app and requires the code at sign-in — especially for administrative actions.
          </p>
        </div>

        <BiometricCard />
      </div>

      <div className="card p-5">
        <div className="flex items-center justify-between">
          <h3 className="font-display font-bold text-[15px] text-ink flex items-center gap-2"><IcClock size={15} className="text-steel-600" /> Active sessions</h3>
          <span className="ref text-ink-faint">{mySessions.length} active</span>
        </div>
        <p className="text-[12px] text-ink-faint mt-1">Sessions expire after 30 minutes idle or 12 hours absolute.</p>
        <div className="mt-3 space-y-2">
          {mySessions.length === 0 && <p className="text-[12.5px] text-ink-faint">No session records.</p>}
          {mySessions.map((s) => (
            <div key={s.id} className={cx('flex items-center gap-3 rounded-md border px-3 py-2.5', s.id === currentId ? 'border-pine-400 bg-pine-50/70' : 'border-line-soft')}>
              <span className={cx('dot', s.id === currentId ? 'bg-pine-500 live-dot' : 'bg-ink-faint')} />
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-semibold text-ink flex items-center gap-2">
                  {s.device}
                  {s.id === currentId && <span className="chip bg-pine-100 text-pine-700">This device</span>}
                </p>
                <p className="text-[11px] text-ink-faint">IP {s.ip} · signed in {relTime(new Date(s.createdAt).toISOString())} · active {relTime(new Date(s.lastSeen).toISOString())}</p>
              </div>
              {s.id !== currentId && (
                <button className="btn-ghost btn-sm !text-clay-600" onClick={() => revokeSession(s.id)}><IcLogout size={12} /> Revoke</button>
              )}
            </div>
          ))}
        </div>
        {mySessions.length > 1 && (
          <button className="btn-danger w-full mt-3" onClick={() => setRevokeAsk(true)}>Sign out of all other sessions</button>
        )}
      </div>

      <Confirm open={revokeAsk} onClose={() => setRevokeAsk(false)} title="Sign out other sessions?" confirmLabel="Sign them out"
        body={<>Every session on this account except this device will be revoked immediately. The action is recorded in the audit trail.</>}
        onConfirm={revokeOtherSessions} />
    </div>
  );
}

/* ── login activity ──────────────────────────────────────────────────── */
function DevicesTab() {
  const { toast } = useStore();
  const [rows, setRows] = useState<dev.DeviceRow[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const load = React.useCallback(async () => {
    const r = await dev.myDevices();
    if (r.ok) { setRows(r.data ?? []); setErr(''); } else setErr(r.error ?? 'Could not load your devices.');
  }, []);
  React.useEffect(() => { void load(); }, [load]);
  const out = async (d: dev.DeviceRow) => {
    setBusy(d.id);
    const r = await dev.revokeDevice(d.id);
    setBusy('');
    if (!r.ok) { toast(r.error ?? 'Could not sign that device out.', 'error'); return; }
    toast(`${d.label} was signed out.`);
    void load();
  };
  return (
    <div className="card max-w-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-line-soft">
        <p className="font-semibold text-[14px] text-ink">Devices signed in to your account</p>
        <p className="text-[12.5px] text-ink-faint mt-0.5">You can be signed in on two devices at a time. Signing a device out ends its access immediately.</p>
      </div>
      {err && <div className="p-4"><Alert>{err}</Alert></div>}
      {!rows && !err && <div className="p-5 space-y-3" role="status" aria-label="Loading devices"><Skeleton className="h-10 w-full rounded-lg" /><Skeleton className="h-10 w-5/6 rounded-lg" /></div>}
      <ul className="divide-y divide-line-soft" aria-label="Devices">
        {(rows ?? []).map((d) => (
          <li key={d.id} className="px-5 py-3 flex items-center gap-3">
            <span className="flex-1 min-w-0">
              <span className="block text-[13.5px] font-semibold text-ink truncate">{d.label}{d.current && <span className="chip bg-pine-100 text-pine-700 ml-2">This device</span>}</span>
              <span className="block text-[11.5px] text-ink-faint">Last active {d.lastSeenAt ? relTime(d.lastSeenAt) : 'unknown'} · signed in {d.createdAt ? new Date(d.createdAt).toLocaleDateString() : ''}</span>
            </span>
            {!d.current && <button className="btn-ghost btn-sm !text-clay-600" onClick={() => out(d)} disabled={busy !== ''} aria-label={`Sign out ${d.label}`}>{busy === d.id ? <><Spinner /> Signing out…</> : 'Sign out'}</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ActivityTab() {
  const { securityLog } = useStore();
  if (securityLog.length === 0) return <p className="text-[13px] text-ink-faint py-8 text-center">No security events recorded yet.</p>;
  return (
    <div className="card divide-y divide-line-soft overflow-hidden">
      {securityLog.map((e) => (
        <div key={e.id} className="flex items-center gap-3 px-4 py-2.5">
          <Chip meta={e.result === 'success'
            ? { label: 'Allowed', chip: 'bg-moss-100 text-moss-700', dot: 'bg-moss-600' }
            : { label: 'Denied', chip: 'bg-clay-100 text-clay-700', dot: 'bg-clay-500' }} />
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-medium text-ink truncate">{e.action}</p>
            <p className="text-[11px] text-ink-faint truncate">{e.target} · {e.userName}</p>
          </div>
          <span className="text-[10.5px] font-mono text-ink-faint whitespace-nowrap">{relTime(e.at)}</span>
        </div>
      ))}
    </div>
  );
}

/* ── offline files ───────────────────────────────────────────────────── */
function OfflineTab() {
  const { nav, toast, backend, sync, offlineCopies, offlinePolicy, removeOffline, openOffline, db } = useStore();
  const [localDocs, setDocs] = useState(() => getOfflineDocs());
  const queued = queueSize();
  const docs = backend
    ? offlineCopies.map((c) => ({ id: c.docId, title: c.title, fileNumber: c.fileNumber, category: c.security, sizeKb: Math.ceil(c.sizeBytes / 1024), savedAt: c.savedAt, expiresAt: c.expiresAt,
        newer: (db.documents.find((x) => x.id === c.docId) as { rowVersion?: number } | undefined)?.rowVersion !== undefined && ((db.documents.find((x) => x.id === c.docId) as { rowVersion?: number }).rowVersion as number) > c.rowVersion }))
    : localDocs.map((d) => ({ ...d, expiresAt: 0, newer: false }));
  const usedKb = docs.reduce((n, d) => n + d.sizeKb, 0);

  const refresh = () => setDocs(getOfflineDocs());
  const remove = (id: string) => {
    if (backend) { void removeOffline(id); return; }
    removeDocOffline(id);
    refresh();
    toast('Offline copy removed — the register record is untouched', 'info');
  };

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-3 gap-3">
        <div className="card p-4">
          <p className="font-display font-extrabold text-[24px] leading-none text-pine-700">{docs.length}</p>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-faint mt-1">Documents offline</p>
        </div>
        <div className="card p-4">
          <p className="font-display font-extrabold text-[24px] leading-none text-ink">{fileSizeLabel(usedKb)}</p>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-faint mt-1">Storage used</p>
        </div>
        <div className="card p-4">
          {(() => { const w = backend ? sync.pending + sync.failed + sync.conflicts : queued; return <p className={cx('font-display font-extrabold text-[24px] leading-none', w ? 'text-brass-600' : 'text-moss-700')}>{w}</p>; })()}
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-faint mt-1">{backend ? 'Changes not yet on the server' : 'Drafts on this device'}</p>
        </div>
      </div>

      <div className="card p-4 border-brass-100 bg-brass-50/60">
        <p className="text-[12.5px] text-ink-soft leading-relaxed">
          <span className="font-semibold text-ink">Offline is deliberate.</span> Only documents you mark
          {" "}&ldquo;Make available offline&rdquo; are cached on this device. Removing a local copy never deletes the
          institutional record — it stays in the register.{backend
            ? ' Tasks, task comments and notes you change while offline are kept encrypted on this device and are sent when you reconnect. They count as saved only once the server confirms them.'
            : ' This demonstration keeps all records on this device only.'}
        </p>
      </div>

      {backend && offlinePolicy && (
        <div className="card p-4 text-[12.5px] text-ink-soft leading-relaxed">
          <span className="font-semibold text-ink">Your organisation&rsquo;s offline policy.</span>{' '}
          {offlinePolicy.enabled
            ? `Documents up to ${offlinePolicy.maxSecurity} level, ${offlinePolicy.maxFileMb} MB each and ${offlinePolicy.maxTotalMb} MB in total may be kept on a device. Copies are removed after ${offlinePolicy.expiryDays} days and must be refreshed while online.`
            : 'Offline copies of documents are switched off. Tasks and notes still work offline.'}
        </div>
      )}

      {backend && (
        <div className="card p-4">
          <h3 className="font-display font-bold text-[14px] text-ink mb-2">Changes waiting on this device</h3>
          <SyncList />
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="px-4 pt-3.5 pb-2.5 border-b border-line-soft flex items-center gap-2">
          <IcArchive size={15} className="text-pine-600" />
          <h3 className="font-display font-bold text-[14px] text-ink">Available offline</h3>
          <span className="ml-auto ref text-ink-faint">{docs.length} cached</span>
        </div>
        {docs.length === 0 ? (
          <p className="px-4 py-8 text-center text-[12.5px] text-ink-faint">
            No documents are cached for offline use. Open a document and choose &ldquo;Make available offline&rdquo;.
          </p>
        ) : (
          <div className="divide-y divide-line-soft">
            {docs.map((d) => (
              <div key={d.id} className="px-4 py-3 flex items-center gap-3">
                <span className="w-8 h-8 rounded-md bg-pine-50 text-pine-600 flex items-center justify-center shrink-0"><IcFile size={15} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-medium text-ink truncate">{d.title}</p>
                  <p className="text-[11px] text-ink-faint truncate">
                    <span className="ref">{d.fileNumber}</span> · {d.category} · {fileSizeLabel(d.sizeKb)} · saved {relTime(new Date(d.savedAt).toISOString())}
                  </p>
                </div>
                {d.newer && <span className="chip bg-brass-100 text-brass-700 shrink-0" title="A newer version exists on the server. Open the document online and choose Available offline again to refresh.">Newer version online</span>}
                {backend && d.expiresAt > 0 && <span className="text-[11px] text-ink-faint shrink-0">expires {new Date(d.expiresAt).toLocaleDateString()}</span>}
                <span className="chip bg-moss-100 text-moss-700 shrink-0"><IcCheck size={10} /> Offline</span>
                {backend && <button className="btn-ghost btn-sm shrink-0" onClick={() => void openOffline(d.id)}>Open copy</button>}
                <button className="btn-ghost btn-sm shrink-0" onClick={() => nav({ name: 'documents', id: d.id })}>Record</button>
                <button className="btn-ghost btn-sm !text-clay-600 shrink-0" onClick={() => remove(d.id)}>Remove</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── biometric unlock (WebAuthn) ────────────────────────────────────── */
function BiometricCard() {
  const { me } = useStore();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [enrolled, setEnrolled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const userId = me?.id ?? '';

  React.useEffect(() => {
    let live = true;
    platformAuthenticatorAvailable().then((ok) => { if (live) setAvailable(ok); });
    return () => { live = false; };
  }, []);

  React.useEffect(() => { setEnrolled(isEnrolled(userId)); }, [userId]);

  if (!me) return null;

  const enroll = async () => {
    setBusy(true); setMsg(null);
    const r = await enrollBiometric(me.id, me.name);
    setBusy(false);
    if (r.ok) { setEnrolled(true); setMsg({ ok: true, text: 'Biometric unlock enrolled for this device.' }); }
    else setMsg({ ok: false, text: r.reason ?? 'Could not enrol.' });
  };

  const verify = async () => {
    setBusy(true); setMsg(null);
    const r = await verifyBiometric(me.id);
    setBusy(false);
    setMsg(r.ok
      ? { ok: true, text: 'Identity confirmed by your device authenticator.' }
      : { ok: false, text: r.reason ?? 'Verification failed — use your password.' });
  };

  const remove = () => { clearEnrollment(me.id); setEnrolled(false); setMsg({ ok: true, text: 'Biometric enrollment removed from this device.' }); };

  return (
    <div className="card p-5">
      <h3 className="font-display font-bold text-[15px] text-ink flex items-center gap-2">
        <IcFingerprint size={16} className="text-pine-600" /> Biometric unlock
      </h3>
      {available === null ? (
        <p className="text-[12px] text-ink-faint mt-2 flex items-center gap-2"><Spinner size={13} /> Checking this device…</p>
      ) : !available ? (
        <p className="text-[12px] text-ink-faint mt-2 leading-relaxed">
          No fingerprint / Face ID / Windows Hello authenticator is available in this browser, so biometric unlock is disabled here.
          You can always sign in with your password.
        </p>
      ) : (
        <div className="mt-2">
          <div className="flex items-center gap-2">
            <Chip meta={enrolled
              ? { label: enrolledLabel(me.id) ?? 'Enrolled', chip: 'bg-moss-100 text-moss-700', dot: 'bg-moss-600' }
              : { label: 'Not enrolled', chip: 'bg-line-soft text-ink-soft', dot: 'bg-ink-faint' }} />
          </div>
          <p className="text-[12px] text-ink-faint mt-2 leading-relaxed">
            Uses your device's secure authenticator. The key never leaves the secure element; CORTEXA stores only a non-sensitive enrollment marker on this device.
          </p>
          {msg && <div className="mt-2"><Alert kind={msg.ok ? 'success' : 'error'}>{msg.text}</Alert></div>}
          <div className="flex flex-wrap gap-2 mt-3">
            {enrolled ? (
              <>
                <button className="btn-primary" onClick={verify} disabled={busy}>{busy ? <Spinner size={13} /> : <IcFingerprint size={14} />} Verify</button>
                <button className="btn-ghost !text-clay-600" onClick={remove} disabled={busy}>Remove</button>
              </>
            ) : (
              <button className="btn-primary" onClick={enroll} disabled={busy}>{busy ? <Spinner size={13} /> : <IcFingerprint size={14} />} Enrol this device</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
