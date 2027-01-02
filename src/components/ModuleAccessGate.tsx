import { LOCAL_SUITES } from '../lib/suites';
import React, { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import {
  ACCESS_TOKEN_EVENT,
  checkModuleAccess,
  createAccessRequest,
  formatRemaining,
  loadAccessRequests,
  loadAccessTokens,
  redeemAccessToken,
  type AccessModuleKey,
} from '../lib/access-control';
import { IcLock, IcShield, IcCheck, IcClock, IcArrowLeft, IcVerified } from './icons';
import { cx } from '../lib/utils';

/* ==========================================================================
   MODULE ACCESS GATE
   --------------------------------------------------------------------------
   Wraps restricted ecosystem modules (Finance, Assets, Executive Desk,
   Administration, Reports, Archive, and restricted Chat channels).

   • Authorised by role or appointment -> renders children cleanly.
   • Authorised via scoped Access Token -> shows a quiet, single-line
     validity strip above children (scope + remaining duration).
   • Denied -> displays a dignified Restricted Access screen with working
     Access Token redemption and an audited Request Access workflow.
   ========================================================================== */

interface Props {
  module: AccessModuleKey;
  children: React.ReactNode;
  compact?: boolean;
  onBack?: () => void;
}

export function ModuleAccessGate({ module, children, compact = false, onBack }: Props) {
  const { me, org, nav, toast, logEvent } = useStore();
  const [, setTick] = useState(0);
  const [code, setCode] = useState('');
  const [codeErr, setCodeErr] = useState('');
  const [reqOpen, setReqOpen] = useState(false);
  const [reqHours, setReqHours] = useState(24);
  const [reqReason, setReqReason] = useState('');
  const [reqSent, setReqSent] = useState(false);
  const [bannerHidden, setBannerHidden] = useState(false);

  useEffect(() => {
    const sync = () => setTick((n) => n + 1);
    window.addEventListener(ACCESS_TOKEN_EVENT, sync);
    // Refresh remaining-time indicator once per minute
    const iv = window.setInterval(sync, 60_000);
    return () => {
      window.removeEventListener(ACCESS_TOKEN_EVENT, sync);
      window.clearInterval(iv);
    };
  }, []);

  // On a live workspace the server decides who may read what (permissions and row security).
  // Browser-held role lists and tokens must not add to or override that.
  if (!LOCAL_SUITES) return <>{children}</>;

  const tokens = loadAccessTokens();
  const decision = checkModuleAccess(me, module, tokens);

  const pendingMine = me
    ? loadAccessRequests().some(
        (r) => r.orgId === me.orgId && r.userId === me.id && r.status === 'pending' && r.scopes.includes(module),
      )
    : false;

  const handleRedeem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!me) return;
    setCodeErr('');
    const res = redeemAccessToken(code, me);
    if (!res.ok || !res.token) {
      setCodeErr(res.error ?? 'Token could not be redeemed.');
      logEvent('Denied access token attempt', 'access_token', `${decision.module.shortLabel} · ${code.trim().slice(0, 20)}`);
      return;
    }
    logEvent(
      `Redeemed access token (${res.token.scopes.join(', ')})`,
      'access_token',
      `${res.token.code} · expires ${new Date(res.token.expiresAt).toLocaleString()}`,
    );
    if (res.token.scopes.includes(module)) {
      toast(`Temporary access unlocked for ${decision.module.label}`, 'success');
    } else {
      toast(`Token accepted for ${res.token.scopes.join(', ')}, not ${decision.module.shortLabel}.`, 'info');
    }
    setCode('');
    setTick((n) => n + 1);
  };

  const handleRequest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!me || !org || !reqReason.trim()) return;
    createAccessRequest({
      orgId: org.id,
      user: me,
      scopes: [module],
      durationHours: reqHours,
      reason: reqReason,
    });
    logEvent('Requested temporary access token', 'access_token', `${decision.module.label} (${reqHours}h)`);
    setReqSent(true);
    setReqOpen(false);
    setReqReason('');
    toast('Access request sent to Administrators and Executive Director.', 'success');
  };

  if (decision.allowed) {
    return (
      <>
        {decision.via === 'token' && decision.token && !bannerHidden && (
          <div
            role="status"
            className="mb-4 rounded-[12px] border border-brass-300/60 bg-brass-50/70 px-3.5 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-soft"
          >
            <span className="inline-flex items-center gap-1.5 font-medium text-ink">
              <IcVerified size={14} className="text-brass-600" />
              Token access active
            </span>
            <span aria-hidden="true" className="text-ink-faint">·</span>
            <span className="font-mono text-[11px] text-ink">{decision.token.code}</span>
            <span aria-hidden="true" className="text-ink-faint">·</span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <IcClock size={12} className="text-ink-faint" />
              {formatRemaining(decision.token.expiresAt)}
            </span>
            <span aria-hidden="true" className="text-ink-faint hidden sm:inline">·</span>
            <span className="text-ink-faint hidden sm:inline truncate">
              Issued by {decision.token.issuedByName}
            </span>
            <button
              type="button"
              onClick={() => setBannerHidden(true)}
              className="ml-auto text-[11px] text-ink-faint hover:text-ink cursor-pointer"
            >
              Hide
            </button>
          </div>
        )}
        {children}
      </>
    );
  }

  return (
    <div className={cx('w-full', compact ? 'p-4 sm:p-6' : 'py-6 sm:py-10')}>
      <div className={cx('mx-auto card p-6 sm:p-8', compact ? 'max-w-lg' : 'max-w-2xl')}>
        <div className="flex items-start gap-4">
          <div className="w-11 h-11 rounded-[12px] border border-line bg-surface-elevated grid place-items-center text-brass-600 shrink-0">
            <IcLock size={20} variant="branded" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="cx-kicker">Restricted area</p>
            <h1 className="font-editorial font-medium text-[26px] sm:text-[30px] leading-tight text-ink mt-1">
              {decision.module.label}
            </h1>
            <p className="text-[13px] text-ink-soft leading-relaxed mt-2">
              {decision.module.description}
            </p>
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-line-soft space-y-1.5 text-[12.5px] text-ink-soft">
          <p className="flex items-start gap-2">
            <IcShield size={14} className="text-pine-600 mt-0.5 shrink-0" />
            <span>
              <strong className="text-ink font-medium">Authorised roles:</strong> {decision.module.rolesSummary}.
            </span>
          </p>
          {me && (
            <p className="text-[12px] text-ink-faint pl-6">
              Signed in as {me.name} · {me.title} · {me.role}
            </p>
          )}
        </div>

        {/* Redeem Scoped Access Token */}
        <form onSubmit={handleRedeem} className="mt-6 pt-5 border-t border-line-soft">
          <label htmlFor={`tok-${module}`} className="block text-[12px] font-semibold text-ink mb-1.5">
            Enter an access token
          </label>
          <p className="text-[11.5px] text-ink-faint mb-3">
            If the Executive Director or an Administrator issued you a time-limited token for this area, paste it below to unlock immediately.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id={`tok-${module}`}
              type="text"
              value={code}
              onChange={(e) => { setCode(e.target.value.toUpperCase()); setCodeErr(''); }}
              placeholder="CTX-FIN-XXXX-XXX"
              className="input font-mono tracking-wider uppercase flex-1"
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" className="btn-primary whitespace-nowrap shrink-0" disabled={!code.trim()}>
              Unlock access
            </button>
          </div>
          {codeErr && (
            <p role="alert" className="mt-2 text-[12px] text-clay-600">
              {codeErr}
            </p>
          )}
        </form>

        {/* Request Access */}
        <div className="mt-5 pt-5 border-t border-line-soft flex flex-wrap items-center gap-3">
          {pendingMine || reqSent ? (
            <span className="inline-flex items-center gap-1.5 text-[12.5px] text-moss-700">
              <IcCheck size={14} />
              Access request pending administrator review
            </span>
          ) : !reqOpen ? (
            <button type="button" className="btn-ghost" onClick={() => setReqOpen(true)}>
              Request temporary access
            </button>
          ) : null}

          <button
            type="button"
            className="btn-ghost ml-auto"
            onClick={() => (onBack ? onBack() : nav({ name: 'dashboard' }))}
          >
            <IcArrowLeft size={14} />
            {onBack ? 'Back' : 'Return to workspace'}
          </button>
        </div>

        {reqOpen && (
          <form onSubmit={handleRequest} className="mt-4 pt-4 border-t border-line-soft space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11.5px] font-medium text-ink-soft mb-1">Duration needed</label>
                <select
                  className="input"
                  value={reqHours}
                  onChange={(e) => setReqHours(Number(e.target.value))}
                >
                  <option value={1}>1 hour</option>
                  <option value={4}>4 hours</option>
                  <option value={24}>24 hours</option>
                  <option value={72}>3 days</option>
                  <option value={168}>7 days</option>
                </select>
              </div>
              <div className="flex items-end text-[11.5px] text-ink-faint pb-2">
                Reviewed in Central Administration &amp; logged in the audit trail.
              </div>
            </div>
            <div>
              <label className="block text-[11.5px] font-medium text-ink-soft mb-1">Operational reason</label>
              <textarea
                rows={2}
                required
                className="textarea"
                value={reqReason}
                onChange={(e) => setReqReason(e.target.value)}
                placeholder="State why temporary access is required..."
              />
            </div>
            <div className="flex gap-2">
              <button type="submit" className="btn-primary btn-sm" disabled={!reqReason.trim()}>
                Send request
              </button>
              <button type="button" className="btn-ghost btn-sm" onClick={() => setReqOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
