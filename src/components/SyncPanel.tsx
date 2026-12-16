/* Stage 9A: the honest view of what has and has not reached the server.
   Lists changes waiting on this device, and gives the person the decision when a change collides with someone else's. */
import { useState } from 'react';
import { useStore } from '../lib/store';
import { Modal } from './ui';
import { conflictRows } from '../lib/sync-service';
import { relTime } from '../lib/utils';
import type { Op } from '../lib/outbox';
import type { SyncMark } from '../lib/types';
import { IcAlert, IcClock } from './icons';

export function SyncBadge({ mark }: { mark?: SyncMark }) {
  if (!mark) return null;
  return mark === 'conflict'
    ? <span className="chip bg-clay-100 text-clay-700 shrink-0" title="Someone else changed this. Open the sync panel to decide."><IcAlert size={10} /> Needs your decision</span>
    : <span className="chip bg-brass-100 text-brass-700 shrink-0" title="Saved on this device. Not yet confirmed by the server."><IcClock size={10} /> Waiting to sync</span>;
}

const STATE_TEXT: Record<Op['state'], string> = {
  pending: 'Waiting to be sent', failed: 'Could not be sent after several tries', conflict: 'Someone else changed this', rejected: 'Not accepted by the server',
};

export function SyncList({ compact = false }: { compact?: boolean }) {
  const { syncOps, resolveSync, retrySync, sync } = useStore();
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
  if (syncOps.length === 0) {
    return (
      <p className="text-[12.5px] text-ink-soft">
        {sync.state === 'offline' ? 'No changes are waiting. Anything you create or edit now will be kept on this device and sent when you are back online.'
          : 'Nothing is waiting. Everything you have done has reached the server.'}
      </p>
    );
  }
  return (
    <div className="space-y-2">
      {sync.failed > 0 && (
        <div className="flex items-center gap-2 text-[12.5px] text-clay-700">
          <span>Some changes could not be sent.</span>
          <button className="btn-secondary btn-sm" disabled={busy} onClick={() => run(retrySync)}>Try again</button>
        </div>
      )}
      <ul className="divide-y divide-line-soft rounded-lg border border-line-soft">
        {syncOps.map((op) => {
          const rows = op.state === 'conflict' ? conflictRows(op) : [];
          return (
            <li key={op.id} className="p-3">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-ink break-words">{op.label}</p>
                  <p className="text-[11.5px] text-ink-faint">{STATE_TEXT[op.state]} · made {relTime(op.clientAt)}</p>
                  {op.error && op.state !== 'pending' && <p className="text-[12px] text-clay-700 mt-1">{op.error}</p>}
                </div>
                {op.state === 'rejected' && <button className="btn-ghost btn-sm" disabled={busy} onClick={() => run(() => resolveSync(op.id, 'discard'))}>Dismiss</button>}
                {op.state === 'conflict' && !compact && <button className="btn-secondary btn-sm" onClick={() => setOpenId(openId === op.id ? null : op.id)}>{openId === op.id ? 'Hide' : 'Review'}</button>}
                {op.state === 'conflict' && compact && <span className="text-[11px] text-clay-700 font-semibold">Review in the sync panel</span>}
              </div>
              {op.state === 'conflict' && openId === op.id && (
                <div className="mt-3 rounded-lg bg-pine-50 p-3 space-y-2">
                  {rows.length === 0
                    ? <p className="text-[12.5px] text-ink-soft">The record was changed after you opened it.</p>
                    : (
                      <table className="w-full text-[12px]">
                        <thead><tr className="text-left text-ink-faint"><th className="py-1 pr-2 font-semibold">Field</th><th className="py-1 pr-2 font-semibold">Your change</th><th className="py-1 font-semibold">Now on the server</th></tr></thead>
                        <tbody>{rows.map((r) => <tr key={r.field} className="align-top"><td className="py-1 pr-2 text-ink-soft">{r.field}</td><td className="py-1 pr-2 text-ink break-words">{r.mine}</td><td className="py-1 text-ink break-words">{r.theirs}</td></tr>)}</tbody>
                      </table>
                    )}
                  <div className="flex gap-2 flex-wrap">
                    <button className="btn-primary btn-sm" disabled={busy} onClick={() => run(() => resolveSync(op.id, 'mine'))}>Keep my change</button>
                    <button className="btn-secondary btn-sm" disabled={busy} onClick={() => run(() => resolveSync(op.id, 'theirs'))}>Keep what is on the server</button>
                  </div>
                  <p className="text-[11.5px] text-ink-faint">Keeping your change saves it over the newer version. The newer version stays in the record's history.</p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function SyncPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { sync } = useStore();
  return (
    <Modal open={open} onClose={onClose} title="Synchronisation" subtitle={sync.lastSyncedAt ? `Last confirmed by the server ${relTime(sync.lastSyncedAt)}` : 'Not yet confirmed by the server in this session'} w="max-w-xl">
      <SyncList />
      {!sync.durable && (
        <p className="mt-3 text-[12px] text-clay-700">This browser cannot keep changes on the device. If you close this tab before they are sent, they will be lost.</p>
      )}
    </Modal>
  );
}
