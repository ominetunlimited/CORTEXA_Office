import React, { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { Chip, EmptyState, Reveal } from '../components/ui';
import { QAHost, type QAKey } from '../components/quick';
import { QuickAccess } from '../components/QuickAccess';
import { OrgIdentity } from '../components/OrgIdentity';
import { SectorPriorities } from '../components/SectorPriorities';
import {
  IcCalendar, IcEnvelope, IcCheckSquare, IcStamp, IcAlert, IcSeal, IcClock, IcChevR,
  IcFile, IcBook, IcChart, IcCheck, IcPlus, IcUsers,
} from '../components/icons';

const IcArrowLike = () => <span className="text-ink-faint"><IcChevR size={14} /></span>;
import { cx, daysUntil, fmtTime12, relTime, dateOnly, fmtDate } from '../lib/utils';
import { MEETING_STATUS_META, APPROVAL_META } from '../lib/types';

export function Dashboard() {
  const { me, org, db, users, nav, canUser, updateTask } = useStore();
  const [justDone, setJustDone] = useState<Set<string>>(new Set());
  const [qa, setQa] = useState<QAKey>(null);

  const data = useMemo(() => {
    const corr = db.correspondence.filter((c) => c.orgId === me?.orgId && !c.archived);
    const incoming = corr.filter((c) => c.direction === 'incoming');
    const outgoing = corr.filter((c) => c.direction === 'outgoing');
    const openStatuses = ['Received', 'Registered', 'Pending Review', 'Assigned', 'In Progress', 'Awaiting Response'];
    const pending = corr.filter((c) => openStatuses.includes(c.status));
    const overdueCorr = corr.filter((c) => c.responseRequired && c.responseDeadline && daysUntil(c.responseDeadline) < 0 && !['Responded', 'Closed', 'Archived'].includes(c.status));
    const docs = db.documents.filter((d) => d.orgId === me?.orgId && !d.archived);
    const meetings = db.meetings.filter((m) => m.orgId === me?.orgId && !m.archived);
    const today = dateOnly(0);
    const agenda = meetings.filter((m) => m.date === today && m.status !== 'Cancelled' && m.status !== 'Completed');
    const upcoming = meetings.filter((m) => m.status !== 'Cancelled' && m.status !== 'Completed' && daysUntil(m.date) >= 0);
    const tasks = db.tasks.filter((t) => t.orgId === me?.orgId && !t.archived);
    const activeTasks = tasks.filter((t) => ['Not Started', 'In Progress', 'Pending'].includes(t.status));
    const overdueTasks = tasks.filter((t) => !['Completed', 'Cancelled'].includes(t.status) && t.dueDate && daysUntil(t.dueDate) < 0);
    const approvals = db.approvals.filter((a) => a.orgId === me?.orgId && a.overall === 'Pending');
    const myApprovals = approvals.filter((a) => canUser('approve') && (a.chain[a.currentStep]?.role === me?.role || me?.role === 'Organisation Admin' || me?.role === 'Super Admin'));
    const pendingInvites = corr.filter((c) => c.type === 'Invitation' && c.responseStatus === 'Pending');
    const meetingsToAnswer = meetings.filter((m) => m.isInvitation && m.response === 'Pending' && m.participantIds.includes(me?.id ?? ''));
    const tasksDueToday = tasks.filter((t) => t.assigneeId === me?.id && !['Completed', 'Cancelled'].includes(t.status) && t.dueDate && daysUntil(t.dueDate) === 0);
    const activity = db.audit.filter((a) => a.orgId === me?.orgId).slice(0, 9);
    const weekAgo = Date.now() - 7 * 86400000;
    const completedWeek = tasks.filter((t) => t.status === 'Completed' && t.completedAt && +new Date(t.completedAt) >= weekAgo).length;
    const openMatters = db.matters.filter((m) => m.orgId === me?.orgId && !m.archived && !['Closed', 'Archived'].includes(String(m.status))).length;
    const recentDocs = [...docs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 4);
    const mine = tasks.some((t) => t.assigneeId === me?.id && !['Completed', 'Cancelled'].includes(t.status));
    const myTasks = tasks
      .filter((t) => (mine ? t.assigneeId === me?.id : true) && (!['Completed', 'Cancelled'].includes(t.status) || justDone.has(t.id)))
      .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
      .slice(0, 5);
    const next = [...upcoming].sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
    return { mine, completedWeek, openMatters, recentDocs, myTasks, next, corr, incoming, outgoing, pending, overdueCorr, docs, agenda, upcoming, activeTasks, overdueTasks, approvals, myApprovals, pendingInvites, meetingsToAnswer, tasksDueToday, activity };
  }, [db, me, canUser, justDone]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = (me?.name.split(' ').find((w) => !/^(dr|prof|mr|mrs|ms|mx|engr|barr|rev|hon|chief)\.?$/i.test(w)) ?? me?.name ?? '').trim();

  type Tone = 'clay' | 'brass' | 'pine' | 'steel';
  const attentionAll: { icon: React.ReactNode; label: string; count: number; tone: Tone; route: () => void }[] = [
    { icon: <IcStamp size={16} />, label: 'Documents awaiting your approval', count: data.myApprovals.length, tone: 'brass' as Tone, route: () => nav({ name: 'desk-executive' }) },
    { icon: <IcAlert size={16} />, label: 'Overdue correspondence responses', count: data.overdueCorr.length, tone: 'clay' as Tone, route: () => nav({ name: 'correspondence' }) },
    { icon: <IcEnvelope size={16} />, label: 'Invitations awaiting a response', count: data.pendingInvites.length + data.meetingsToAnswer.length, tone: 'brass' as Tone, route: () => nav({ name: 'correspondence' }) },
    { icon: <IcCheckSquare size={16} />, label: 'Your tasks due today', count: data.tasksDueToday.length, tone: 'steel' as Tone, route: () => nav({ name: 'tasks' }) },
    { icon: <IcCalendar size={16} />, label: 'Overdue tasks on the register', count: data.overdueTasks.length, tone: 'clay' as Tone, route: () => nav({ name: 'tasks' }) },
  ];
  const attention = attentionAll.filter((a) => a.count > 0);

  const canCreate = canUser('create') || canUser('register');
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const fileBadge = (name: string, mime: string) => {
    const ext = (name.split('.').pop() ?? '').toLowerCase();
    if (ext === 'pdf' || mime.includes('pdf')) return { t: 'PDF', c: 'bg-[#fff0ef] text-[#c23a37]' };
    if (['xls', 'xlsx', 'csv'].includes(ext)) return { t: 'XLS', c: 'bg-[#e9f8f0] text-[#0f7a58]' };
    if (['ppt', 'pptx'].includes(ext)) return { t: 'PPT', c: 'bg-[#fff1e6] text-[#a8500c]' };
    if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext) || mime.startsWith('image/')) return { t: 'IMG', c: 'bg-[#f3eaff] text-[#8e0fef]' };
    return { t: ext ? ext.slice(0, 3).toUpperCase() : 'DOC', c: 'bg-[#eaf3ff] text-[#1260ab]' };
  };
  const dueLabel = (iso?: string) => {
    if (!iso) return { t: 'No date', today: false };
    const d = daysUntil(iso);
    if (d < 0) return { t: `${Math.abs(d)}d overdue`, today: false, late: true };
    if (d === 0) return { t: 'Today', today: true };
    if (d === 1) return { t: 'Tomorrow', today: false };
    return { t: fmtDate(iso), today: false };
  };
  const toggleTask = (id: string, done: boolean) => {
    setJustDone((prev) => { const n = new Set(prev); if (done) n.add(id); else n.delete(id); return n; });
    updateTask(id, { status: done ? 'Completed' : 'Not Started' }, 'Status changed');
  };

  const QUICK_LAUNCH: { label: string; tone: string; icon: React.ReactNode; go: () => void }[] = [
    { label: 'Documents', tone: 'bg-[#1688d1]', icon: <IcFile size={16} />, go: () => nav({ name: 'documents' }) },
    { label: 'Matters', tone: 'bg-[#8e0fef]', icon: <IcSeal size={16} />, go: () => nav({ name: 'matters' }) },
    { label: 'Calendar', tone: 'bg-[#12ad83]', icon: <IcCalendar size={16} />, go: () => nav({ name: 'calendar' }) },
    { label: 'Contacts', tone: 'bg-[#1688d1]', icon: <IcBook size={16} />, go: () => nav({ name: 'contacts' }) },
    { label: 'Reports', tone: 'bg-[#8e0fef]', icon: <IcChart size={16} />, go: () => nav({ name: 'reports' }) },
    { label: 'Correspondence', tone: 'bg-[#12ad83]', icon: <IcEnvelope size={16} />, go: () => nav({ name: 'correspondence' }) },
  ];
  const MOBILE_ACTIONS: { key: Exclude<QAKey, null>; label: string; tone: string; icon: React.ReactNode }[] = [
    { key: 'doc', label: 'Document', tone: 'from-[#168ee1] to-[#0865c9]', icon: <IcFile size={17} /> },
    { key: 'task', label: 'New task', tone: 'from-[#20c994] to-[#0a9e74]', icon: <IcCheck size={17} /> },
    { key: 'meeting', label: 'Meeting', tone: 'from-[#a64aff] to-[#7515d7]', icon: <IcCalendar size={17} /> },
    { key: 'corr', label: 'Register', tone: 'from-[#ffb34d] to-[#f08a12]', icon: <IcEnvelope size={17} /> },
  ];
  const total = attention.reduce((n, a) => n + a.count, 0);

  const PanelHead = ({ title, sub, action, to }: { title: string; sub?: string; action?: string; to?: () => void }) => (
    <header className="flex items-center justify-between gap-3 px-4.5 pt-4 pb-3 px-[18px]">
      <div className="min-w-0">
        <h3 className="font-display font-bold text-[14.5px] text-ink tracking-[-0.01em]">{title}</h3>
        {sub && <p className="text-[11px] text-ink-faint mt-0.5">{sub}</p>}
      </div>
      {action && to && <button className="text-[11px] font-bold text-steel-600 hover:underline cursor-pointer shrink-0" onClick={to}>{action} →</button>}
    </header>
  );

  return (
    <div>
      {/* page head (desktop) */}
      <section className="hidden sm:flex items-end justify-between mb-5">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-ink-faint">{today}</p>
          <h1 className="font-display font-extrabold text-[28px] tracking-[-0.04em] text-ink mt-1.5">Your work, in good order.</h1>
          <p className="text-[12.5px] text-ink-faint mt-1">A clear view of what matters today, and what comes next.</p>
        </div>
        <OrgIdentity />
      </section>

      {/* hero */}
      <section className="relative overflow-hidden rounded-2xl text-white mb-5 px-5 sm:px-8 py-6 sm:py-7 min-h-[150px] shadow-[0_14px_32px_rgba(23,15,66,0.18)]"
        style={{ background: 'linear-gradient(110deg,#170f42 0%,#20215f 58%,#0a6e9e 100%)' }}>
        <span aria-hidden className="pointer-events-none absolute -right-24 -top-40 size-[340px] rounded-full border border-white/10" />
        <span aria-hidden className="pointer-events-none absolute right-10 -top-28 size-[250px] rounded-full border border-white/10" />
        <span aria-hidden className="pointer-events-none absolute right-6 sm:right-16 top-6 size-28 rounded-full opacity-60"
          style={{ background: 'radial-gradient(circle at 35% 30%,#8ceeff,#1787c4 48%,#39218e 75%)' }} />
        <span aria-hidden className="pointer-events-none absolute right-24 sm:right-40 top-14 size-20 rounded-full opacity-50"
          style={{ background: 'linear-gradient(140deg,#05d9ee,#8e0fef)' }} />
        <div className="relative lg:flex lg:items-end lg:justify-between lg:gap-8">
         <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#75dff0] sm:hidden">{today}</p>
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#75dff0] hidden sm:block">A little more clarity, every day</p>
          <h2 className="font-display font-bold text-[22px] sm:text-[24px] tracking-[-0.03em] mt-2">{greeting}, {firstName}.</h2>
          <p className="text-[12.5px] text-[#c8c8e2] mt-1.5 max-w-[16rem] sm:max-w-xl">
            {total > 0 ? `${total} item${total === 1 ? '' : 's'} need your attention today.` : 'Nothing is waiting on you right now. Your workspace is in good order.'}
          </p>
          <div className="flex flex-wrap gap-2 mt-4">
            {canCreate && <button className="btn bg-white text-pine-900 hover:bg-pine-100 font-semibold" onClick={() => setQa('doc')}><IcPlus size={14} /> Create a document</button>}
            <button className="btn border border-white/30 bg-white/10 text-white hover:bg-white/20" onClick={() => nav({ name: 'tasks' })}>Open my tasks</button>
          </div>
         </div>
         <div className="hidden lg:block shrink-0 relative z-10"><QuickAccess variant="hero" /></div>
        </div>
      </section>

      <SectorPriorities />

      <QuickAccess variant="rail" />

      {/* mobile quick actions */}
      {canCreate && (
        <section className="sm:hidden mb-5" aria-label="Quick actions">
          <h3 className="font-display font-bold text-[14px] text-ink mb-2.5">Quick actions</h3>
          <div className="grid grid-cols-4 gap-2.5">
            {MOBILE_ACTIONS.map((a) => (
              <button key={a.key} onClick={() => setQa(a.key)} className="card py-3 px-1 text-center cursor-pointer min-w-0">
                <span className={cx('mx-auto mb-1.5 size-[34px] rounded-[11px] grid place-items-center text-white bg-gradient-to-br', a.tone)}>{a.icon}</span>
                <span className="text-[10px] font-semibold text-ink block truncate">{a.label}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* metrics */}
      <Reveal>
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mb-5" aria-label="Workspace figures">
          {([
            { label: 'Documents', value: data.docs.length, sub: 'in the vault', tone: 'bg-[#e9f4ff] text-[#1684d2]', icon: <IcFile size={18} />, go: () => nav({ name: 'documents' }) },
            { label: 'Open matters', value: data.openMatters, sub: 'case files', tone: 'bg-[#f3eaff] text-[#8e0fef]', icon: <IcSeal size={18} />, go: () => nav({ name: 'matters' }) },
            { label: 'Done this week', value: data.completedWeek, sub: `${data.activeTasks.length} active`, tone: 'bg-[#e6f8f1] text-[#0ca87b]', icon: <IcCheck size={18} />, go: () => nav({ name: 'tasks' }) },
            { label: 'Meetings ahead', value: data.upcoming.length, sub: `${data.approvals.length} approvals open`, tone: 'bg-[#fff1e4] text-[#e68a28]', icon: <IcUsers size={18} />, go: () => nav({ name: 'calendar' }) },
          ]).map((m) => (
            <button key={m.label} onClick={m.go} className="card p-3.5 flex items-center gap-3 text-left cursor-pointer hover:border-pine-300 transition-colors min-w-0">
              <span className={cx('size-[38px] rounded-[10px] grid place-items-center shrink-0', m.tone)}>{m.icon}</span>
              <span className="min-w-0">
                <span className="block text-[10.5px] text-ink-faint truncate">{m.label}</span>
                <span className="block font-display font-extrabold text-[20px] tracking-[-0.03em] text-ink leading-tight">{m.value}</span>
                <span className="block text-[10px] text-ink-faint truncate">{m.sub}</span>
              </span>
            </button>
          ))}
        </section>
      </Reveal>

      {/* requires attention: only when something does */}
      {attention.length > 0 && (
        <Reveal>
          <section className="card mb-5" aria-label="Requires your attention">
            <PanelHead title="Requires your attention" sub={`${total} item${total === 1 ? '' : 's'}`} />
            <div className="divide-y divide-line-soft border-t border-line-soft">
              {attention.map((a) => (
                <button key={a.label} onClick={a.route} className="w-full flex items-center gap-3 px-4 py-3 hover:bg-pine-50/60 transition-colors cursor-pointer text-left">
                  <span className={cx('w-8 h-8 rounded-md flex items-center justify-center shrink-0',
                    a.tone === 'clay' && 'bg-clay-100 text-clay-600', a.tone === 'brass' && 'bg-brass-100 text-brass-600',
                    a.tone === 'pine' && 'bg-pine-100 text-pine-600', a.tone === 'steel' && 'bg-steel-100 text-steel-600')}>{a.icon}</span>
                  <span className="flex-1 text-[13px] font-medium text-ink">{a.label}</span>
                  <span className={cx('font-display font-extrabold text-[17px]', a.tone === 'clay' ? 'text-clay-600' : a.tone === 'brass' ? 'text-brass-600' : 'text-pine-700')}>{a.count}</span>
                  <IcArrowLike />
                </button>
              ))}
            </div>
          </section>
        </Reveal>
      )}

      {/* priority tasks + coming up */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.28fr)_minmax(300px,0.9fr)] gap-4 mb-4">
        <Reveal className="min-w-0">
          <section className="card h-full min-w-0" aria-label="Priority tasks">
            <PanelHead title="Priority tasks" sub={data.mine ? 'Your focus list' : 'Active tasks on the register'} action="View all" to={() => nav({ name: 'tasks' })} />
            {data.myTasks.length === 0 ? (
              <EmptyState icon={<IcCheckSquare size={20} />} title="No active tasks" body="Tasks appear here, soonest due first." />
            ) : (
              <ul className="px-[18px] pb-2">
                {data.myTasks.map((t) => {
                  const done = t.status === 'Completed';
                  const due = dueLabel(t.dueDate);
                  return (
                    <li key={t.id} data-record={t.title} data-ref={t.ref} className="flex items-center gap-3 py-3 border-t border-line-soft">
                      <button role="checkbox" aria-checked={done} aria-label={`${done ? 'Reopen' : 'Complete'} task: ${t.title}`}
                        onClick={() => toggleTask(t.id, !done)}
                        className={cx('size-[18px] rounded-[5px] border-[1.5px] grid place-items-center shrink-0 cursor-pointer', done ? 'bg-[#10b68a] border-[#10b68a] text-white' : 'border-[#c7c5d7] bg-card')}>
                        {done && <IcCheck size={11} />}
                      </button>
                      <button data-open onClick={() => nav({ name: 'tasks', id: t.id })} className={cx('flex-1 min-w-0 text-left text-[12.5px] font-semibold truncate cursor-pointer', done ? 'line-through text-ink-faint' : 'text-ink')}>{t.title}</button>
                      {(t.priority === 'Urgent' || t.priority === 'Important') && !done && <span title={`${t.priority} priority`} className="size-[6px] rounded-full bg-[#e98a48] shrink-0" />}
                      <span className={cx('text-[10px] px-2 py-1 rounded-full whitespace-nowrap',
                        due.late ? 'bg-clay-100 text-clay-700' : due.today ? 'bg-pine-50 text-pine-700' : 'bg-pine-50 text-ink-faint')}>{due.t}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </Reveal>

        <Reveal delay={60} className="min-w-0">
          <section className="card h-full min-w-0" aria-label="Coming up">
            <PanelHead title="Coming up" sub="Meetings on your calendar" action="Calendar" to={() => nav({ name: 'calendar' })} />
            {data.next.length === 0 ? (
              <EmptyState icon={<IcCalendar size={20} />} title="Nothing scheduled" body="Upcoming meetings appear here with time and venue." />
            ) : (
              <ul className="px-[18px] pb-3">
                {data.next.slice(0, 3).map((m) => {
                  const d = new Date(m.date + 'T00:00:00');
                  return (
                    <li key={m.id} className="border-t border-line-soft">
                      <button data-record={m.title} data-open onClick={() => nav({ name: 'meeting', id: m.id })} className="w-full flex gap-3.5 py-3 text-left cursor-pointer">
                        <span className="w-12 h-[51px] rounded-[9px] bg-pine-50 text-pine-700 flex flex-col items-center justify-center shrink-0">
                          <span className="font-display font-extrabold text-[19px] leading-none">{String(d.getDate()).padStart(2, '0')}</span>
                          <span className="text-[8px] font-bold uppercase tracking-wider">{d.toLocaleDateString(undefined, { weekday: 'short' })}</span>
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[10px] text-ink-faint">{fmtTime12(m.startTime)} to {fmtTime12(m.endTime)}</span>
                          <span className="block text-[12px] font-semibold text-ink truncate my-1">{m.title}</span>
                          <span className="block text-[10px] text-ink-faint truncate">{m.venue}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </Reveal>
      </div>

      {/* awaiting decision (approvers) */}
      {canUser('approve') && data.myApprovals.length > 0 && (
        <Reveal>
          <section className="card mb-4" aria-label="Awaiting decision">
            <PanelHead title="Awaiting decision" sub="Documents waiting on you" action="Executive desk" to={() => nav({ name: 'desk-executive' })} />
            <div className="divide-y divide-line-soft border-t border-line-soft">
              {data.myApprovals.slice(0, 4).map((a) => (
                <button key={a.id} data-record={a.title} data-open onClick={() => nav({ name: 'documents', id: a.recordId })} className="w-full text-left px-4 py-3 hover:bg-pine-50/60 cursor-pointer flex items-center gap-3">
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13px] font-medium text-ink truncate">{a.title}</span>
                    <span className="text-[11px] text-ink-faint">Step {a.currentStep + 1} of {a.chain.length} · {a.chain[a.currentStep].role}</span>
                  </span>
                  <Chip meta={APPROVAL_META[a.overall]} />
                </button>
              ))}
            </div>
          </section>
        </Reveal>
      )}

      {/* recent documents, quick launch, workspace pulse */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        <Reveal className="min-w-0">
          <section className="card h-full min-w-0" aria-label="Recent documents">
            <PanelHead title="Recent documents" sub="Pick up where you left off" action="All files" to={() => nav({ name: 'documents' })} />
            {data.recentDocs.length === 0 ? (
              <EmptyState icon={<IcFile size={20} />} title="No documents yet" body="Upload or register a document and it will appear here." />
            ) : (
              <ul className="px-[18px] pb-3">
                {data.recentDocs.map((d) => {
                  const b = fileBadge(d.fileName, d.mime);
                  return (
                    <li key={d.id} className="border-t border-line-soft">
                      <button data-record={d.title} data-ref={d.fileNumber} data-open onClick={() => nav({ name: 'documents', id: d.id })} className="w-full flex items-center gap-2.5 py-2.5 text-left cursor-pointer min-w-0">
                        <span className={cx('w-[30px] h-8 rounded-[7px] grid place-items-center text-[9px] font-extrabold shrink-0', b.c)}>{b.t}</span>
                        <span className="min-w-0">
                          <span className="block text-[11.5px] font-semibold text-ink truncate">{d.title}</span>
                          <span className="block text-[10px] text-ink-faint mt-0.5">{d.fileNumber} · edited {relTime(d.updatedAt)}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </Reveal>

        <Reveal delay={60} className="min-w-0">
          <section className="card h-full min-w-0 hidden sm:block" aria-label="Quick launch">
            <PanelHead title="Quick launch" sub="Useful places, one click away" />
            <div className="px-[18px] pb-[18px] grid grid-cols-3 gap-2.5">
              {QUICK_LAUNCH.map((q) => (
                <button key={q.label} onClick={q.go} className="border border-line rounded-[10px] py-3 px-1.5 text-center bg-card hover:border-steel-300 hover:-translate-y-0.5 transition-all cursor-pointer min-w-0">
                  <span className={cx('size-[34px] rounded-[10px] mx-auto mb-2 grid place-items-center text-white', q.tone)}>{q.icon}</span>
                  <span className="text-[10px] font-semibold text-ink block truncate">{q.label}</span>
                </button>
              ))}
            </div>
            {canCreate && (
              <div className="px-[18px] pb-[18px] -mt-1">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-ink-faint mb-2">Create</p>
                <div className="flex flex-wrap gap-1.5">
                  {([['corr', 'Correspondence'], ['task', 'Task'], ['meeting', 'Meeting'], ['memo', 'Memo'], ['matter', 'Matter'], ['contact', 'Contact']] as [Exclude<QAKey, null>, string][]).map(([k, l]) => (
                    <button key={k} onClick={() => setQa(k)} className="px-2.5 py-1 rounded-full border border-line text-[11px] font-medium text-ink-soft hover:border-pine-400 hover:text-pine-700 cursor-pointer">{l}</button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </Reveal>

        <Reveal delay={120} className="min-w-0 md:col-span-2 xl:col-span-1">
          <section className="card h-full min-w-0" aria-label="Workspace pulse">
            <PanelHead title="Workspace pulse" sub="Recent activity" />
            {data.activity.length === 0 ? (
              <p className="px-[18px] pb-5 text-[12.5px] text-ink-faint">Activity will appear here as records are registered.</p>
            ) : (
              <ul className="px-[18px] pb-3">
                {data.activity.slice(0, 5).map((a, i) => (
                  <li key={a.id} className="flex gap-2.5 py-2.5 border-t border-line-soft">
                    <span className="size-[7px] rounded-full mt-1.5 shrink-0" style={{ background: ['#0bbd9b', '#8e0fef', '#f5a04f'][i % 3] }} />
                    <span className="min-w-0">
                      <span className="block text-[11px] font-semibold text-ink"><span>{a.userName}</span> · {a.action.toLowerCase()}</span>
                      <span className="block text-[10px] text-ink-faint truncate mt-0.5">{a.target} · {relTime(a.at)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </Reveal>
      </div>

      <QAHost open={qa} onClose={() => setQa(null)} />
    </div>
  );
}
