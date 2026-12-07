import React, { useState } from 'react';
import { useStore } from '../lib/store';
import { Field } from './ui';
import { cx } from '../lib/utils';

/* Server-backed delegation of approval authority. The database checks that the caller holds approval
   authority, that the delegate is an active member, and that the term is 1 to 90 days. */
export function ApprovalDelegation() {
  const { me, users, canUser, approvalDelegations, createApprovalDelegation, revokeApprovalDelegation } = useStore();
  const [to, setTo] = useState('');
  const [days, setDays] = useState(7);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const now = Date.now();
  const state = (d: (typeof approvalDelegations)[number]) => d.revokedAt ? 'Revoked' : Date.parse(d.expiresAt) <= now ? 'Expired' : 'Active';
  const name = (id: string) => users.find((u) => u.id === id)?.name ?? 'Former member';
  const submit = async () => {
    setBusy(true);
    const r = await createApprovalDelegation(to, days, reason.trim());
    setBusy(false);
    if (!r.ok) setErr(r.error ?? 'Could not delegate.'); else { setErr(''); setTo(''); setReason(''); }
  };
  return (
    <div className="grid lg:grid-cols-2 gap-4 items-start">
      <div className="card p-4 space-y-3">
        <h3 className="font-display font-bold text-[14px]">Delegate your approval authority</h3>
        <p className="text-[12px] text-ink-soft">For a limited time the person you choose can decide approval steps that belong to your role. Their decisions are recorded as made on your behalf. They cannot hand it on to anyone else, and you can withdraw it at any time. Only people who can approve documents may delegate.</p>
        <Field label="Delegate to" req><select className="input" value={to} onChange={(e) => setTo(e.target.value)}><option value="">Choose a person…</option>{users.filter((u) => u.active && u.id !== me?.id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
        <Field label="Lasts (days, 1 to 90)"><input type="number" min={1} max={90} className="input" value={days} onChange={(e) => setDays(Number(e.target.value))} /></Field>
        <Field label="Reason (optional)"><input className="input" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Annual leave, travelling, and so on" /></Field>
        {err && <p role="alert" className="text-[12px] text-clay-700">{err}</p>}
        <button className="btn-primary" onClick={() => void submit()} disabled={!to || busy}>{busy ? 'Recording…' : 'Record delegation'}</button>
      </div>
      <div className="card overflow-hidden">
        <h3 className="font-display font-bold text-[14px] px-4 py-3">Delegations</h3>
        {approvalDelegations.length === 0 ? <p className="px-4 pb-4 text-[12.5px] text-ink-faint">No delegations yet.</p> : (
          <ul>{approvalDelegations.map((d) => {
            const st = state(d);
            return (
              <li key={d.id} className="px-4 py-3 border-t border-line-soft flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-ink truncate">{name(d.delegateId)} <span className="font-normal text-ink-faint">for {name(d.delegatorId)}</span></p>
                  <p className="text-[11.5px] text-ink-faint">Approval authority, {d.roleKey} role{d.reason ? `. ${d.reason}` : ''}</p>
                  <p className="text-[11px] text-ink-faint mt-0.5">Until {new Date(d.expiresAt).toLocaleDateString('en-GB')}</p>
                </div>
                <span className={cx('chip', st === 'Active' ? 'bg-moss-100 text-moss-700' : 'bg-line-soft text-ink-soft')}>{st}</span>
                {st === 'Active' && (d.delegatorId === me?.id || canUser('manageUsers')) && <button className="btn-ghost btn-sm !text-clay-600" onClick={() => revokeApprovalDelegation(d.id)}>Revoke</button>}
              </li>
            );
          })}</ul>
        )}
      </div>
    </div>
  );
}

