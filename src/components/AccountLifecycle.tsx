import React, { useCallback, useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { Modal, Field, Skeleton } from './ui';
import { PasswordField, Spinner, Alert } from './authbits';
import * as acct from '../lib/account';
import { fmtDateTime } from '../lib/utils';

/* The explained part. Plain words, no promises the database does not keep. */
export function AccountHelp({ graceDays }: { graceDays: number }) {
  const Item = ({ q, children }: { q: string; children: React.ReactNode }) => (
    <details className="border-t border-line first:border-t-0 py-2.5 group">
      <summary className="cursor-pointer text-[13px] font-semibold text-ink list-none flex justify-between gap-3">{q}<span aria-hidden className="text-ink-faint group-open:rotate-45 transition-transform">+</span></summary>
      <div className="text-[12.5px] text-ink-soft leading-relaxed mt-2 space-y-2">{children}</div>
    </details>
  );
  return (
    <section className="card p-5" aria-labelledby="acct-help">
      <h3 id="acct-help" className="font-display font-bold text-[15px] text-ink">How deactivating, backing up and deleting work</h3>
      <p className="text-[12px] text-ink-faint mt-1 mb-2">Read this before you decide. Each choice is explained, including what is kept and what is erased.</p>
      <Item q="Which should I choose?">
        <p><b>Back up first.</b> Whatever you decide, download your data first. It takes a few seconds and costs nothing.</p>
        <p><b>Deactivate</b> if you are taking a break, going on leave, or want to stop using CORTEXA for now. Nothing is erased. You can come back by signing in and pressing Reactivate.</p>
        <p><b>Delete</b> if you are sure you will never use this account again. It is permanent once the waiting period ends.</p>
      </Item>
      <Item q="What happens when I deactivate?">
        <p>You are signed out of every device and cannot open any workspace. Your name stays on the staff list as a paused member, and your seat stays reserved. Your documents, tasks, notes and minutes are untouched. Reactivating restores your access exactly as it was. If an administrator had already suspended you before you deactivated, that suspension stays.</p>
      </Item>
      <Item q="What can I back up?">
        <p>The backup is a file you download. It holds your profile, your memberships, the notes and tasks you wrote or were given, the minutes and comments you wrote, the list of documents you own (titles and reference numbers, not the files), your notifications and your account history.</p>
        <p>It does not contain your organisation's records in bulk. Documents, official minutes, approvals, finance and audit history belong to the organisation, and a copy of those must be requested from your administrator.</p>
        <p>The file is not encrypted. Keep it somewhere private.</p>
      </Item>
      <Item q="What happens when I delete?">
        <p>Your access stops immediately. For <b>{graceDays} days</b> nothing is erased, and you can sign in and cancel. After that, a scheduled job carries out the deletion without any further step from you.</p>
        <p><b>Erased:</b> your sign-in identity, your email address on the account, your name, phone number, photo and preferences, your private notes, your notifications and your devices. The same email address can register again later as a new account.</p>
        <p><b>Kept, because it belongs to the organisation:</b> documents you owned, official minutes, comments, approvals and audit history. They show "Former staff member" instead of your name. Notes you shared with the organisation also stay. Tasks assigned to you that were still open become unassigned so someone can pick them up.</p>
      </Item>
      <Item q="Why can't I delete my account?">
        <p>If you are the only owner or administrator of an organisation, you cannot deactivate or delete yet, because nobody would be left to run it. Make another person an owner or administrator in Administration, then try again. We name the organisation when this applies.</p>
      </Item>
      <Item q="Can I change my mind?">
        <p>Yes, during the waiting period. Sign in, and the page shows a Cancel deletion button. Your access returns as it was. After the {graceDays} days the deletion is final and CORTEXA cannot restore it.</p>
      </Item>
      <Item q="What does my administrator see?">
        <p>Administrators see in the audit log that you deactivated or asked for deletion, and when. They do not see your reason, your password or your backup.</p>
      </Item>
      <Item q="Is my data kept anywhere else?">
        <p>Routine backups of the database may hold older copies for a limited period, and anything you or others downloaded earlier is outside CORTEXA's control. Files stored with your organisation's own cloud storage stay there.</p>
      </Item>
    </section>
  );
}

function Danger({ open, onClose, title, body, confirmWord, label, onDone, run }: {
  open: boolean; onClose: () => void; title: string; body: React.ReactNode; confirmWord?: string; label: string;
  onDone: () => void; run: (password: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const { me } = useStore();
  const [pw, setPw] = useState(''); const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { if (open) { setPw(''); setTyped(''); setErr(''); setBusy(false); } }, [open]);
  const ready = pw.length > 0 && (!confirmWord || typed.trim() === confirmWord) && !busy;
  const go = async () => {
    setBusy(true); setErr('');
    const r = await run(pw);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? 'That did not work. Please try again.'); return; }
    onDone();
  };
  return (
    <Modal open={open} onClose={onClose} title={title} w="max-w-md"
      footer={<><button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn-danger" onClick={go} disabled={!ready}>{busy ? <><Spinner /> Working…</> : label}</button></>}>
      <div className="space-y-3 text-[13px] text-ink-soft leading-relaxed">
        {body}
        {err && <Alert>{err}</Alert>}
        <Field label={`Confirm your password for ${me?.email ?? 'this account'}`} req>
          <PasswordField value={pw} onChange={setPw} autoComplete="current-password" />
        </Field>
        {confirmWord && (
          <Field label={`Type ${confirmWord} to confirm`} req>
            <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

export function AccountTab() {
  const { me, toast, logout } = useStore();
  const [st, setSt] = useState<acct.AccountStatus | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [dlg, setDlg] = useState<'' | 'deactivate' | 'delete'>('');
  const load = useCallback(async () => {
    const r = await acct.myAccountStatus();
    if (r.ok && r.data) { setSt(r.data); setErr(''); } else setErr(r.error ?? 'Could not load your account status.');
  }, []);
  useEffect(() => { void load(); }, [load]);

  const backup = async () => {
    setBusy(true);
    const r = await acct.exportMyData();
    setBusy(false);
    if (!r.ok) { toast(r.error ?? 'Could not prepare your backup.', 'error'); return; }
    const stamp = new Date().toISOString().slice(0, 10);
    acct.downloadJson(r.data, `CORTEXA-my-data-${stamp}.json`);
    toast('Your backup was downloaded.', 'success');
    void load();
  };

  if (err) return <Alert>{err}</Alert>;
  if (!st) return <div className="space-y-2.5 max-w-xl" role="status" aria-label="Loading account status"><Skeleton className="h-5 w-48" /><Skeleton className="h-20 w-full rounded-xl" /></div>;
  const blocked = st.blockers.length > 0;
  const email = me?.email ?? '';
  return (
    <div className="space-y-4">
      <div className="card p-5">
        <h3 className="font-display font-bold text-[15px] text-ink">1. Back up your data</h3>
        <p className="text-[12.5px] text-ink-soft mt-1">Download a copy of your own notes, tasks, minutes, comments and profile. Do this before you deactivate or delete.</p>
        <p className="text-[12px] text-ink-faint mt-1">{st.last_export_at ? `Last backup: ${fmtDateTime(st.last_export_at)}.` : 'You have not made a backup yet.'}</p>
        <button className="btn-primary mt-3" onClick={backup} disabled={busy}>{busy ? <><Spinner /> Preparing…</> : 'Download my data'}</button>
      </div>

      {blocked && (
        <Alert kind="info">
          You are the only owner or administrator of {st.blockers.map((b) => b.org_name).join(', ')}. Make someone else an owner or administrator before you deactivate or delete your account.
        </Alert>
      )}
      {(st.open_tasks > 0 || st.owned_documents > 0 || st.active_delegations > 0) && (
        <Alert kind="info">
          You currently have {st.open_tasks} open task{st.open_tasks === 1 ? '' : 's'}, {st.owned_documents} document{st.owned_documents === 1 ? '' : 's'} you own and {st.active_delegations} active delegation{st.active_delegations === 1 ? '' : 's'}.
          Consider handing them over first. Open tasks become unassigned, delegations end, and documents stay with the organisation.
        </Alert>
      )}

      <div className="card p-5">
        <h3 className="font-display font-bold text-[15px] text-ink">2. Deactivate for now</h3>
        <p className="text-[12.5px] text-ink-soft mt-1">Pause your access to every workspace. Nothing is erased, and you can reactivate by signing in.</p>
        <button className="btn-ghost mt-3" onClick={() => setDlg('deactivate')} disabled={blocked}>Deactivate my account</button>
      </div>

      <div className="card p-5 border-clay-100">
        <h3 className="font-display font-bold text-[15px] text-clay-700">3. Delete permanently</h3>
        <p className="text-[12.5px] text-ink-soft mt-1">Your access stops now. After {st.grace_days} days your sign-in, name and private notes are erased for good. You can cancel any time before then.</p>
        <button className="btn-danger mt-3" onClick={() => setDlg('delete')} disabled={blocked}>Delete my account</button>
      </div>

      <AccountHelp graceDays={st.grace_days} />

      <Danger open={dlg === 'deactivate'} onClose={() => setDlg('')} title="Deactivate your account?" label="Deactivate"
        body={<p>You will be signed out of every device and cannot open any workspace until you reactivate. Nothing is deleted.{!st.last_export_at && ' You have not made a backup yet; you may want to do that first.'}</p>}
        run={(pw) => acct.deactivateAccount(email, pw)}
        onDone={() => { setDlg(''); logout(); toast('Your account is deactivated. Sign in again whenever you want to reactivate it.', 'info'); }} />
      <Danger open={dlg === 'delete'} onClose={() => setDlg('')} title="Delete your account?" label="Schedule deletion" confirmWord="DELETE"
        body={<p>Your access stops immediately and you will be signed out. After {st.grace_days} days your account is erased and cannot be recovered. Until then, signing in lets you cancel.{!st.last_export_at && ' You have not made a backup yet.'}</p>}
        run={(pw) => acct.requestDeletion(email, pw)}
        onDone={() => { setDlg(''); logout(); toast(`Deletion is scheduled for ${st.grace_days} days from now. Sign in before then if you change your mind.`, 'info'); }} />
    </div>
  );
}
