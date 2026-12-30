import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import * as idn from '../lib/identity';
import { Field, Confirm, EmptyState, TableSkeleton, Skeleton } from './ui';
import { Alert, Spinner } from './authbits';
import { IcClock, IcLock } from './icons';
import { fmtDateTime, relTime } from '../lib/utils';

/* Permissions that can never be handed out temporarily from this screen. */
const NOT_LENDABLE = new Set(['access.issue', 'org.transfer', 'permissions.manage', 'users.manage', 'org.manage']);
const DURATIONS: { label: string; minutes: number }[] = [
  { label: '1 hour', minutes: 60 }, { label: '4 hours', minutes: 240 }, { label: '1 day', minutes: 1440 },
  { label: '3 days', minutes: 4320 }, { label: '7 days (maximum)', minutes: 10080 },
];

const stateOf = (g: idn.AccessGrant, at = Date.now()) => g.revokedAt ? 'Revoked' : at >= Date.parse(g.expiresAt) ? 'Expired' : (g.singleUse && g.usedAt) ? 'Used' : at < Date.parse(g.startsAt) ? 'Scheduled' : 'Active';

function useGrants(orgId: string | undefined) {
  const [grants, setGrants] = useState<idn.AccessGrant[] | null>(null);
  const [err, setErr] = useState('');
  const reload = useCallback(async () => {
    if (!orgId) return;
    const r = await idn.listAccessGrants(orgId);
    if (r.ok && r.data) { setGrants(r.data); setErr(''); } else setErr(r.error ?? 'Could not load temporary access.');
  }, [orgId]);
  useEffect(() => { void reload(); }, [reload]);
  return { grants, err, reload };
}

/* Admin: issue, review and revoke temporary access. Every grant is scoped to one permission, ends by itself (7 days at most),
   can be revoked at once, and is written to the audit log. The server refuses anything the issuer's own role does not hold. */
export function AccessGrantsAdmin() {
  const { org, users, me, toast } = useStore();
  const { grants, err: loadErr, reload } = useGrants(org?.id);
  const [perms, setPerms] = useState<idn.PermissionInfo[]>([]);
  const [who, setWho] = useState(''); const [perm, setPerm] = useState(''); const [mins, setMins] = useState(240);
  const [purpose, setPurpose] = useState(''); const [single, setSingle] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [revoke, setRevoke] = useState<idn.AccessGrant | null>(null);

  useEffect(() => { void idn.listPermissions().then((r) => { if (r.ok && r.data) setPerms(r.data.filter((p) => !NOT_LENDABLE.has(p.key))); }); }, []);
  const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? 'Former member';
  const people = useMemo(() => users.filter((u) => u.active && u.id !== me?.id), [users, me]);

  const issue = async () => {
    if (!org) return;
    if (!who || !perm) { setErr('Choose a person and the access to give.'); return; }
    if (purpose.trim().length < 3) { setErr('Say briefly why this access is needed. It is recorded in the audit log.'); return; }
    setBusy(true); setErr('');
    const r = await idn.issueAccessGrant(org.id, who, perm, mins, purpose.trim(), single);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? 'Could not issue access.'); return; }
    toast('Temporary access issued', 'success');
    setWho(''); setPerm(''); setPurpose(''); setSingle(false);
    void reload();
  };

  const doRevoke = async () => {
    if (!revoke) return;
    const r = await idn.revokeAccessGrant(revoke.id);
    setRevoke(null);
    if (!r.ok) { toast(r.error ?? 'Could not revoke.', 'error'); return; }
    toast('Access revoked', 'success'); void reload();
  };

  return (
    <div className="grid lg:grid-cols-5 gap-4 items-start">
      <div className="card p-4 space-y-3 lg:col-span-2">
        <h3 className="font-display font-bold text-[14px]">Give temporary access</h3>
        <p className="text-[12px] text-ink-soft">One permission, for a limited time, to one person. It ends by itself, you can take it back at any moment, and it is recorded in the audit log. You can only give access that your own role holds.</p>
        {err && <Alert>{err}</Alert>}
        <Field label="Person" req>
          <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Choose a person…</option>
            {people.map((u) => <option key={u.id} value={u.id}>{u.name}, {u.title}</option>)}
          </select>
        </Field>
        <Field label="Access to give" req>
          <select className="input" value={perm} onChange={(e) => setPerm(e.target.value)}>
            <option value="">Choose…</option>
            {perms.map((p) => <option key={p.key} value={p.key}>{p.description}{p.sensitive ? ' (sensitive)' : ''}</option>)}
          </select>
        </Field>
        <Field label="For how long">
          <select className="input" value={mins} onChange={(e) => setMins(Number(e.target.value))}>{DURATIONS.map((d) => <option key={d.minutes} value={d.minutes}>{d.label}</option>)}</select>
        </Field>
        <Field label="Reason" req><input className="input" maxLength={200} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="For example: cover the finance desk while the officer is on leave" /></Field>
        <label className="flex items-center gap-2 text-[12.5px] cursor-pointer"><input type="checkbox" checked={single} onChange={(e) => setSingle(e.target.checked)} /> Single use: ends after the first time it is used</label>
        <button className="btn-primary" onClick={issue} disabled={busy}>{busy ? <><Spinner /> Issuing…</> : <><IcLock size={14} /> Issue access</>}</button>
      </div>

      <div className="card p-4 lg:col-span-3">
        <h3 className="font-display font-bold text-[14px] mb-2">Temporary access in this organisation</h3>
        {loadErr && <Alert>{loadErr}</Alert>}
        {grants === null ? <TableSkeleton rows={3} cols={4} /> : grants.length === 0 ? (
          <EmptyState icon={<IcClock size={20} />} title="Nothing issued yet" body="When you give someone temporary access it is listed here until it ends, with who gave it and why." />
        ) : (
          <div className="overflow-x-auto"><table className="w-full">
            <thead><tr><th className="th">Person</th><th className="th">Access</th><th className="th">Ends</th><th className="th">Status</th><th className="th" /></tr></thead>
            <tbody>{grants.map((g) => { const st = stateOf(g); const description = perms.find((p) => p.key === g.permission)?.description ?? g.permission; return (
              <tr key={g.id} className="border-t border-line-soft align-top">
                <td className="td"><p className="font-semibold text-[13px]">{nameOf(g.userId)}</p><p className="text-[11.5px] text-ink-faint">by {nameOf(g.issuedBy)}</p></td>
                <td className="td text-[12.5px]">{description}<p className="text-[11.5px] text-ink-faint">{g.purpose}{g.singleUse ? ' · single use' : ''}</p></td>
                <td className="td text-[12px] whitespace-nowrap">{fmtDateTime(g.expiresAt)}</td>
                <td className="td"><span className={`chip ${st === 'Active' ? 'bg-moss-100 text-moss-700' : 'bg-paper text-ink-soft'}`}>{st}</span></td>
                <td className="td">{st === 'Active' || st === 'Scheduled' ? <button className="btn-ghost btn-sm" onClick={() => setRevoke(g)} aria-label={`Revoke access for ${nameOf(g.userId)}`}>Revoke</button> : null}</td>
              </tr>); })}</tbody>
          </table></div>
        )}
      </div>
      <Confirm open={!!revoke} onClose={() => setRevoke(null)} onConfirm={doRevoke} title="Revoke this access?" body={revoke ? `${nameOf(revoke.userId)} loses this access immediately.` : ''} confirmLabel="Revoke" />
    </div>
  );
}

/* Account: what has been lent to me, so nobody is surprised by what they can or cannot open. */
export function MyTemporaryAccess() {
  const { org, me } = useStore();
  const { grants, err } = useGrants(org?.id);
  const [perms, setPerms] = useState<idn.PermissionInfo[]>([]);
  useEffect(() => { void idn.listPermissions().then((r) => { if (r.ok && r.data) setPerms(r.data); }); }, []);
  const mine = (grants ?? []).filter((g) => g.userId === me?.id && stateOf(g) === 'Active');
  return (
    <div className="card p-5 max-w-xl">
      <p className="font-display font-bold text-[15px] text-ink">Temporary access you hold</p>
      <p className="text-[12.5px] text-ink-faint mt-0.5 mb-3">Access an administrator has lent you for a limited time. It ends by itself.</p>
      {err && <Alert>{err}</Alert>}
      {grants === null ? <div className="space-y-2.5"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" /></div> : mine.length === 0 ? <p className="text-[13px] text-ink-soft">You hold no temporary access right now.</p> : (
        <ul className="divide-y divide-line-soft">{mine.map((g) => (
          <li key={g.id} className="py-2.5"><p className="text-[13px] font-semibold">{perms.find((p) => p.key === g.permission)?.description ?? g.permission}</p>
            <p className="text-[12px] text-ink-faint">{g.purpose} · ends {relTime(g.expiresAt)}{g.singleUse ? ' · single use' : ''}</p></li>))}</ul>
      )}
    </div>
  );
}
