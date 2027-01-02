import { LOCAL_SUITES } from '../lib/suites';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { usePrefs } from '../lib/usePrefs';
import { BrandHorizontal } from '../components/brand';
import { GeometricField } from '../components/GeometricField';
import { Avatar } from '../components/ui';
import {
  IcAlert,
  IcBell,
  IcCalendar,
  IcChat,
  IcCheck,
  IcCheckSquare,
  IcClock,
  IcEye,
  IcFingerprint,
  IcGrid,
  IcLock,
  IcLogout,
  IcOffline,
  IcPin,
  IcSend,
  IcShield,
  IcStamp,
  IcX,
} from '../components/icons';
import { Spinner } from '../components/authbits';
import { BACKEND_MODE } from '../lib/supabase';
import {
  LOCK_BACKGROUNDS,
  addDeskNote,
  backgroundFor,
  backgroundStyle,
  checkPasswordOnServer,
  getLockedAt,
  loadDeskNotes,
  normalisePolicy,
  type DeskNote,
} from '../lib/lock';
import { hashSecret, lockoutAfterFailures, verifySecret, type LoginAttemptState } from '../lib/security';
import { isEnrolled, verifyBiometric } from '../lib/biometrics';
import { CHAT_EVENT, getUnreadCount, loadChatState } from '../lib/chat-service';
import {
  ORG_BRANDING_EVENT,
  brandInitials,
  hasCustomOrgBranding,
  loadOrgBranding,
  type OrgBranding,
} from '../lib/org-branding';
import { cx } from '../lib/utils';

type FeedTab = 'all' | 'alerts' | 'reminders' | 'tasks';

function relTime(iso: string, nowMs: number): string {
  const diff = nowMs - Date.parse(iso);
  if (!Number.isFinite(diff) || diff < 0) {
    const ahead = Math.abs(diff);
    const m = Math.round(ahead / 60000);
    if (m < 60) return `In ${Math.max(1, m)}m`;
    const h = Math.round(m / 60);
    if (h < 24) return `In ${h}h`;
    return `In ${Math.round(h / 24)}d`;
  }
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function greetingFor(hour: number): string {
  if (hour < 5) return 'Quiet night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  if (hour < 21) return 'Good evening';
  return 'Late session';
}

/* Full-screen modern Lock Screen.
   Displays the organisation's logo & branding, live notifications, reminders,
   upcoming meetings, due tasks, unread Office Chat/Connect counts, colleague
   desk notes, wallpaper quick-switcher, privacy shield blur toggle, selectable
   clock style, Caps Lock indicator, password/biometric/PIN unlock, and gentle
   ambient Ken Burns motion over the 12-image architectural gallery. */
export function LockScreen({ background, onUnlock }: { background: string; onUnlock: () => void }) {
  const { me, org, db, sector, sync, logout } = useStore();
  const { prefs, save: savePrefs } = usePrefs(me?.id);
  const policy = normalisePolicy(sector?.lock_screen);
  const fixedBg = policy.mode === 'fixed';

  const [pw, setPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [unlockMode, setUnlockMode] = useState<'password' | 'pin'>('password');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [wait, setWait] = useState(0);
  const attempts = useRef<LoginAttemptState | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);

  const [now, setNow] = useState(() => new Date());
  const [brand, setBrand] = useState<OrgBranding>(loadOrgBranding);
  const [privacyOn, setPrivacyOn] = useState<boolean>(prefs.privacyMask);
  const [feedTab, setFeedTab] = useState<FeedTab>('all');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteFrom, setNoteFrom] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteSaved, setNoteSaved] = useState(false);
  const [deskNotes, setDeskNotes] = useState<DeskNote[]>(() => (me ? loadDeskNotes(me.id) : []));
  const [chatTick, setChatTick] = useState(0);
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const lockedAtRef = useRef<number | null>(me ? getLockedAt(me.id) : null);

  useEffect(() => { setPrivacyOn(prefs.privacyMask); }, [prefs.privacyMask]);

  useEffect(() => {
    const syncBrand = () => setBrand(loadOrgBranding());
    const syncChat = () => setChatTick((n) => n + 1);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener(ORG_BRANDING_EVENT, syncBrand);
    window.addEventListener(CHAT_EVENT, syncChat);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener(ORG_BRANDING_EVENT, syncBrand);
      window.removeEventListener(CHAT_EVENT, syncChat);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    input.current?.focus();
    const t = window.setInterval(() => setNow(new Date()), 10000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(t);
  }, [wait]);

  const nowMs = now.getTime();
  const bio = !!me && isEnrolled(me.id);
  const hasPin = LOCAL_SUITES && Boolean(prefs.quickPinHash);
  const effectiveKey = !fixedBg && prefs.lockBackground === 'custom' && prefs.customLockWallpaper ? 'custom' : background;
  const bg = backgroundFor(effectiveKey, prefs.customLockWallpaper);

  const branded = hasCustomOrgBranding(brand) && brand.placements.lock !== false;
  const displayName = (branded && brand.name) || org?.name || 'CORTEXA Office';
  const displayLogo = brand.placements.lock !== false ? (brand.logo || org?.logoUrl || '') : '';
  const displayInitials = brand.name ? brandInitials(brand.name) : (org?.logoInitials || brandInitials(displayName));
  const accent = (branded ? brand.accent : org?.brand?.primary) || '#05e1f7';
  const firstName = me?.name?.trim().split(/\s+/)[0] || 'there';

  /* Live workspace signals — safely filtered for the locked user only */
  const unreadAlerts = useMemo(() => {
    if (!me || !prefs.showNotifications) return [];
    return (db.notifications ?? [])
      .filter((n) => n.userId === me.id && !n.read)
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .slice(0, 6);
  }, [db.notifications, me, prefs.showNotifications]);

  const upcomingMeetings = useMemo(() => {
    if (!me || !prefs.showMeetings) return [];
    const todayIso = now.toISOString().slice(0, 10);
    return (db.meetings ?? [])
      .filter((m) => m.orgId === me.orgId && !m.archived && m.status !== 'Cancelled' && m.date >= todayIso)
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
      .slice(0, 4);
  }, [db.meetings, me, prefs.showMeetings, now]);

  const reminders = useMemo(() => {
    if (!me || !prefs.showReminders) return [];
    return (db.notes ?? [])
      .filter((n) => n.authorId === me.id && n.remindAt && !n.done)
      .sort((a, b) => Date.parse(a.remindAt || '') - Date.parse(b.remindAt || ''))
      .slice(0, 4);
  }, [db.notes, me, prefs.showReminders]);

  const dueTasks = useMemo(() => {
    if (!me || !prefs.showTasks) return [];
    return (db.tasks ?? [])
      .filter((t) => t.orgId === me.orgId && !t.archived && (t.assigneeId === me.id || t.createdById === me.id) && !['Completed', 'Cancelled'].includes(t.status))
      .sort((a, b) => {
        const ad = a.dueDate ? Date.parse(a.dueDate) : Number.MAX_SAFE_INTEGER;
        const bd = b.dueDate ? Date.parse(b.dueDate) : Number.MAX_SAFE_INTEGER;
        return ad - bd;
      })
      .slice(0, 5);
  }, [db.tasks, me, prefs.showTasks]);

  const pendingApprovalsCount = useMemo(() => {
    if (!me) return 0;
    return (db.approvals ?? []).filter((a) => a.orgId === me.orgId && !a.cancelled && a.overall === 'Pending').length;
  }, [db.approvals, me]);

  const unreadChatCount = useMemo(() => {
    if (!me || !prefs.showMessages) return 0;
    void chatTick;
    try { return LOCAL_SUITES ? getUnreadCount(loadChatState(), me) : 0; } catch { return 0; }
  }, [me, prefs.showMessages, chatTick]);

  const reminderTotal = upcomingMeetings.length + reminders.length;
  const hasAnyWidgets =
    prefs.showNotifications || prefs.showReminders || prefs.showMeetings || prefs.showTasks || prefs.showMessages;

  if (!me) return null;

  const fail = (label = 'That password is not correct.') => {
    const r = lockoutAfterFailures(attempts.current);
    attempts.current = r.next;
    if (r.locked) { setWait(r.waitS); setErr(`Too many wrong attempts. Try again in ${r.waitS} seconds.`); }
    else setErr(label);
  };

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || wait > 0 || !pw) return;
    setBusy(true); setErr('');
    let ok = false;
    if (BACKEND_MODE) {
      const r = await checkPasswordOnServer(me.email, pw);
      ok = r.ok;
      if (!r.ok && r.error && !/not correct/.test(r.error)) { setErr(r.error); setBusy(false); setPw(''); return; }
    } else ok = verifySecret(pw, me.pwdHash ?? hashSecret('cortexa'));
    setBusy(false);
    if (ok) { attempts.current = undefined; setPw(''); onUnlock(); return; }
    setPw(''); fail(); input.current?.focus();
  };

  const checkPin = (val: string) => {
    setPin(val);
    if (LOCAL_SUITES && val.length === 4 && prefs.quickPinHash && wait <= 0) {
      if (verifySecret(val, prefs.quickPinHash)) {
        attempts.current = undefined;
        setPin('');
        onUnlock();
      } else {
        setPin('');
        fail('Incorrect PIN. Try again or use your password.');
      }
    }
  };

  const useBiometric = async () => {
    setErr('');
    const r = await verifyBiometric(me.id);
    if (r.ok) { attempts.current = undefined; onUnlock(); }
    else setErr(r.reason ?? 'Biometric check failed. Use your password.');
  };

  const handleLeaveNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    const next = addDeskNote(me.id, noteFrom, noteBody);
    setDeskNotes(next);
    setNoteFrom('');
    setNoteBody('');
    setNoteSaved(true);
    window.setTimeout(() => { setNoteSaved(false); setNoteOpen(false); }, 1200);
  };

  const lockedSince = lockedAtRef.current ? Math.max(0, Math.floor((nowMs - lockedAtRef.current) / 60000)) : 0;
  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const dateStr = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const showAlerts = (feedTab === 'all' || feedTab === 'alerts') && unreadAlerts.length > 0;
  const showReminders = (feedTab === 'all' || feedTab === 'reminders') && (reminders.length > 0 || upcomingMeetings.length > 0);
  const showTasks = (feedTab === 'all' || feedTab === 'tasks') && dueTasks.length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Screen locked"
      className="fixed inset-0 z-[100] text-white overflow-y-auto overflow-x-hidden select-none"
      data-testid="lock-screen"
    >
      {/* Full-bleed animated wallpaper layer */}
      <div className="fixed inset-0 overflow-hidden bg-[#0b0a1f]" aria-hidden="true">
        {bg.src ? (
          <img
            src={bg.src}
            alt=""
            className="w-full h-full object-cover cx-lock-kenburns"
          />
        ) : (
          <div className="w-full h-full cx-lock-kenburns" style={{ background: backgroundStyle(bg) }} />
        )}
        {/* Multi-layered editorial vignette for guaranteed legibility on every image */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 20% 20%, rgba(12,16,44,.22), rgba(7,9,24,.78) 72%), linear-gradient(180deg, rgba(8,10,28,.64) 0%, rgba(8,10,28,.46) 45%, rgba(8,10,28,.86) 100%)',
          }}
        />
        <GeometricField variant="lock" />
      </div>

      {/* Main Content Shell */}
      <div className="relative z-10 min-h-full flex flex-col max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-10 py-5 sm:py-7">
        {/* Top Glass Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          {/* Organisation Identity */}
          <div className="flex items-center gap-3 min-w-0 rounded-2xl bg-white/[0.08] border border-white/15 backdrop-blur-xl px-3.5 py-2 shadow-xl">
            <span
              className="w-10 h-10 rounded-xl grid place-items-center overflow-hidden shrink-0 bg-white font-display font-extrabold text-[14px] shadow-md"
              style={{ color: accent }}
            >
              {displayLogo ? (
                <img src={displayLogo} alt={displayName} className="w-full h-full object-contain p-1" />
              ) : (
                displayInitials
              )}
            </span>
            <div className="min-w-0 pr-1">
              <p className="font-display font-bold text-[14px] leading-tight truncate">{displayName}</p>
              <p className="text-[11px] text-white/70 truncate flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: accent }} />
                {brand.desc || 'Protected workspace'}
              </p>
            </div>
          </div>

          {/* Right Quick Controls */}
          <div className="flex items-center gap-2">
            {/* Connection / Sync indicator */}
            <div className="hidden sm:flex items-center gap-1.5 rounded-xl bg-white/[0.08] border border-white/15 backdrop-blur-xl px-3 py-2 text-[11.5px] font-mono text-white/80">
              {online ? (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span>{sync?.state === 'pending' ? 'SYNC QUEUED' : 'ENCRYPTED · LIVE'}</span>
                </>
              ) : (
                <>
                  <IcOffline size={13} className="text-amber-300" />
                  <span className="text-amber-200">OFFLINE SAFE</span>
                </>
              )}
            </div>

            {/* Privacy Shield Toggle */}
            <button
              type="button"
              onClick={() => setPrivacyOn((v) => !v)}
              title={privacyOn ? 'Show notification details' : 'Hide notification details'}
              aria-pressed={privacyOn}
              className={cx(
                'h-9 px-3 rounded-xl border backdrop-blur-xl inline-flex items-center gap-1.5 text-[12px] font-medium cursor-pointer transition-all',
                privacyOn
                  ? 'bg-white text-[#111432] border-white'
                  : 'bg-white/[0.08] text-white/85 border-white/15 hover:bg-white/[0.15]',
              )}
            >
              <IcShield size={13} />
              <span className="hidden md:inline">{privacyOn ? 'Privacy on' : 'Hide details'}</span>
            </button>

            {/* Quick Wallpaper Switcher (only if org permits user selection) */}
            {!fixedBg && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setPickerOpen((o) => !o)}
                  title="Switch wallpaper"
                  className={cx(
                    'h-9 px-3 rounded-xl border backdrop-blur-xl inline-flex items-center gap-1.5 text-[12px] font-medium cursor-pointer transition-all',
                    pickerOpen
                      ? 'bg-white/25 border-white/40 text-white'
                      : 'bg-white/[0.08] border-white/15 text-white/85 hover:bg-white/[0.15]',
                  )}
                >
                  <IcGrid size={13} />
                  <span className="hidden md:inline">Wallpaper</span>
                </button>
                {pickerOpen && (
                  <div className="fixed sm:absolute right-4 sm:right-0 top-20 sm:top-12 w-[min(92vw,340px)] rounded-2xl bg-[#0f1333]/92 border border-white/20 backdrop-blur-2xl p-3.5 shadow-2xl z-40">
                    <div className="flex items-center justify-between mb-2.5">
                      <p className="text-[12px] font-semibold">Lock wallpaper</p>
                      <button type="button" onClick={() => setPickerOpen(false)} className="text-white/60 hover:text-white cursor-pointer" aria-label="Close wallpaper picker">
                        <IcX size={14} />
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2 max-h-[260px] overflow-y-auto pr-0.5">
                      {LOCK_BACKGROUNDS.map((item) => {
                        const active = bg.key === item.key;
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => { void savePrefs({ lockBackground: item.key }); setPickerOpen(false); }}
                            className={cx(
                              'group relative rounded-lg overflow-hidden border-2 text-left cursor-pointer transition-all',
                              active ? 'border-white scale-[1.02]' : 'border-transparent hover:border-white/40',
                            )}
                          >
                            {item.src ? (
                              <img src={item.src} alt={item.label} className="w-full h-14 object-cover" />
                            ) : (
                              <span className="block w-full h-14" style={{ background: backgroundStyle(item) }} />
                            )}
                            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-1.5 py-1 text-[9.5px] font-medium truncate">
                              {item.label}
                            </span>
                            {active && (
                              <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-white text-[#101432] grid place-items-center">
                                <IcCheck size={10} />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            <BrandHorizontal surface="onDark" height={32} className="shrink-0 hidden xl:block ml-1 opacity-90" />
          </div>
        </header>

        {/* Main Asymmetric 2-Column Lock Layout */}
        <main className="flex-1 grid lg:grid-cols-[minmax(0,1.28fr)_minmax(340px,420px)] gap-6 lg:gap-10 items-center py-6 sm:py-8">
          {/* LEFT: Editorial Clock + Live Notifications & Reminders */}
          <section className="space-y-5 sm:space-y-6 cx-lock-card-in">
            {/* Hero Clock & Greeting */}
            <div className="space-y-1.5">
              <p className="text-[12.5px] sm:text-[13.5px] font-medium text-white/80 flex flex-wrap items-center gap-2">
                <span>{greetingFor(now.getHours())}, {firstName}</span>
                {lockedSince > 0 && (
                  <span className="font-mono text-[10.5px] tracking-[0.08em] uppercase text-white/60">
                    · Locked {lockedSince < 60 ? `${lockedSince}m` : `${Math.floor(lockedSince / 60)}h`}
                  </span>
                )}
              </p>

              <p
                className={cx(
                  'leading-[0.94] tracking-[-0.04em] tabular-nums drop-shadow-2xl',
                  prefs.clockStyle === 'editorial' && 'font-editorial italic font-medium text-[clamp(64px,11vw,124px)]',
                  prefs.clockStyle === 'digital' && 'font-mono font-semibold text-[clamp(56px,10vw,112px)] tracking-[-0.06em]',
                  prefs.clockStyle === 'minimal' && 'font-display font-light text-[clamp(64px,11vw,124px)]',
                )}
                aria-label={`Current time ${timeStr}`}
              >
                {timeStr}
              </p>

              <p className="text-[14px] sm:text-[16px] text-white/85 font-medium tracking-[-0.01em]">
                {dateStr}
              </p>
            </div>

            {/* Pinned personal desk reminder */}
            {prefs.pinnedNote && (
              <div className="inline-flex max-w-lg items-start gap-2.5 rounded-2xl bg-white/[0.1] border border-white/20 backdrop-blur-xl px-4 py-2.5 text-[12.5px] text-white/90">
                <span className="mt-0.5 shrink-0" style={{ color: accent }}><IcPin size={14} /></span>
                <span>{privacyOn ? 'Personal reminder pinned · Unlock or disable privacy to view.' : prefs.pinnedNote}</span>
              </div>
            )}

            {/* Live Glance Counters */}
            {hasAnyWidgets && (
              <div className="flex flex-wrap gap-2">
                {prefs.showNotifications && (
                  <GlanceChip
                    active={feedTab === 'alerts'}
                    icon={<IcBell size={13} />}
                    label="Alerts"
                    count={unreadAlerts.length}
                    accent={accent}
                    onClick={() => setFeedTab((t) => (t === 'alerts' ? 'all' : 'alerts'))}
                  />
                )}
                {(prefs.showReminders || prefs.showMeetings) && (
                  <GlanceChip
                    active={feedTab === 'reminders'}
                    icon={<IcCalendar size={13} />}
                    label="Schedule"
                    count={reminderTotal}
                    accent="#4ce0b3"
                    onClick={() => setFeedTab((t) => (t === 'reminders' ? 'all' : 'reminders'))}
                  />
                )}
                {prefs.showTasks && (
                  <GlanceChip
                    active={feedTab === 'tasks'}
                    icon={<IcCheckSquare size={13} />}
                    label="Tasks"
                    count={dueTasks.length}
                    accent="#f5c06b"
                    onClick={() => setFeedTab((t) => (t === 'tasks' ? 'all' : 'tasks'))}
                  />
                )}
                {prefs.showMessages && (
                  <div className="rounded-xl bg-white/[0.08] border border-white/15 backdrop-blur-xl px-3 py-1.5 inline-flex items-center gap-2 text-[12px]">
                    <IcChat size={13} className="text-sky-300" />
                    <span className="text-white/80">Chat</span>
                    <span className="font-mono font-semibold tabular-nums text-white">{unreadChatCount}</span>
                  </div>
                )}
                {pendingApprovalsCount > 0 && (
                  <div className="rounded-xl bg-white/[0.08] border border-white/15 backdrop-blur-xl px-3 py-1.5 inline-flex items-center gap-2 text-[12px]">
                    <IcStamp size={13} className="text-amber-300" />
                    <span className="text-white/80">Approvals</span>
                    <span className="font-mono font-semibold tabular-nums text-white">{pendingApprovalsCount}</span>
                  </div>
                )}
              </div>
            )}

            {/* Frosted Notifications, Reminders & Tasks Feed */}
            {hasAnyWidgets && (
              <div className="max-w-[600px] space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                {/* Colleague Desk Notes left while away */}
                {deskNotes.length > 0 && (
                  <div className="rounded-2xl bg-amber-400/15 border border-amber-300/35 backdrop-blur-xl p-3.5">
                    <p className="font-mono text-[10px] tracking-[0.12em] uppercase text-amber-200 flex items-center gap-1.5">
                      <IcPin size={11} /> {deskNotes.length} desk note{deskNotes.length === 1 ? '' : 's'} left for you
                    </p>
                    <p className="text-[12.5px] text-white mt-1">
                      {privacyOn ? 'Unlock your workspace to read colleague notes.' : `${deskNotes[0].from}: “${deskNotes[0].body}”`}
                    </p>
                  </div>
                )}

                {/* Upcoming Meetings & Reminders */}
                {showReminders && (
                  <div className="rounded-2xl bg-[#0e1230]/58 border border-white/15 backdrop-blur-2xl divide-y divide-white/10 overflow-hidden shadow-xl">
                    {upcomingMeetings.slice(0, feedTab === 'reminders' ? 4 : 2).map((m) => {
                      const targetMs = Date.parse(`${m.date}T${m.startTime || '09:00'}:00`);
                      const isToday = m.date === now.toISOString().slice(0, 10);
                      return (
                        <div key={m.id} className="flex items-start gap-3 px-4 py-3">
                          <span className="w-8 h-8 rounded-lg bg-emerald-400/15 border border-emerald-300/25 grid place-items-center shrink-0 mt-0.5 text-emerald-300">
                            <IcCalendar size={14} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-mono text-[10px] tracking-[0.08em] uppercase text-emerald-200/90">
                                {isToday ? `Today · ${m.startTime}` : `${m.date} · ${m.startTime}`}
                              </p>
                              <span className="font-mono text-[10px] text-white/60">
                                {Number.isFinite(targetMs) ? relTime(new Date(targetMs).toISOString(), nowMs) : 'Upcoming'}
                              </span>
                            </div>
                            <p className="text-[13px] font-semibold text-white truncate mt-0.5">
                              {privacyOn ? 'Scheduled meeting · Unlock for details' : m.title}
                            </p>
                            {!privacyOn && m.venue && (
                              <p className="text-[11.5px] text-white/65 truncate">{m.venue}</p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {reminders.slice(0, feedTab === 'reminders' ? 4 : 2).map((r) => (
                      <div key={r.id} className="flex items-start gap-3 px-4 py-3">
                        <span className="w-8 h-8 rounded-lg bg-sky-400/15 border border-sky-300/25 grid place-items-center shrink-0 mt-0.5 text-sky-300">
                          <IcClock size={14} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-mono text-[10px] tracking-[0.08em] uppercase text-sky-200/90">Reminder</p>
                            {r.remindAt && <span className="font-mono text-[10px] text-white/60">{relTime(r.remindAt, nowMs)}</span>}
                          </div>
                          <p className="text-[13px] font-semibold text-white truncate mt-0.5">
                            {privacyOn ? 'Private reminder · Unlock to view' : r.title}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Unread Notifications Stack */}
                {showAlerts && (
                  <div className="rounded-2xl bg-[#0e1230]/58 border border-white/15 backdrop-blur-2xl divide-y divide-white/10 overflow-hidden shadow-xl">
                    {unreadAlerts.slice(0, feedTab === 'alerts' ? 6 : 3).map((n) => (
                      <div key={n.id} className="flex items-start gap-3 px-4 py-3">
                        <span
                          className="w-8 h-8 rounded-lg bg-white/10 border border-white/15 grid place-items-center shrink-0 mt-0.5"
                          style={{ color: accent }}
                        >
                          <IcBell size={14} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-mono text-[10px] tracking-[0.08em] uppercase text-white/70">{n.category}</p>
                            <span className="font-mono text-[10px] text-white/55">{relTime(n.at, nowMs)}</span>
                          </div>
                          <p className="text-[13px] font-semibold text-white truncate mt-0.5">
                            {privacyOn ? `New ${n.category.toLowerCase()} notification` : n.title}
                          </p>
                          {!privacyOn && n.body && (
                            <p className="text-[11.5px] text-white/68 line-clamp-1 mt-0.5">{n.body}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Open Tasks */}
                {showTasks && (
                  <div className="rounded-2xl bg-[#0e1230]/58 border border-white/15 backdrop-blur-2xl divide-y divide-white/10 overflow-hidden shadow-xl">
                    {dueTasks.slice(0, feedTab === 'tasks' ? 5 : 2).map((t) => (
                      <div key={t.id} className="flex items-start gap-3 px-4 py-3">
                        <span className="w-8 h-8 rounded-lg bg-amber-400/15 border border-amber-300/25 grid place-items-center shrink-0 mt-0.5 text-amber-300">
                          <IcCheckSquare size={14} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-mono text-[10px] tracking-[0.08em] uppercase text-amber-200/90">
                              {t.priority} · {t.status}
                            </p>
                            {t.dueDate && <span className="font-mono text-[10px] text-white/60">Due {t.dueDate}</span>}
                          </div>
                          <p className="text-[13px] font-semibold text-white truncate mt-0.5">
                            {privacyOn ? 'Assigned task · Unlock to read' : t.title}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {!showAlerts && !showReminders && !showTasks && (
                  <div className="rounded-2xl bg-white/[0.06] border border-white/12 backdrop-blur-xl px-4 py-3.5 text-[12.5px] text-white/75 flex items-center gap-2.5">
                    <IcCheck size={14} className="text-emerald-300 shrink-0" />
                    <span>All clear — no urgent alerts or overdue reminders right now.</span>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* RIGHT: Sleek Frosted Unlock Console */}
          <aside className="cx-lock-card-in">
            <div className="rounded-[26px] bg-[#0e1232]/72 border border-white/18 backdrop-blur-2xl p-6 sm:p-7 shadow-[0_32px_90px_rgba(4,6,20,0.62)] relative overflow-hidden">
              {/* Subtle top brand hairline */}
              <div
                className="absolute inset-x-0 top-0 h-[3px]"
                style={{ background: `linear-gradient(90deg, transparent, ${accent}, transparent)` }}
                aria-hidden="true"
              />

              <div className="flex flex-col items-center text-center">
                <div className="relative">
                  <div
                    className="absolute -inset-2 rounded-full opacity-35 blur-md"
                    style={{ background: accent }}
                    aria-hidden="true"
                  />
                  <div className="relative rounded-full p-1 bg-white/15 border border-white/25">
                    <Avatar name={me.name} color={me.color} size={74} photo={me.photo} />
                  </div>
                </div>
                <h2 className="font-display font-bold text-[18px] mt-3.5 leading-tight">{me.name}</h2>
                <p className="text-[12px] text-white/70 mt-0.5">{me.title || me.role} · {me.role}</p>
                <p className="text-[11px] font-mono text-white/50 mt-0.5 break-all">{me.email}</p>
              </div>

              {/* Password vs Quick PIN Mode Toggle */}
              {hasPin && (
                <div className="mt-5 grid grid-cols-2 p-1 rounded-xl bg-white/[0.08] border border-white/12">
                  {([
                    ['password', 'Password'],
                    ['pin', 'Quick PIN'],
                  ] as const).map(([m, lbl]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => { setUnlockMode(m); setErr(''); }}
                      className={cx(
                        'py-1.5 rounded-lg text-[12px] font-semibold cursor-pointer transition-all',
                        unlockMode === m ? 'bg-white text-[#0f1330] shadow-sm' : 'text-white/75 hover:text-white',
                      )}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              )}

              {unlockMode === 'pin' && hasPin ? (
                <div className="mt-5 space-y-4">
                  <div className="flex justify-center gap-3" aria-label={`${pin.length} of 4 digits entered`}>
                    {[0, 1, 2, 3].map((i) => (
                      <span
                        key={i}
                        className={cx(
                          'w-3.5 h-3.5 rounded-full border-2 transition-all',
                          i < pin.length ? 'bg-white border-white scale-110' : 'border-white/40 bg-transparent',
                        )}
                      />
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k, idx) =>
                      k === '' ? (
                        <span key={idx} />
                      ) : (
                        <button
                          key={k}
                          type="button"
                          disabled={wait > 0}
                          onClick={() => {
                            if (k === '⌫') setPin((p) => p.slice(0, -1));
                            else if (pin.length < 4) checkPin(pin + k);
                          }}
                          className="h-11 rounded-xl bg-white/[0.09] hover:bg-white/[0.18] active:scale-95 border border-white/12 font-mono text-[16px] font-semibold cursor-pointer transition-all disabled:opacity-40"
                        >
                          {k}
                        </button>
                      ),
                    )}
                  </div>
                </div>
              ) : (
                <form onSubmit={submitPassword} className="mt-5 space-y-3">
                  <div>
                    <label htmlFor="lock-pw" className="sr-only">Password</label>
                    <div className="relative">
                      <IcLock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/55" />
                      <input
                        id="lock-pw"
                        ref={input}
                        type={showPw ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={pw}
                        onChange={(e) => setPw(e.target.value)}
                        onKeyUp={(e) => setCapsLock(e.getModifierState('CapsLock'))}
                        onKeyDown={(e) => setCapsLock(e.getModifierState('CapsLock'))}
                        placeholder="Enter password to unlock"
                        disabled={busy || wait > 0}
                        className="w-full rounded-xl bg-white/[0.1] border border-white/22 pl-10 pr-10 py-3 text-[14px] text-white placeholder:text-white/48 outline-none focus:border-white focus:ring-2 focus:ring-white/30 transition-all"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPw((s) => !s)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-white/60 hover:text-white cursor-pointer"
                        aria-label={showPw ? 'Hide password' : 'Show password'}
                      >
                        <IcEye size={15} />
                      </button>
                    </div>
                    {capsLock && (
                      <p className="mt-1.5 text-[11px] text-amber-200 inline-flex items-center gap-1">
                        <IcAlert size={11} /> Caps Lock is on
                      </p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={busy || wait > 0 || !pw}
                    className="w-full rounded-xl bg-white text-[#0d1130] font-semibold text-[14px] py-3 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2 hover:bg-white/95 active:scale-[0.99] transition-all shadow-lg"
                  >
                    {busy ? <><Spinner /> Checking…</> : wait > 0 ? `Wait ${wait}s` : 'Unlock workspace'}
                  </button>
                </form>
              )}

              <p role="alert" aria-live="assertive" className="min-h-[18px] mt-2 text-center text-[12px] text-[#ffb4a8]">
                {err}
              </p>

              {bio && (
                <button
                  type="button"
                  onClick={useBiometric}
                  className="mt-1 w-full rounded-xl border border-white/25 bg-white/[0.06] text-[13px] font-medium py-2.5 hover:bg-white/[0.14] cursor-pointer flex items-center justify-center gap-2 transition-colors"
                >
                  <IcFingerprint size={16} /> Unlock with fingerprint or face
                </button>
              )}

              {/* Bottom utility links */}
              <div className="mt-5 pt-4 border-t border-white/12 flex items-center justify-between gap-2 text-[12px]">
                <button
                  type="button"
                  onClick={() => setNoteOpen((v) => !v)}
                  className="text-white/75 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <IcPin size={13} /> Leave desk note
                </button>
                <button
                  type="button"
                  onClick={() => logout()}
                  className="text-white/70 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <IcLogout size={13} /> Sign out
                </button>
              </div>

              {/* Colleague Desk Note Composer (privacy-safe drop box) */}
              {noteOpen && (
                <form onSubmit={handleLeaveNote} className="mt-3 pt-3 border-t border-white/12 space-y-2 text-left">
                  <p className="text-[11px] text-white/65">
                    Leave a short note for {firstName}. No workspace data is visible.
                  </p>
                  <input
                    className="w-full rounded-lg bg-white/10 border border-white/20 px-3 py-2 text-[12.5px] text-white placeholder:text-white/45 outline-none focus:border-white"
                    placeholder="Your name (optional)"
                    value={noteFrom}
                    onChange={(e) => setNoteFrom(e.target.value)}
                    maxLength={48}
                  />
                  <textarea
                    rows={2}
                    className="w-full rounded-lg bg-white/10 border border-white/20 px-3 py-2 text-[12.5px] text-white placeholder:text-white/45 outline-none focus:border-white resize-none"
                    placeholder="Short message…"
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    maxLength={220}
                    required
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-white/18 hover:bg-white/28 border border-white/25 py-2 text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {noteSaved ? <><IcCheck size={13} /> Note left for {firstName}</> : <><IcSend size={12} /> Send desk note</>}
                  </button>
                </form>
              )}
            </div>
          </aside>
        </main>

        {/* Subtle Editorial Footer */}
        <footer className="pt-3 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono tracking-[0.08em] text-white/60">
          <span>
            {bg.label.toUpperCase()}
            {bg.caption ? ` · ${bg.caption}` : ''}
          </span>
          <span className="inline-flex items-center gap-3">
            <span className="hidden sm:inline">CTRL+ALT+L TO LOCK</span>
            <span>CORTEXA OFFICE</span>
          </span>
        </footer>
      </div>
    </div>
  );
}

function GlanceChip({
  icon,
  label,
  count,
  active,
  accent,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  count: number;
  active: boolean;
  accent: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'rounded-xl border backdrop-blur-xl px-3 py-1.5 inline-flex items-center gap-2 text-[12px] cursor-pointer transition-all',
        active
          ? 'bg-white text-[#0e1230] border-white font-semibold shadow-md'
          : 'bg-white/[0.08] border-white/15 text-white/85 hover:bg-white/[0.15]',
      )}
    >
      <span style={{ color: active ? '#0e1230' : accent }}>{icon}</span>
      <span>{label}</span>
      <span
        className={cx(
          'font-mono font-semibold tabular-nums',
          active ? 'text-[#0e1230]' : 'text-white',
        )}
      >
        {count}
      </span>
    </button>
  );
}
