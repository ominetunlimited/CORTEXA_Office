import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import {
  ACCESS_MODULE_LIST,
  ACCESS_MODULES,
  ACCESS_TOKEN_EVENT,
  createAccessRequest,
  decideAccessRequest,
  formatRemaining,
  getActiveTokensForUser,
  issueAccessToken,
  loadAccessRequests,
  loadAccessTokens,
  redeemAccessToken,
  revokeAccessToken,
  tokenStatus,
  type AccessModuleKey,
} from '../lib/access-control';
import { Field, Modal } from './ui';
import { IcCheck, IcClock, IcCopy, IcLock, IcPlus, IcShield, IcVerified, IcX } from './icons';
import { cx, relTime } from '../lib/utils';

/* ── Admin Console: Scoped Access Tokens & Requests ─────────────────────── */

export function AdminAccessTokensTab() {
  const { me, org, users, toast, logEvent } = useStore();
  const [, setTick] = useState(0);
  const [filter, setFilter] = useState<'all' | 'active' | 'expired' | 'revoked'>('all');
  const [openIssue, setOpenIssue] = useState(false);

  // Issue form state
  const [scopes, setScopes] = useState<AccessModuleKey[]>(['finance']);
  const [targetUserId, setTargetUserId] = useState('');
  const [hours, setHours] = useState(24);
  const [reason, setReason] = useState('');
  const [justIssued, setJustIssued] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setTick((n) => n + 1);
    window.addEventListener(ACCESS_TOKEN_EVENT, sync);
    const iv = window.setInterval(sync, 60_000);
    return () => {
      window.removeEventListener(ACCESS_TOKEN_EVENT, sync);
      window.clearInterval(iv);
    };
  }, []);

  const tokens = useMemo(
    () => loadAccessTokens().filter((t) => !org || t.orgId === org.id),
    [org, setTick], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const requests = useMemo(
    () => loadAccessRequests().filter((r) => !org || r.orgId === org.id),
    [org, setTick], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const visibleTokens = tokens.filter((t) => filter === 'all' || tokenStatus(t) === filter);
  const pendingReqs = requests.filter((r) => r.status === 'pending');

  const toggleScope = (k: AccessModuleKey) => {
    setScopes((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  };

  const handleIssue = () => {
    if (!me || !org || scopes.length === 0 || !reason.trim()) return;
    const target = users.find((u) => u.id === targetUserId);
    const tok = issueAccessToken({
      orgId: org.id,
      scopes,
      durationHours: hours,
      reason,
      issuedById: me.id,
      issuedByName: me.name,
      targetUserId: target?.id,
      targetUserName: target?.name,
    });
    logEvent(
      `Issued access token (${scopes.join(', ')})`,
      'access_token',
      `${tok.code} · ${target ? target.name : 'Claimable bearer'} · ${hours}h`,
    );
    setJustIssued(tok.code);
    toast(`Access token ${tok.code} issued`, 'success');
    setOpenIssue(false);
    setReason('');
    setTargetUserId('');
    setTick((n) => n + 1);
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast(`Copied ${code}`, 'success');
    } catch {
      toast('Copy failed — select the code manually.', 'info');
    }
  };

  const handleRevoke = (id: string, code: string) => {
    if (!me) return;
    if (revokeAccessToken(id, me.name, 'Revoked in Central Administration')) {
      logEvent('Revoked access token', 'access_token', code);
      toast(`Token ${code} revoked immediately`, 'info');
      setTick((n) => n + 1);
    }
  };

  const handleDecision = (reqId: string, approve: boolean) => {
    if (!me) return;
    const res = decideAccessRequest(reqId, approve, me);
    if (!res.request) return;
    logEvent(
      approve ? 'Approved access token request' : 'Declined access token request',
      'access_token',
      `${res.request.userName} · ${res.request.scopes.join(', ')}${res.token ? ` · ${res.token.code}` : ''}`,
    );
    toast(
      approve && res.token
        ? `Approved — token ${res.token.code} issued to ${res.request.userName}`
        : `Request from ${res.request.userName} declined`,
      approve ? 'success' : 'info',
    );
    setTick((n) => n + 1);
  };

  return (
    <div className="space-y-5">
      <div className="card p-4 sm:p-5 flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <IcShield size={16} className="text-pine-600" />
            <h2 className="font-display font-semibold text-[15px] text-ink">Scoped access tokens</h2>
          </div>
          <p className="text-[12.5px] text-ink-soft mt-1 max-w-2xl leading-relaxed">
            Restrict sensitive areas such as Finance, Assets, Executive Desk, Reports, Archive, and confidential chat channels. Issue time-limited tokens when another officer needs temporary access. Every token is automatically revoked if the holder is offboarded or removed.
          </p>
        </div>
        <button type="button" className="btn-primary whitespace-nowrap shrink-0" onClick={() => setOpenIssue(true)}>
          <IcPlus size={14} />
          Issue token
        </button>
      </div>

      {justIssued && (
        <div className="card p-4 border-pine-600/40 bg-pine-50/40 flex flex-wrap items-center gap-3">
          <IcVerified size={16} className="text-pine-600 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-[12px] text-ink-soft">New token ready to share securely:</p>
            <p className="font-mono text-[15px] font-semibold text-ink tracking-wider mt-0.5">{justIssued}</p>
          </div>
          <button type="button" className="btn-ghost btn-sm" onClick={() => void copyCode(justIssued)}>
            <IcCopy size={13} /> Copy code
          </button>
          <button type="button" className="btn-ghost btn-sm" onClick={() => setJustIssued(null)} aria-label="Dismiss">
            <IcX size={13} />
          </button>
        </div>
      )}

      {/* Pending Access Requests */}
      {pendingReqs.length > 0 && (
        <section className="card overflow-hidden">
          <div className="px-4 py-3 border-b border-line-soft flex items-center justify-between gap-2">
            <h3 className="font-display font-semibold text-[13.5px] text-ink">
              Pending access requests
            </h3>
            <span className="font-mono text-[11px] tabular-nums text-brass-600">
              {pendingReqs.length} awaiting review
            </span>
          </div>
          <div className="divide-y divide-line-soft">
            {pendingReqs.map((r) => (
              <div key={r.id} className="p-4 flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium text-ink">
                    {r.userName}
                    <span className="text-ink-faint font-normal"> · {r.userTitle}</span>
                  </p>
                  <p className="text-[12px] text-ink-soft mt-1">{r.reason}</p>
                  <p className="text-[11px] text-ink-faint mt-1.5 font-mono tabular-nums">
                    {r.scopes.map((s) => ACCESS_MODULES[s]?.shortLabel ?? s).join(', ')} · {r.durationHours}h · {relTime(r.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button type="button" className="btn-primary btn-sm" onClick={() => handleDecision(r.id, true)}>
                    <IcCheck size={13} /> Approve &amp; issue
                  </button>
                  <button type="button" className="btn-ghost btn-sm text-clay-600" onClick={() => handleDecision(r.id, false)}>
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Token Filter + Ledger */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(['all', 'active', 'expired', 'revoked'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setFilter(st)}
            className={cx(
              'px-3 py-1.5 rounded-[8px] text-[12px] font-medium capitalize cursor-pointer transition-colors border',
              filter === st
                ? 'bg-surface-elevated border-pine-600/50 text-ink'
                : 'border-transparent text-ink-faint hover:text-ink hover:bg-surface-elevated/50',
            )}
          >
            {st}
          </button>
        ))}
        <span className="ml-auto font-mono text-[11px] text-ink-faint tabular-nums">
          {visibleTokens.length} token{visibleTokens.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead>
              <tr>
                <th className="th">Token code</th>
                <th className="th">Scope</th>
                <th className="th">Holder</th>
                <th className="th">Status</th>
                <th className="th">Reason</th>
                <th className="th text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleTokens.length === 0 && (
                <tr>
                  <td colSpan={6} className="td text-center text-ink-faint py-8">
                    No access tokens match this filter.
                  </td>
                </tr>
              )}
              {visibleTokens.map((t) => {
                const st = tokenStatus(t);
                return (
                  <tr key={t.id} className="tr-hover">
                    <td className="td whitespace-nowrap">
                      <span className="font-mono text-[12px] font-medium text-ink">{t.code}</span>
                      <span className="block text-[10.5px] text-ink-faint">by {t.issuedByName}</span>
                    </td>
                    <td className="td text-[12px] text-ink-soft whitespace-nowrap">
                      {t.scopes.map((s) => ACCESS_MODULES[s]?.shortLabel ?? s).join(' · ')}
                    </td>
                    <td className="td text-[12.5px] text-ink whitespace-nowrap">
                      {t.targetUserName ?? (t.redeemedByIds.length ? `${t.redeemedByIds.length} claimed` : 'Unclaimed bearer')}
                    </td>
                    <td className="td whitespace-nowrap">
                      <span
                        className={cx(
                          'text-[11.5px] font-medium capitalize',
                          st === 'active' ? 'text-moss-700' : st === 'revoked' ? 'text-clay-600' : 'text-ink-faint',
                        )}
                      >
                        {st}
                      </span>
                      <span className="block text-[10.5px] font-mono tabular-nums text-ink-faint">
                        {st === 'active' ? formatRemaining(t.expiresAt) : st === 'revoked' && t.revokedAt ? relTime(t.revokedAt) : 'Ended'}
                      </span>
                    </td>
                    <td className="td text-[12px] text-ink-soft max-w-[240px]">
                      <span className="block truncate">{t.reason}</span>
                      {t.revokeReason && <span className="block text-[10.5px] text-clay-600 truncate">{t.revokeReason}</span>}
                    </td>
                    <td className="td text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {st === 'active' && (
                          <>
                            <button type="button" className="btn-ghost btn-sm" onClick={() => void copyCode(t.code)}>
                              Copy
                            </button>
                            <button
                              type="button"
                              className="btn-ghost btn-sm !text-clay-600"
                              onClick={() => handleRevoke(t.id, t.code)}
                            >
                              Revoke
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Issue Modal */}
      <Modal
        open={openIssue}
        onClose={() => setOpenIssue(false)}
        title="Issue scoped access token"
        subtitle="Grants temporary access to protected modules or restricted chat rooms. Auto-revokes on offboarding."
        w="max-w-lg"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setOpenIssue(false)}>Cancel</button>
            <button
              type="button"
              className="btn-primary"
              disabled={scopes.length === 0 || !reason.trim()}
              onClick={handleIssue}
            >
              Issue token
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <fieldset>
            <legend className="label">Protected scopes</legend>
            <div className="grid sm:grid-cols-2 gap-1.5 mt-1">
              {ACCESS_MODULE_LIST.map((m) => {
                const checked = scopes.includes(m.key);
                return (
                  <label
                    key={m.key}
                    className={cx(
                      'flex items-center gap-2 px-3 py-2 rounded-[10px] border text-[12.5px] cursor-pointer transition-colors',
                      checked ? 'border-pine-600/60 bg-surface-elevated text-ink' : 'border-line text-ink-soft hover:text-ink',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleScope(m.key)}
                    />
                    <span className="truncate">{m.shortLabel}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Assign to staff member" hint="Optional — leave blank for single-claim code">
              <select
                className="input"
                value={targetUserId}
                onChange={(e) => setTargetUserId(e.target.value)}
              >
                <option value="">Any active staff member</option>
                {users
                  .filter((u) => u.active && u.id !== me?.id)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} · {u.title}
                    </option>
                  ))}
              </select>
            </Field>

            <Field label="Valid duration">
              <select
                className="input"
                value={hours}
                onChange={(e) => setHours(Number(e.target.value))}
              >
                <option value={1}>1 hour</option>
                <option value={4}>4 hours</option>
                <option value={24}>24 hours</option>
                <option value={72}>3 days</option>
                <option value={168}>7 days</option>
                <option value={720}>30 days</option>
              </select>
            </Field>
          </div>

          <Field label="Operational justification (audited)" req>
            <textarea
              className="textarea"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Temporary voucher audit verification for FY close"
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}

/* ── Account View: My Active Tokens & Redemption ────────────────────────── */

export function MyAccessTokensCard() {
  const { me, org, toast, logEvent } = useStore();
  const [, setTick] = useState(0);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [reqScope, setReqScope] = useState<AccessModuleKey>('finance');
  const [reqHours, setReqHours] = useState(24);
  const [reqReason, setReqReason] = useState('');

  useEffect(() => {
    const sync = () => setTick((n) => n + 1);
    window.addEventListener(ACCESS_TOKEN_EVENT, sync);
    return () => window.removeEventListener(ACCESS_TOKEN_EVENT, sync);
  }, []);

  if (!me || !org) return null;
  const activeTokens = getActiveTokensForUser(me.id, org.id);

  const handleRedeem = (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    const r = redeemAccessToken(code, me);
    if (!r.ok || !r.token) {
      setErr(r.error ?? 'Token could not be redeemed.');
      return;
    }
    logEvent('Redeemed access token', 'access_token', `${r.token.code} · ${r.token.scopes.join(', ')}`);
    toast(`Unlocked: ${r.token.scopes.map((s) => ACCESS_MODULES[s]?.shortLabel ?? s).join(', ')}`, 'success');
    setCode('');
    setTick((n) => n + 1);
  };

  const handleRequest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reqReason.trim()) return;
    createAccessRequest({ orgId: org.id, user: me, scopes: [reqScope], durationHours: reqHours, reason: reqReason });
    logEvent('Requested temporary access token', 'access_token', `${ACCESS_MODULES[reqScope].shortLabel} (${reqHours}h)`);
    toast('Access request sent for review', 'success');
    setReqReason('');
  };

  return (
    <div className="space-y-4 max-w-2xl">
      <section className="card p-5">
        <div className="flex items-center gap-2">
          <IcLock size={15} className="text-pine-600" />
          <h3 className="font-display font-semibold text-[15px] text-ink">Redeem access token</h3>
        </div>
        <p className="text-[12.5px] text-ink-soft mt-1">
          Paste a scoped token code issued by an Administrator or Executive Director to temporarily open restricted modules or channels.
        </p>
        <form onSubmit={handleRedeem} className="mt-3 flex flex-col sm:flex-row gap-2">
          <input
            className="input font-mono uppercase tracking-wider flex-1"
            value={code}
            onChange={(e) => { setCode(e.target.value.toUpperCase()); setErr(''); }}
            placeholder="CTX-FIN-XXXX-XXX"
          />
          <button type="submit" className="btn-primary whitespace-nowrap shrink-0" disabled={!code.trim()}>
            Redeem
          </button>
        </form>
        {err && <p role="alert" className="text-[12px] text-clay-600 mt-2">{err}</p>}
      </section>

      <section className="card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-line-soft flex items-center justify-between">
          <h3 className="font-display font-semibold text-[14px] text-ink">Active grants on your account</h3>
          <span className="font-mono text-[11px] tabular-nums text-ink-faint">{activeTokens.length}</span>
        </div>
        {activeTokens.length === 0 ? (
          <p className="px-5 py-6 text-[12.5px] text-ink-faint">
            No temporary access tokens are currently active on your account.
          </p>
        ) : (
          <div className="divide-y divide-line-soft">
            {activeTokens.map((t) => (
              <div key={t.id} className="px-5 py-3.5 flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-ink">
                    {t.scopes.map((s) => ACCESS_MODULES[s]?.label ?? s).join(' · ')}
                  </p>
                  <p className="text-[11.5px] text-ink-faint mt-0.5 truncate">
                    <span className="font-mono">{t.code}</span> · Issued by {t.issuedByName} · {t.reason}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-moss-700 shrink-0">
                  <IcClock size={12} /> {formatRemaining(t.expiresAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card p-5">
        <h3 className="font-display font-semibold text-[14px] text-ink">Request temporary access</h3>
        <form onSubmit={handleRequest} className="mt-3 space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Area">
              <select className="input" value={reqScope} onChange={(e) => setReqScope(e.target.value as AccessModuleKey)}>
                {ACCESS_MODULE_LIST.map((m) => (
                  <option key={m.key} value={m.key}>{m.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Duration">
              <select className="input" value={reqHours} onChange={(e) => setReqHours(Number(e.target.value))}>
                <option value={1}>1 hour</option>
                <option value={4}>4 hours</option>
                <option value={24}>24 hours</option>
                <option value={72}>3 days</option>
              </select>
            </Field>
          </div>
          <Field label="Reason" req>
            <textarea className="textarea" rows={2} value={reqReason} onChange={(e) => setReqReason(e.target.value)} placeholder="Explain why you need access..." />
          </Field>
          <button type="submit" className="btn-primary btn-sm" disabled={!reqReason.trim()}>
            Submit request
          </button>
        </form>
      </section>
    </div>
  );
}
