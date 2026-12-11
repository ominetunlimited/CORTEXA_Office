import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { Field, Modal, EmptyState, Tabs } from '../components/ui';
import { IcPlus, IcCheck } from '../components/icons';
import { fmtDate, fmtDateTime, cx } from '../lib/utils';
import * as wf from '../lib/wf-service';
import { STEP_KINDS, STEP_HELP, type WfDefinition, type WfInstance, type WfInbox, type WfRole, type WfStepDraft, type WfEvent, type StepKind } from '../lib/wf-service';

/* Pipelines: an organisation designs a routing once (for example "Outgoing letter"), then runs it on a document.
   Each step names a role, an office or one officer. Every action is recorded; the database enforces who may act. */

const STATE_TONE: Record<string, string> = {
  Running: 'bg-pine-50 text-pine-700 border-pine-100', Completed: 'bg-moss-100 text-moss-700 border-moss-100', Rejected: 'bg-clay-100 text-clay-700 border-clay-100',
  Returned: 'bg-brass-100 text-brass-700 border-brass-100', Cancelled: 'bg-paper text-ink-faint border-line',
};
const Pill = ({ t }: { t: string }) => <span className={cx('inline-block text-[11px] px-1.5 py-0.5 rounded border', STATE_TONE[t] ?? 'bg-paper text-ink-soft border-line')}>{t}</span>;

export function WorkflowsView() {
  const { me, backend, canUser, db, users, toast } = useStore();
  const orgId = me?.orgId ?? '';
  const [tab, setTab] = useState('mine');
  const [defs, setDefs] = useState<WfDefinition[]>([]);
  const [inst, setInst] = useState<WfInstance[]>([]);
  const [inbox, setInbox] = useState<WfInbox[]>([]);
  const [roles, setRoles] = useState<WfRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [acting, setActing] = useState<{ t: WfInbox; outcome: 'Complete' | 'Reject' | 'Return' } | null>(null);
  const [designing, setDesigning] = useState<WfDefinition | 'new' | null>(null);
  const [starting, setStarting] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const isAdmin = canUser('manageOrg');
  const name = (id?: string) => users.find((u) => u.id === id)?.name ?? 'Unknown';

  const load = useCallback(async () => {
    if (!backend || !orgId) return;
    const [d, i, m, r] = await Promise.all([wf.listDefinitions(orgId), wf.listInstances(orgId), wf.myTasks(orgId), wf.listRoles(orgId)]);
    const bad = [d, i, m, r].find((x) => !x.ok);
    setLoadError(bad ? bad.error ?? 'Could not load pipelines.' : null);
    if (d.ok && d.data) setDefs(d.data);
    if (i.ok && i.data) setInst(i.data);
    if (m.ok && m.data) setInbox(m.data);
    if (r.ok && r.data) setRoles(r.data);
    setLoading(false);
  }, [backend, orgId]);
  useEffect(() => { void load(); const t = window.setInterval(() => void load(), 30000); return () => window.clearInterval(t); }, [load]);

  const run = async (p: Promise<{ ok: boolean; error?: string }>, okMsg: string) => {
    const r = await p;
    if (!r.ok) { toast(r.error ?? 'That did not work.', 'error'); await load(); return false; }
    toast(okMsg, 'success'); await load(); return true;
  };

  if (!backend) return (
    <div className="card p-6"><EmptyState icon={<IcCheck size={20} />} title="Pipelines run on the live server"
      body="Routing pipelines depend on server-side rules (who may act, in what order), so they are not simulated in demo mode. They become available as soon as this workspace is connected to its backend." /></div>
  );

  const activeDefs = defs.filter((d) => d.status === 'Active');
  const running = inst.filter((i) => i.status === 'Running');
  const mineStarted = inst.filter((i) => i.startedBy === me?.id);

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 flex-wrap">
        <div className="flex-1 min-w-[240px]">
          <h2 className="font-display font-bold text-[18px] text-ink">Pipelines</h2>
          <p className="text-[12.5px] text-ink-soft">Route a document through a fixed series of steps: review, action, sign-off and notification. Each step records who did what and when.</p>
        </div>
        <button className="btn-primary" onClick={() => setStarting(true)} disabled={activeDefs.length === 0} title={activeDefs.length === 0 ? 'No active pipeline yet' : undefined}><IcPlus size={14} /> Start a pipeline</button>
      </div>
      {loadError && <div role="alert" className="card p-3 text-[12.5px] text-clay-700 border-clay-100">{loadError} <button className="underline ml-1" onClick={() => void load()}>Try again</button></div>}
      <Tabs active={tab} onChange={setTab} tabs={[
        { id: 'mine', label: 'Waiting for me', count: inbox.length },
        { id: 'all', label: 'Running and history', count: running.length },
        { id: 'designs', label: 'Pipeline designs', count: defs.length },
      ]} />
      {loading ? <p className="text-[12.5px] text-ink-faint" role="status">Loading pipelines...</p> : tab === 'mine' ? (
        inbox.length === 0 ? <div className="card"><EmptyState icon={<IcCheck size={20} />} title="Nothing is waiting for you" body="When a pipeline reaches a step assigned to you, your office or your role, it appears here and you are notified." /></div> : (
          <div className="space-y-2">
            {inbox.map((t) => (
              <section key={t.taskId} className="card p-3" data-task={t.stepName}>
                <div className="flex items-start gap-3 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold text-ink">{t.title} <span className="ref text-ink-faint ml-1">{t.ref}</span></p>
                    <p className="text-[12px] text-ink-soft">{t.pipeline} · step {t.stepNo}: <b>{t.stepName}</b> ({t.kind}) · started by {name(t.startedBy)}</p>
                    {t.dueAt && <p className={cx('text-[11.5px]', new Date(t.dueAt) < new Date() ? 'text-clay-600' : 'text-ink-faint')}>Due {fmtDate(t.dueAt)}</p>}
                    <p className="text-[11.5px] text-ink-faint mt-0.5">{STEP_HELP[t.kind]}</p>
                  </div>
                  <div className="flex gap-1 flex-wrap">
                    <button className="btn-ghost btn-sm" onClick={() => setOpen(t.instanceId)}>History</button>
                    <button className="btn-ghost btn-sm" onClick={() => setActing({ t, outcome: 'Return' })}>Return</button>
                    {t.kind === 'Sign-off' && <button className="btn-ghost btn-sm" onClick={() => setActing({ t, outcome: 'Reject' })}>Reject</button>}
                    <button className="btn-primary btn-sm" onClick={() => setActing({ t, outcome: 'Complete' })}>{t.kind === 'Sign-off' ? 'Sign off' : 'Complete'}</button>
                  </div>
                </div>
              </section>
            ))}
          </div>
        )
      ) : tab === 'all' ? (
        inst.length === 0 ? <div className="card"><EmptyState icon={<IcPlus size={20} />} title="No pipelines have been run" body="Start a pipeline on a document to see its progress here." /></div> : (
          <div className="space-y-2">
            {inst.map((i) => (
              <section key={i.id} className="card p-3" data-instance={i.ref}>
                <div className="flex items-start gap-3 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold text-ink">{i.title} <span className="ref text-ink-faint ml-1">{i.ref}</span> <Pill t={i.status} /></p>
                    <p className="text-[12px] text-ink-soft">{i.definitionName} · started {fmtDate(i.startedAt)} by {name(i.startedBy)}</p>
                    <ol className="flex flex-wrap gap-1.5 mt-2" aria-label="Steps">
                      {i.tasks.map((t) => (
                        <li key={t.id} className={cx('text-[11px] px-1.5 py-0.5 rounded border', t.state === 'Pending' ? 'bg-pine-50 border-pine-100 text-pine-700 font-semibold' : t.state === 'Completed' ? 'bg-moss-100 border-moss-100 text-moss-700' : t.state === 'Rejected' || t.state === 'Returned' ? 'bg-clay-100 border-clay-100 text-clay-700' : 'bg-paper border-line text-ink-faint')}>
                          {t.stepNo}. {t.name} <span className="opacity-70">({t.state})</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                  <div className="flex gap-1">
                    <button className="btn-ghost btn-sm" onClick={() => setOpen(i.id)}>History</button>
                    {i.status === 'Running' && (i.startedBy === me?.id || isAdmin) && <button className="btn-ghost btn-sm" onClick={() => { if (window.confirm('Cancel this pipeline? Open steps will be stopped.')) void run(wf.cancelPipeline(i.id), 'Pipeline cancelled.'); }}>Cancel</button>}
                  </div>
                </div>
              </section>
            ))}
            {mineStarted.length === 0 && <p className="text-[11.5px] text-ink-faint">You can see pipelines you started, steps assigned to you, and anything you acted on. Administrators and auditors see all.</p>}
          </div>
        )
      ) : (
        <div className="space-y-2">
          {isAdmin && <div className="flex justify-end"><button className="btn-primary btn-sm" onClick={() => setDesigning('new')}><IcPlus size={14} /> New pipeline</button></div>}
          {defs.length === 0 ? <div className="card"><EmptyState icon={<IcPlus size={20} />} title="No pipelines designed yet" body={isAdmin ? 'Design the first pipeline, for example Outgoing letter: Registry check, Executive sign-off, Notify the sender.' : 'An administrator designs pipelines for the organisation.'} /></div> : defs.map((d) => (
            <section key={d.id} className="card p-3" data-pipeline={d.name}>
              <div className="flex items-start gap-3 flex-wrap">
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-semibold text-ink">{d.name} <span className={cx('text-[11px] px-1.5 py-0.5 rounded border ml-1', d.status === 'Active' ? STATE_TONE.Completed : 'bg-paper text-ink-faint border-line')}>{d.status}</span></p>
                  {d.description && <p className="text-[12px] text-ink-soft">{d.description}</p>}
                  <ol className="mt-1.5 text-[12px] text-ink-soft space-y-0.5">
                    {d.steps.map((s, k) => <li key={k}>{k + 1}. {s.name} <span className="text-ink-faint">({s.kind}; {describe(s, roles, db.offices, users)}{s.slaDays ? `; ${s.slaDays} day${s.slaDays > 1 ? 's' : ''}` : ''})</span></li>)}
                  </ol>
                </div>
                {isAdmin && d.status !== 'Retired' && (
                  <div className="flex gap-1 flex-wrap">
                    <button className="btn-ghost btn-sm" onClick={() => setDesigning(d)}>Edit</button>
                    {d.status !== 'Active' && <button className="btn-primary btn-sm" onClick={() => void run(wf.setDefinitionStatus(d, 'Active'), 'Pipeline activated.')}>Activate</button>}
                    {d.status === 'Active' && <button className="btn-ghost btn-sm" onClick={() => void run(wf.setDefinitionStatus(d, 'Draft'), 'Pipeline set back to draft.')}>Pause</button>}
                    <button className="btn-ghost btn-sm" onClick={() => { if (window.confirm('Retire this pipeline? It cannot be reopened. Running work is not affected.')) void run(wf.setDefinitionStatus(d, 'Retired'), 'Pipeline retired.'); }}>Retire</button>
                  </div>
                )}
              </div>
            </section>
          ))}
        </div>
      )}

      {acting && <ActModal a={acting} onClose={() => setActing(null)} onDone={async (c) => { const ok = await run(wf.actOnTask(acting.t.taskId, acting.t.rowVersion, acting.outcome, c), acting.outcome === 'Complete' ? 'Step completed.' : acting.outcome === 'Return' ? 'Step returned.' : 'Rejected.'); if (ok) setActing(null); }} />}
      {designing && <DesignModal def={designing === 'new' ? undefined : designing} roles={roles} onClose={() => setDesigning(null)} onSave={async (v) => { const ok = await run(wf.saveDefinition(orgId, v), 'Pipeline saved.'); if (ok) setDesigning(null); }} />}
      {starting && <StartModal defs={activeDefs} onClose={() => setStarting(false)} onStart={async (d, doc, due) => { const ok = await run(wf.startPipeline(d, doc, due), 'Pipeline started.'); if (ok) { setStarting(false); setTab('all'); } }} />}
      {open && <HistoryModal id={open} onClose={() => setOpen(null)} name={name} />}
    </div>
  );
}

function describe(s: WfStepDraft, roles: WfRole[], offices: { id: string; name: string }[], users: { id: string; name: string }[]) {
  if (s.assigneeKind === 'role') return `role: ${roles.find((r) => r.key === s.role)?.name ?? s.role}`;
  if (s.assigneeKind === 'office') return `office: ${offices.find((o) => o.id === s.officeId)?.name ?? 'office'}`;
  return `officer: ${users.find((u) => u.id === s.userId)?.name ?? 'officer'}`;
}

function ActModal({ a, onClose, onDone }: { a: { t: WfInbox; outcome: 'Complete' | 'Reject' | 'Return' }; onClose: () => void; onDone: (c?: string) => Promise<void> }) {
  const [c, setC] = useState(''); const [busy, setBusy] = useState(false);
  const need = a.outcome !== 'Complete';
  const verb = a.outcome === 'Complete' ? (a.t.kind === 'Sign-off' ? 'Sign off' : 'Complete step') : a.outcome === 'Return' ? 'Return' : 'Reject';
  return (
    <Modal open onClose={onClose} title={`${verb}: ${a.t.stepName}`} subtitle={`${a.t.title} (${a.t.ref})`}
      footer={<><button className="btn-ghost" onClick={onClose}>Close</button><button className="btn-primary" disabled={busy || (need && !c.trim())} onClick={async () => { setBusy(true); await onDone(c.trim() || undefined); setBusy(false); }}>{verb}</button></>}>
      <Field label={need ? 'Reason (required)' : 'Note (optional)'} req={need} hint={a.outcome === 'Return' ? 'The previous step reopens; from the first step the pipeline goes back to whoever started it.' : undefined}>
        <textarea className="input min-h-[90px]" value={c} maxLength={2000} onChange={(e) => setC(e.target.value)} />
      </Field>
    </Modal>
  );
}

function StartModal({ defs, onClose, onStart }: { defs: WfDefinition[]; onClose: () => void; onStart: (d: string, doc: string, due?: string) => Promise<void> }) {
  const { db, me } = useStore();
  const docs = useMemo(() => db.documents.filter((d) => d.orgId === me?.orgId && d.status !== 'Archived').sort((a, b) => a.title.localeCompare(b.title)), [db.documents, me]);
  const [d, setD] = useState(defs[0]?.id ?? ''); const [doc, setDoc] = useState(''); const [due, setDue] = useState(''); const [busy, setBusy] = useState(false);
  const chosen = defs.find((x) => x.id === d);
  return (
    <Modal open onClose={onClose} title="Start a pipeline" subtitle="Choose the pipeline and the document to route."
      footer={<><button className="btn-ghost" onClick={onClose}>Close</button><button className="btn-primary" disabled={busy || !d || !doc} onClick={async () => { setBusy(true); await onStart(d, doc, due ? new Date(due + 'T23:59:00').toISOString() : undefined); setBusy(false); }}>Start</button></>}>
      <div className="space-y-3">
        <Field label="Pipeline" req><select className="input" value={d} onChange={(e) => setD(e.target.value)}>{defs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        {chosen && <p className="text-[11.5px] text-ink-faint">{chosen.steps.map((s) => s.name).join(' → ')}</p>}
        <Field label="Document" req><select className="input" value={doc} onChange={(e) => setDoc(e.target.value)}><option value="">Select a document</option>{docs.map((x) => <option key={x.id} value={x.id}>{x.fileNumber} · {x.title}</option>)}</select></Field>
        <Field label="Overall deadline (optional)"><input type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function HistoryModal({ id, onClose, name }: { id: string; onClose: () => void; name: (id?: string) => string }) {
  const [ev, setEv] = useState<WfEvent[] | null>(null);
  useEffect(() => { void wf.listEvents(id).then((r) => setEv(r.ok && r.data ? r.data : [])); }, [id]);
  return (
    <Modal open onClose={onClose} title="Pipeline history" footer={<button className="btn-ghost" onClick={onClose}>Close</button>}>
      {!ev ? <p className="text-[12.5px] text-ink-faint" role="status">Loading...</p> : ev.length === 0 ? <p className="text-[12.5px] text-ink-faint">No history is visible to you.</p> : (
        <ol className="space-y-2">{ev.map((e) => (
          <li key={e.id} className="text-[12.5px]"><b>{e.action}</b>{e.stepNo ? ` (step ${e.stepNo})` : ''} <span className="text-ink-faint">by {e.actorId ? name(e.actorId) : 'the system'} · {fmtDateTime(e.at)}</span>{e.comment && <p className="text-ink-soft">{e.comment}</p>}</li>
        ))}</ol>
      )}
    </Modal>
  );
}

function DesignModal({ def, roles, onClose, onSave }: { def?: WfDefinition; roles: WfRole[]; onClose: () => void; onSave: (v: { id?: string; rowVersion?: number; name: string; description?: string; steps: WfStepDraft[] }) => Promise<void> }) {
  const { db, me, users } = useStore();
  const offices = db.offices.filter((o) => o.orgId === me?.orgId && o.status === 'Active');
  const staff = users.filter((u) => u.orgId === me?.orgId && u.active);
  const blank = (): WfStepDraft => ({ name: '', kind: 'Review', assigneeKind: 'role', role: roles.find((r) => r.key === 'registry')?.key ?? roles[0]?.key });
  const [nm, setNm] = useState(def?.name ?? ''); const [desc, setDesc] = useState(def?.description ?? '');
  const [steps, setSteps] = useState<WfStepDraft[]>(def?.steps.length ? def.steps : [blank()]);
  const [busy, setBusy] = useState(false);
  const set = (i: number, p: Partial<WfStepDraft>) => setSteps((s) => s.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const move = (i: number, d: number) => setSteps((s) => { const j = i + d; if (j < 0 || j >= s.length) return s; const c = [...s]; [c[i], c[j]] = [c[j], c[i]]; return c; });
  const valid = nm.trim() && steps.length > 0 && steps.every((s) => s.name.trim() && (s.assigneeKind === 'role' ? s.role : s.assigneeKind === 'office' ? s.officeId : s.userId));
  return (
    <Modal open onClose={onClose} w="max-w-3xl" title={def ? 'Edit pipeline' : 'Design a pipeline'} subtitle="Steps run in order. Work already in progress keeps the steps it started with."
      footer={<><button className="btn-ghost" onClick={onClose}>Close</button><button className="btn-primary" disabled={busy || !valid} onClick={async () => { setBusy(true); await onSave({ id: def?.id, rowVersion: def?.rowVersion, name: nm.trim(), description: desc.trim(), steps }); setBusy(false); }}>Save pipeline</button></>}>
      <div className="space-y-3">
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Name" req><input className="input" value={nm} maxLength={120} onChange={(e) => setNm(e.target.value)} /></Field>
          <Field label="Description"><input className="input" value={desc} maxLength={1000} onChange={(e) => setDesc(e.target.value)} /></Field>
        </div>
        {steps.map((s, i) => (
          <div key={i} className="border border-line rounded-lg p-3 space-y-2" data-step={i + 1}>
            <div className="flex items-center gap-2">
              <span className="text-[12px] font-semibold text-ink-soft">Step {i + 1}</span>
              <span className="flex-1" />
              <button className="btn-ghost btn-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move step ${i + 1} up`}>Up</button>
              <button className="btn-ghost btn-sm" onClick={() => move(i, 1)} disabled={i === steps.length - 1} aria-label={`Move step ${i + 1} down`}>Down</button>
              <button className="btn-ghost btn-sm" onClick={() => setSteps((x) => x.filter((_, k) => k !== i))} disabled={steps.length === 1}>Remove</button>
            </div>
            <div className="grid sm:grid-cols-3 gap-2">
              <Field label="Step name" req><input className="input" value={s.name} maxLength={120} onChange={(e) => set(i, { name: e.target.value })} /></Field>
              <Field label="Kind"><select className="input" value={s.kind} onChange={(e) => set(i, { kind: e.target.value as StepKind })}>{STEP_KINDS.map((k) => <option key={k}>{k}</option>)}</select></Field>
              <Field label="Deadline (days)"><input className="input" type="number" min={1} max={60} value={s.slaDays ?? ''} onChange={(e) => set(i, { slaDays: e.target.value ? Number(e.target.value) : undefined })} /></Field>
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              <Field label="Who acts"><select className="input" value={s.assigneeKind} onChange={(e) => { const k = e.target.value as WfStepDraft['assigneeKind']; set(i, { assigneeKind: k, role: k === 'role' ? roles[0]?.key : undefined, officeId: k === 'office' ? offices[0]?.id : undefined, userId: k === 'user' ? staff[0]?.id : undefined }); }}>
                <option value="role">Anyone holding a role</option><option value="office">Anyone in an office</option><option value="user">One named officer</option></select></Field>
              {s.assigneeKind === 'role' && <Field label="Role"><select className="input" value={s.role ?? ''} onChange={(e) => set(i, { role: e.target.value })}>{roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</select></Field>}
              {s.assigneeKind === 'office' && <Field label="Office" hint={offices.length === 0 ? 'No active offices yet. Create one under Administration, Offices.' : undefined}><select className="input" value={s.officeId ?? ''} onChange={(e) => set(i, { officeId: e.target.value })}><option value="">Select an office</option>{offices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>}
              {s.assigneeKind === 'user' && <Field label="Officer"><select className="input" value={s.userId ?? ''} onChange={(e) => set(i, { userId: e.target.value })}><option value="">Select an officer</option>{staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>}
            </div>
            <p className="text-[11.5px] text-ink-faint">{STEP_HELP[s.kind]}</p>
          </div>
        ))}
        {steps.length < 12 && <button className="btn-ghost btn-sm" onClick={() => setSteps((s) => [...s, blank()])}><IcPlus size={14} /> Add a step</button>}
      </div>
    </Modal>
  );
}
