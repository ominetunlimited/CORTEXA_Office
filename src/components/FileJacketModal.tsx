import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { OpenInEditor } from './OpenInEditor';
import { Avatar, Chip, KV } from './ui';
import {
  CORR_STATUS_META,
  PRIORITY_META,
  SECURITY_META,
  type Correspondence,
} from '../lib/types';
import {
  GOVERNANCE_EVENT,
  addJacketMinute,
  clearKivEntry,
  loadGovernance,
  setKivEntry,
  type JacketMinute,
} from '../lib/governance';
import { ORG_BRANDING_EVENT, brandInitials, loadOrgBranding, resolveOrgLogo } from '../lib/org-branding';
import {
  REGISTRY_EVENT,
  addFolioToFolder,
  loadRegistry,
} from '../lib/registry-suite';
import {
  IcArchive,
  IcCalendar,
  IcChat,
  IcCheck,
  IcCheckSquare,
  IcClock,
  IcEye,
  IcFile,
  IcLock,
  IcPaperclip,
  IcRegistry,
  IcScan,
  IcSeal,
  IcSend,
  IcSpark,
  IcStamp,
  IcX,
} from './icons';
import { cx, dueLabel, fmtDate, fmtDateTime, relTime } from '../lib/utils';

const MINUTE_STAMPS: NonNullable<JacketMinute['stamp']>[] = [
  'Pls treat',
  'Vetted & recommended',
  'Approved for action',
  'KIV pending docs',
  'Noted for file',
  'Returned for clarity',
];

type LeftTab = 'minutes' | 'chat' | 'kiv';
type RightTab = 'document' | 'attachments' | 'details';

/* ==========================================================================
   SIGNATURE SCREEN A — THE DIGITAL FILE JACKET (SPLIT-VIEW)
   Mirrors a physical registry folder with the chronological Minute Sheet on
   the left and the Official Document / Scanned PDF on the right.
   ========================================================================== */
export function FileJacketModal({
  c,
  onClose,
  onRespond,
  onCreateTask,
  onArchive,
}: {
  c: Correspondence;
  onClose: () => void;
  onRespond?: () => void;
  onCreateTask?: () => void;
  onArchive?: () => void;
}) {
  const { db, me, org, users, departments, canUser, nav, addComment, updateCorrespondence, logEvent, toast } = useStore();
  const [gov, setGov] = useState(loadGovernance);
  const [leftTab, setLeftTab] = useState<LeftTab>('minutes');
  const [rightTab, setRightTab] = useState<RightTab>('document');
  const [mobilePane, setMobilePane] = useState<'left' | 'right'>('right');
  const [stamp, setStamp] = useState<JacketMinute['stamp']>('Pls treat');
  const [minuteText, setMinuteText] = useState('');
  const [chatText, setChatText] = useState('');
  const [kivDate, setKivDate] = useState(gov.kiv[c.id]?.bringUpDate ?? '');
  const [kivReason, setKivReason] = useState(gov.kiv[c.id]?.reason ?? '');
  const [aiBrief, setAiBrief] = useState<string[] | null>(null);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [redactedPreview, setRedactedPreview] = useState(false);
  const [registry, setRegistry] = useState(loadRegistry);
  const [targetFolderId, setTargetFolderId] = useState('');
  const [filedBadge, setFiledBadge] = useState<string | null>(null);

  const [brandTick, setBrandTick] = useState(0);
  const [linkDocId, setLinkDocId] = useState('');

  useEffect(() => {
    const sync = () => setGov(loadGovernance());
    const syncReg = () => setRegistry(loadRegistry());
    const syncBrand = () => setBrandTick((t) => t + 1);
    window.addEventListener(GOVERNANCE_EVENT, sync);
    window.addEventListener(REGISTRY_EVENT, syncReg);
    window.addEventListener(ORG_BRANDING_EVENT, syncBrand);
    return () => {
      window.removeEventListener(GOVERNANCE_EVENT, sync);
      window.removeEventListener(REGISTRY_EVENT, syncReg);
      window.removeEventListener(ORG_BRANDING_EVENT, syncBrand);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  void brandTick;
  const orgBrand = loadOrgBranding();
  const orgName = orgBrand.name || org?.name || 'CORTEXA Office';
  const orgLogo = resolveOrgLogo(org);

  const officer = users.find((u) => u.id === c.assignedTo);
  const dept = departments.find((d) => d.id === c.departmentId);
  const matter = db.matters.find((m) => m.id === c.matterId);
  const attachDocs = useMemo(() => db.documents.filter((d) => c.attachments.includes(d.id)), [db.documents, c.attachments]);
  const activeDoc = attachDocs.find((d) => d.id === selectedDocId) ?? attachDocs[0];
  const minutes = useMemo(() => gov.minutes.filter((m) => m.recordId === c.id), [gov.minutes, c.id]);
  const discussions = useMemo(() => db.comments.filter((x) => x.targetType === 'correspondence' && x.targetId === c.id), [db.comments, c.id]);
  const kiv = gov.kiv[c.id];
  const due = dueLabel(c.responseRequired ? c.responseDeadline : undefined);

  const isSecret = c.security === 'Highly Confidential';
  const aiBlockedByDlp = isSecret && gov.dlp.blockAiOnSecret;
  const aiBlockedByDept = Boolean(c.departmentId && gov.dlp.disabledAiDeptIds.includes(c.departmentId));
  const showWatermark = gov.dlp.watermarkDownloads || isSecret || c.security === 'Confidential';

  const handleAddMinute = (e: React.FormEvent) => {
    e.preventDefault();
    if (!me || !minuteText.trim()) return;
    addJacketMinute({
      recordId: c.id,
      orgId: me.orgId,
      deskLabel: me.title ? `Desk of ${me.title}` : me.role,
      authorId: me.id,
      authorName: me.name,
      authorTitle: me.title || me.role,
      stamp,
      body: minuteText.trim(),
    });
    logEvent('Recorded jacket minute', 'correspondence', `${c.ref} · ${stamp ?? 'Minute'}`);
    setMinuteText('');
    toast('Official minute stamped to File Jacket', 'success');
  };

  const handleSaveKiv = (e: React.FormEvent) => {
    e.preventDefault();
    if (!me || !kivDate) return;
    setKivEntry({
      recordId: c.id,
      orgId: me.orgId,
      bringUpDate: kivDate,
      reason: kivReason.trim() || 'Follow-up scheduled',
      setByName: me.name,
      setAt: new Date().toISOString(),
    });
    logEvent('Scheduled KIV / Bring-Up', 'correspondence', `${c.ref} · ${kivDate}`);
    toast(`Bring-Up reminder set for ${kivDate}`, 'success');
  };

  const generateDecisionBrief = () => {
    if (aiBlockedByDlp) {
      toast('Blocked by DLP policy: AI access is disabled on Highly Confidential / SECRET jackets.', 'error');
      return;
    }
    if (aiBlockedByDept) {
      toast('AI drafting is disabled for this department in Admin → AI Assistant.', 'error');
      return;
    }
    const bullets = [
      `Subject & Request: "${c.subject}" (${c.type}, ${c.priority} priority) from ${c.senderOrg || c.sender || c.recipient}.`,
      `Current Desk: Held by ${officer ? `${officer.name} (${officer.title})` : 'Unassigned Registry Desk'} · ${dept?.name ?? 'Central Registry'}.`,
      `SLA & Deadline: ${c.responseRequired && c.responseDeadline ? `${due.text} (due ${fmtDate(c.responseDeadline)})` : 'No statutory deadline logged.'}`,
      `Records & Minutes: ${attachDocs.length} attached document(s), ${minutes.length} formal minute(s), ${discussions.length} jacket note(s).`,
      `Recommended Action: ${minutes.length === 0 ? 'Review attached document and record an opening minute ("Pls treat" or "Vetted & recommended").' : `Continue routing from "${minutes[minutes.length - 1].stamp || 'latest minute'}" by ${minutes[minutes.length - 1].authorName}.`}`,
    ];
    setAiBrief(bullets);
    logEvent('Generated AI jacket brief (ai_assisted: true)', 'correspondence', `${c.ref} · cleared for ${c.security}`);
  };

  const orgFolders = useMemo(
    () => registry.folders.filter((f) => !me?.orgId || f.orgId === me.orgId),
    [registry.folders, me?.orgId],
  );

  const handleFileIntoFolder = () => {
    const fid = targetFolderId || orgFolders[0]?.id;
    if (!fid || !me) return;
    const folder = orgFolders.find((f) => f.id === fid);
    const folio = addFolioToFolder(fid, {
      direction: c.direction === 'incoming' ? 'IN' : 'OUT',
      title: c.subject,
      ref: c.ref,
      filedByName: me.name,
      linkedType: 'correspondence',
      linkedId: c.id,
      redacted: redactedPreview,
      redactionNote: redactedPreview ? 'Filed with redaction flag enabled' : undefined,
    });
    if (folio && folder) {
      const label = `Folio ${String(folio.folioNo).padStart(2, '0')} in ${folder.fileCode}`;
      setFiledBadge(label);
      logEvent('Filed record into registry jacket', 'correspondence', `${c.ref} → ${folder.fileCode} (Folio ${folio.folioNo})`);
      toast(`Stamped as ${label}`, 'success');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Digital File Jacket ${c.ref}`}
      className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 lg:p-6"
    >
      <div className="w-full max-w-[1440px] h-[94dvh] max-h-[94dvh] rounded-[20px] border border-line bg-paper shadow-2xl overflow-hidden flex flex-col">
        {/* Top File Jacket Bar */}
        <header className="px-4 sm:px-6 py-3.5 border-b border-line bg-card flex flex-wrap items-center gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="w-9 h-9 rounded-[10px] bg-pine-900 text-[#05e1f7] grid place-items-center shrink-0">
              <IcSeal size={17} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[12px] font-bold text-pine-700">{c.ref}</span>
                <Chip meta={CORR_STATUS_META[c.status]} />
                <Chip meta={SECURITY_META[c.security]} />
                {kiv && (
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-brass-100 text-brass-700 border border-brass-300 inline-flex items-center gap-1">
                    <IcCalendar size={10} /> BU {kiv.bringUpDate}
                  </span>
                )}
              </div>
              <h2 className="font-display font-bold text-[15px] sm:text-[16.5px] text-ink truncate mt-0.5">{c.subject}</h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" className="btn-ghost btn-sm" onClick={generateDecisionBrief}>
              <IcSpark size={13} /> 5-bullet brief
            </button>
            {onRespond && canUser('respond') && c.direction === 'incoming' && !['Responded', 'Closed', 'Archived'].includes(c.status) && (
              <button type="button" className="btn-primary btn-sm" onClick={onRespond}>
                <IcSend size={13} /> Respond
              </button>
            )}
            {onCreateTask && canUser('create') && (
              <button type="button" className="btn-ghost btn-sm hidden sm:inline-flex" onClick={onCreateTask}>
                <IcCheckSquare size={13} /> Task
              </button>
            )}
            {onArchive && canUser('archive') && !c.archived && (
              <button type="button" className="btn-ghost btn-sm !text-clay-600 hidden sm:inline-flex" onClick={onArchive}>
                <IcArchive size={13} />
              </button>
            )}
            <button type="button" className="btn-ghost btn-sm !px-2" onClick={onClose} aria-label="Close file jacket">
              <IcX size={16} />
            </button>
          </div>
        </header>

        {/* Mobile / Portrait Tablet Pane Switcher */}
        <div className="lg:hidden px-3 py-2 border-b border-line bg-surface-elevated/60 grid grid-cols-2 gap-1.5 shrink-0" role="tablist" aria-label="File jacket pane">
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'right'}
            onClick={() => setMobilePane('right')}
            className={cx(
              'min-h-[38px] rounded-[10px] text-[12px] font-medium transition-colors cursor-pointer border',
              mobilePane === 'right' ? 'bg-card border-pine-600/50 text-ink font-semibold shadow-sm' : 'border-transparent text-ink-soft',
            )}
          >
            Document &amp; Stamp
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'left'}
            onClick={() => setMobilePane('left')}
            className={cx(
              'min-h-[38px] rounded-[10px] text-[12px] font-medium transition-colors cursor-pointer border',
              mobilePane === 'left' ? 'bg-card border-pine-600/50 text-ink font-semibold shadow-sm' : 'border-transparent text-ink-soft',
            )}
          >
            Minutes &amp; KIV ({minutes.length})
          </button>
        </div>

        {/* Split-View Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(360px,0.92fr)_minmax(0,1.18fr)] lg:divide-x divide-line overflow-hidden">
          {/* ── LEFT PANE: Chronological Minute Sheet / Informal Discussion / KIV ── */}
          <section className={cx('flex flex-col min-h-0 bg-card/70', mobilePane !== 'left' && 'hidden lg:flex')}>
            <div className="px-4 py-2.5 border-b border-line-soft flex items-center justify-between gap-2 bg-surface-elevated/45 shrink-0">
              <div className="flex items-center gap-1">
                {([
                  ['minutes', `Minutes (${minutes.length})`],
                  ['chat', `Sidebar (${discussions.length})`],
                  ['kiv', kiv ? 'KIV · Set' : 'KIV / BU'],
                ] as [LeftTab, string][]).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setLeftTab(id)}
                    className={cx(
                      'px-2.5 py-1.5 rounded-[8px] text-[11.5px] font-medium cursor-pointer transition-colors',
                      leftTab === id ? 'bg-card border border-line text-ink font-semibold shadow-sm' : 'text-ink-soft hover:text-ink',
                    )}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <span className="font-mono text-[9.5px] text-ink-faint uppercase tracking-[0.08em] hidden sm:inline">
                Desk-to-desk
              </span>
            </div>

            {/* Optional AI Decision Brief card */}
            {aiBrief && (
              <div className="mx-4 mt-3 rounded-xl border border-brass-300 bg-brass-50/75 p-3 text-[12px] space-y-1.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-brass-700 inline-flex items-center gap-1.5">
                    <IcSpark size={12} /> Decision Brief · ai_assisted: true
                  </span>
                  <button type="button" onClick={() => setAiBrief(null)} className="text-ink-faint hover:text-ink cursor-pointer" aria-label="Dismiss brief">
                    <IcX size={12} />
                  </button>
                </div>
                <ul className="list-disc pl-4 space-y-1 text-ink-soft">
                  {aiBrief.map((b, i) => <li key={i}>{b}</li>)}
                </ul>
                <p className="text-[10.5px] text-ink-faint">Human-in-the-loop: Review before signing any official minute.</p>
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
              {leftTab === 'minutes' && (
                <>
                  <div className="rounded-xl border border-line-soft bg-surface-elevated/40 px-3 py-2 text-[11.5px] text-ink-soft flex items-center justify-between gap-2">
                    <span className="truncate">
                      <strong className="text-ink">Current Desk:</strong> {officer ? `${officer.name} (${officer.title})` : 'Central Registry Desk'}
                    </span>
                    <Chip meta={PRIORITY_META[c.priority]} />
                  </div>

                  {minutes.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-line p-6 text-center text-[12.5px] text-ink-faint">
                      <span className="inline-block mb-1.5 text-ink-faint"><IcStamp size={18} /></span>
                      <p>No formal minutes stamped yet on this File Jacket.</p>
                      <p className="text-[11.5px] mt-1">Record an opening instruction below with your official signature stamp.</p>
                    </div>
                  ) : (
                    <ol className="space-y-2.5">
                      {minutes.map((m, idx) => (
                        <li key={m.id} className="rounded-xl border border-line bg-card p-3.5 space-y-1.5 shadow-sm">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-5 h-5 rounded-full bg-pine-900 text-[#05e1f7] font-mono text-[10px] font-bold grid place-items-center shrink-0">
                                {idx + 1}
                              </span>
                              <span className="text-[12px] font-semibold text-ink truncate">{m.authorName}</span>
                              <span className="text-[10.5px] text-ink-faint truncate hidden sm:inline">· {m.deskLabel}</span>
                            </div>
                            <span className="font-mono text-[10px] text-ink-faint shrink-0">{fmtDateTime(m.at)}</span>
                          </div>
                          {m.stamp && (
                            <span className="inline-block font-mono text-[9.5px] uppercase tracking-[0.08em] px-2 py-0.5 rounded bg-pine-50 text-pine-700 border border-pine-200 font-semibold">
                              {m.stamp}
                            </span>
                          )}
                          <p className="text-[13px] font-doc leading-relaxed text-ink whitespace-pre-wrap">{m.body}</p>
                        </li>
                      ))}
                    </ol>
                  )}
                </>
              )}

              {leftTab === 'chat' && (
                <div className="space-y-2.5">
                  <div className="rounded-xl border border-line-soft bg-surface-elevated/40 px-3 py-2 text-[11.5px] text-ink-faint flex items-center gap-2">
                    <IcChat size={13} className="text-pine-600 shrink-0" />
                    Informal jacket-linked thread for debating edits before stamping a formal Minute.
                  </div>
                  {discussions.length === 0 && (
                    <p className="text-[12.5px] text-ink-faint py-4 text-center">No sidebar notes yet.</p>
                  )}
                  {discussions.map((cm) => {
                    const u = users.find((x) => x.id === cm.userId);
                    return (
                      <div key={cm.id} className="rounded-xl border border-line bg-card px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          {u && <Avatar name={u.name} color={u.color} size={20} photo={u.photo} />}
                          <span className="text-[12px] font-semibold text-ink">{u?.name ?? 'Unknown'}</span>
                          <span className="text-[10px] font-mono text-ink-faint ml-auto">{relTime(cm.at)}</span>
                        </div>
                        <p className="text-[12.5px] text-ink-soft mt-1.5 leading-relaxed">{cm.text}</p>
                      </div>
                    );
                  })}
                </div>
              )}

              {leftTab === 'kiv' && (
                <form onSubmit={handleSaveKiv} className="space-y-3">
                  <div className="rounded-xl border border-line-soft bg-surface-elevated/40 p-3.5 text-[12px] text-ink-soft leading-relaxed">
                    <strong className="text-ink">Keep In View (KIV) &amp; Bring-Up (BU)</strong> schedules this File Jacket to resurface on your Desk automatically on the date you choose.
                  </div>
                  {kiv && (
                    <div className="rounded-xl border border-brass-300 bg-brass-50/70 p-3 flex items-start justify-between gap-2 text-[12px]">
                      <div>
                        <p className="font-semibold text-brass-700 inline-flex items-center gap-1.5">
                          <IcClock size={12} /> Scheduled Bring-Up: {kiv.bringUpDate}
                        </p>
                        <p className="text-ink-soft mt-0.5">{kiv.reason} · set by {kiv.setByName}</p>
                      </div>
                      <button type="button" className="btn-ghost btn-sm !text-clay-600" onClick={() => { clearKivEntry(c.id); setKivDate(''); setKivReason(''); toast('KIV cleared', 'info'); }}>
                        Clear
                      </button>
                    </div>
                  )}
                  <label className="block space-y-1">
                    <span className="label">Bring-Up (BU) date</span>
                    <input type="date" className="input" value={kivDate} onChange={(e) => setKivDate(e.target.value)} required />
                  </label>
                  <label className="block space-y-1">
                    <span className="label">Reason / Trigger</span>
                    <textarea className="textarea" rows={3} placeholder="e.g. Awaiting vendor tax clearance certificate before advancing…" value={kivReason} onChange={(e) => setKivReason(e.target.value)} />
                  </label>
                  <button type="submit" className="btn-primary btn-sm">
                    <IcCheck size={13} /> Save Bring-Up date
                  </button>
                </form>
              )}
            </div>

            {/* Composer Footer (Left Pane) */}
            {leftTab === 'minutes' && (
              <form onSubmit={handleAddMinute} className="p-3.5 border-t border-line bg-card space-y-2 shrink-0">
                <div className="flex flex-wrap gap-1">
                  {MINUTE_STAMPS.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStamp(st)}
                      className={cx(
                        'px-2 py-1 rounded-md text-[10.5px] font-medium border cursor-pointer transition-colors',
                        stamp === st ? 'bg-pine-900 text-white border-pine-900' : 'border-line text-ink-soft hover:text-ink',
                      )}
                    >
                      {st}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <textarea
                    rows={2}
                    className="input flex-1 !py-2 resize-none"
                    placeholder="Write official minute instruction…"
                    value={minuteText}
                    onChange={(e) => setMinuteText(e.target.value)}
                  />
                  <button type="submit" className="btn-primary shrink-0 self-end !h-10" disabled={!minuteText.trim()}>
                    <IcStamp size={14} /> Stamp
                  </button>
                </div>
              </form>
            )}

            {leftTab === 'chat' && (
              <div className="p-3.5 border-t border-line bg-card flex gap-2 shrink-0">
                <input
                  className="input flex-1"
                  placeholder="Quick note to colleagues on this jacket…"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && chatText.trim()) { addComment('correspondence', c.id, chatText.trim()); setChatText(''); } }}
                />
                <button type="button" className="btn-ghost" onClick={() => { if (chatText.trim()) { addComment('correspondence', c.id, chatText.trim()); setChatText(''); } }}>
                  Post
                </button>
              </div>
            )}
          </section>

          {/* ── RIGHT PANE: Official Document / Scanned PDF & Metadata ── */}
          <section className={cx('flex flex-col min-h-0 bg-surface-elevated/35', mobilePane !== 'right' && 'hidden lg:flex')}>
            <div className="px-4 py-2.5 border-b border-line-soft flex items-center justify-between gap-2 bg-surface-elevated/60 shrink-0">
              <div className="flex items-center gap-1">
                {([
                  ['document', 'Official document'],
                  ['attachments', `Attachments (${attachDocs.length})`],
                  ['details', 'Registry details'],
                ] as [RightTab, string][]).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setRightTab(id)}
                    className={cx(
                      'px-2.5 py-1.5 rounded-[8px] text-[11.5px] font-medium cursor-pointer transition-colors',
                      rightTab === id ? 'bg-card border border-line text-ink font-semibold shadow-sm' : 'text-ink-soft hover:text-ink',
                    )}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  aria-pressed={redactedPreview}
                  onClick={() => setRedactedPreview((v) => !v)}
                  className={cx(
                    'px-2 py-1 rounded-[7px] text-[10.5px] font-mono border cursor-pointer transition-colors inline-flex items-center gap-1',
                    redactedPreview
                      ? 'bg-ink text-paper border-ink font-semibold'
                      : 'border-line text-ink-soft hover:text-ink bg-card',
                  )}
                  title="Preview blackened redaction copy for public or FOI release"
                >
                  <IcEye size={11} /> {redactedPreview ? 'Redacted copy' : 'Redact preview'}
                </button>
                {aiBlockedByDlp && (
                  <span className="font-mono text-[10px] text-clay-600 hidden sm:inline-flex items-center gap-1">
                    <IcLock size={11} /> DLP: AI blocked
                  </span>
                )}
              </div>
            </div>

            {/* Compact File-into-Jacket / Stamp Folio Bar */}
            {orgFolders.length > 0 && (
              <div className="px-4 py-2 border-b border-line-soft bg-card/60 flex flex-wrap items-center gap-2 text-[11.5px] shrink-0">
                <span className="inline-flex items-center gap-1 text-ink-soft font-medium shrink-0">
                  <IcRegistry size={13} className="text-pine-600" /> File into jacket:
                </span>
                <select
                  aria-label="Select registry folder"
                  className="input !h-7 !py-0 !text-[11.5px] !w-auto max-w-[230px]"
                  value={targetFolderId || orgFolders[0]?.id || ''}
                  onChange={(e) => setTargetFolderId(e.target.value)}
                >
                  {orgFolders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.fileCode} ({f.volume}) — {f.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn-ghost btn-sm !h-7 !text-[11px]"
                  onClick={handleFileIntoFolder}
                >
                  <IcStamp size={11} /> Stamp folio
                </button>
                {filedBadge && (
                  <span className="font-mono text-[10px] text-moss-700 bg-moss-50 border border-moss-600/30 px-2 py-0.5 rounded inline-flex items-center gap-1">
                    <IcCheck size={10} /> {filedBadge}
                  </span>
                )}
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
              {rightTab === 'document' && (
                <div className="relative mx-auto max-w-[740px] rounded-[14px] border border-line shadow-lg doc-canvas p-6 sm:p-9 overflow-hidden">
                  {/* Anti-leak diagonal viewer watermark */}
                  {showWatermark && me && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none select-none absolute inset-0 overflow-hidden opacity-[0.06] flex flex-col justify-around -rotate-12 scale-125"
                    >
                      {[0, 1, 2, 3].map((row) => (
                        <p key={row} className="font-mono text-[11px] font-bold tracking-[0.14em] uppercase whitespace-nowrap text-center">
                          {c.security} · {me.name} · {fmtDateTime(new Date().toISOString())} · {orgName}
                        </p>
                      ))}
                    </div>
                  )}

                  {/* Institutional Letterhead */}
                  {orgBrand.placements.reports !== false && (
                    <header className="relative flex items-center gap-3 pb-4 mb-5 border-b-2" style={{ borderColor: orgBrand.accent }}>
                      <span className="w-11 h-11 rounded-lg bg-white border border-line grid place-items-center overflow-hidden shrink-0 font-display font-bold text-[13px]" style={{ color: orgBrand.accent }}>
                        {orgLogo ? <img src={orgLogo} alt={orgName} className="w-full h-full object-contain p-1" /> : brandInitials(orgName)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-display font-bold text-[15px] leading-tight truncate">{orgName}</p>
                        <p className="font-mono text-[10px] opacity-65 tracking-[0.08em] uppercase">{dept?.name ?? 'Central Registry'} · Official File Copy</p>
                      </div>
                      <span className="font-mono text-[10px] opacity-70 text-right shrink-0">
                        {c.ref}<br />{fmtDate(c.dateOfLetter)}
                      </span>
                    </header>
                  )}

                  {/* Redacted Copy Banner */}
                  {redactedPreview && (
                    <div className="relative mb-4 rounded-lg border-2 border-ink bg-ink text-paper px-3.5 py-2 flex items-center justify-between gap-2 font-mono text-[10.5px] uppercase tracking-[0.12em]">
                      <span>REDACTED COPY — Public / External Release Preview</span>
                      <span>Sensitive fields masked</span>
                    </div>
                  )}

                  <div className="relative space-y-4 font-doc">
                    <div className="text-[12.5px] opacity-80 space-y-0.5">
                      <p>
                        <strong>{c.direction === 'incoming' ? 'From:' : 'To:'}</strong>{' '}
                        <span className={cx(redactedPreview && 'bg-ink text-ink select-none rounded-[2px] px-1')}>
                          {c.direction === 'incoming' ? c.sender ?? '—' : c.recipient}{(c.direction === 'incoming' ? c.senderOrg : c.recipientOrg) ? `, ${c.direction === 'incoming' ? c.senderOrg : c.recipientOrg}` : ''}
                        </span>
                      </p>
                      {c.externalRef && (
                        <p>
                          <strong>External Ref:</strong>{' '}
                          <span className={cx('font-mono', redactedPreview && 'bg-ink text-ink select-none rounded-[2px] px-1')}>{c.externalRef}</span>
                        </p>
                      )}
                      <p><strong>Date Received:</strong> {fmtDateTime(c.dateReceived)}</p>
                    </div>

                    <h3 className="font-display font-bold text-[18px] leading-snug pt-2 border-t border-line-soft">
                      {c.subject}
                    </h3>

                    {c.ocrText ? (
                      <div className="space-y-2">
                        <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-brass-700 inline-flex items-center gap-1">
                          <IcScan size={11} /> Scanned PDF · OCR searchable text
                        </p>
                        <p className={cx('text-[14px] leading-[1.82] whitespace-pre-wrap', redactedPreview && 'relative')}>
                          {redactedPreview ? (
                            c.ocrText.split(/(\s+)/).map((tok, i) =>
                              tok.trim().length > 0 && (i % 9 === 0 || /\d{4,}|@|₦|\$/.test(tok)) ? (
                                <span key={i} className="bg-ink text-ink select-none rounded-[2px] px-0.5">{tok}</span>
                              ) : (
                                <React.Fragment key={i}>{tok}</React.Fragment>
                              ),
                            )
                          ) : c.ocrText}
                        </p>
                      </div>
                    ) : c.notes ? (
                      <p className="text-[14px] leading-[1.82] whitespace-pre-wrap">
                        {redactedPreview ? (
                          c.notes.split(/(\s+)/).map((tok, i) =>
                            tok.trim().length > 0 && (i % 9 === 0 || /\d{4,}|@|₦|\$/.test(tok)) ? (
                              <span key={i} className="bg-ink text-ink select-none rounded-[2px] px-0.5">{tok}</span>
                            ) : (
                              <React.Fragment key={i}>{tok}</React.Fragment>
                            ),
                          )
                        ) : c.notes}
                      </p>
                    ) : (
                      <p className="text-[13.5px] opacity-65 italic">
                        No body transcript attached yet. Use Attachments to inspect the original scanned PDF or open it inside the CORTEXA document engine.
                      </p>
                    )}

                    {activeDoc && (
                      <div className="pt-4 mt-4 border-t border-line-soft flex flex-wrap items-center justify-between gap-2 font-sans">
                        <span className="inline-flex items-center gap-2 text-[12px]">
                          <IcFile size={14} className="text-pine-600" />
                          <strong>{activeDoc.title}</strong>
                          <span className="font-mono text-[10.5px] opacity-65">{activeDoc.fileNumber}</span>
                        </span>
                        <OpenInEditor docId={activeDoc.id} />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {rightTab === 'attachments' && (
                <div className="max-w-xl mx-auto space-y-3">
                  {canUser('create') && (() => {
                    const linkableDocs = db.documents.filter((d) => d.orgId === me?.orgId && !d.archived && !c.attachments.includes(d.id));
                    return (
                      <div className="card p-3 flex flex-wrap items-center gap-2">
                        <select
                          aria-label="Link existing document to jacket"
                          className="input !h-8 !text-[12px] flex-1 min-w-[200px]"
                          value={linkDocId}
                          onChange={(e) => setLinkDocId(e.target.value)}
                        >
                          <option value="">Link an existing document to this jacket…</option>
                          {linkableDocs.map((ld) => (
                            <option key={ld.id} value={ld.id}>{ld.fileNumber} — {ld.title} ({ld.category})</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          disabled={!linkDocId}
                          onClick={() => {
                            const doc = db.documents.find((x) => x.id === linkDocId);
                            if (!doc) return;
                            updateCorrespondence(c.id, { attachments: [...c.attachments, doc.id] }, `Linked document ${doc.fileNumber}`);
                            logEvent('Linked document to file jacket', 'correspondence', `${c.ref} ← ${doc.fileNumber}`);
                            toast(`Linked ${doc.fileNumber} to ${c.ref}.`, 'success');
                            setLinkDocId('');
                          }}
                        >
                          <IcPaperclip size={12} /> Link
                        </button>
                      </div>
                    );
                  })()}
                  {attachDocs.length === 0 ? (
                    <div className="card p-8 text-center text-[13px] text-ink-faint">
                      No supporting documents attached yet. Link any document from the repository above to review it side-by-side.
                    </div>
                  ) : (
                    attachDocs.map((doc) => (
                      <div key={doc.id} className={cx('card p-3.5 flex flex-wrap items-center gap-3', activeDoc?.id === doc.id && 'border-pine-600/60')}>
                        <button
                          type="button"
                          onClick={() => { setSelectedDocId(doc.id); setRightTab('document'); }}
                          className="flex-1 min-w-[180px] flex items-center gap-3 text-left cursor-pointer"
                        >
                          <IcPaperclip size={16} className="text-pine-600 shrink-0" />
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-ink truncate">{doc.title}</p>
                            <p className="text-[11px] font-mono text-ink-faint">{doc.fileNumber} · {doc.category}</p>
                          </div>
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <OpenInEditor docId={doc.id} />
                          <button type="button" className="btn-ghost btn-sm" onClick={() => { onClose(); nav({ name: 'documents', id: doc.id }); }}>
                            Open
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {rightTab === 'details' && (
                <div className="max-w-xl mx-auto card p-4">
                  <KV k="Permanent ref" v={c.ref} mono />
                  <KV k="Direction" v={c.direction === 'incoming' ? 'Incoming' : 'Outgoing'} />
                  <KV k="Type" v={c.type} />
                  <KV k="Department" v={dept?.name ?? 'Central Registry'} />
                  <KV k="Assigned officer" v={officer?.name ?? 'Unassigned'} />
                  <KV k="Classification" v={c.security} />
                  <KV k="Response SLA" v={c.responseRequired && c.responseDeadline ? `${fmtDate(c.responseDeadline)} (${due.text})` : 'Not required'} />
                  <KV k="Linked matter" v={matter ? <button type="button" className="text-pine-700 hover:underline cursor-pointer" onClick={() => { onClose(); nav({ name: 'matter', id: matter.id }); }}>{matter.fileNumber} · {matter.title}</button> : 'Unlinked'} />
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
