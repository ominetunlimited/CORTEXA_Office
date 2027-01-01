import React, { useEffect, useState } from 'react';
import {
  OFFLINE_BLOCK_SIZE,
  OFFLINE_SERIALS_EVENT,
  allocateSerialBlock,
  claimNextOfflineSerial,
  getActiveSerialBlock,
  getOfflineDeviceId,
  listSerialBlocks,
  remainingInBlock,
} from '../lib/offline-serials';
import { IcPlus, IcShield } from './icons';
import { cx } from '../lib/utils';

/**
 * Compact 50-serial offline block indicator & allocator shown in IssueDocuments
 * so receipts and official documents can be numbered offline with zero collisions.
 */
export function OfflineSerialPanel({
  orgId,
  prefix = 'RCP',
  docKind,
  recipient,
  onAssign,
}: {
  orgId: string;
  prefix?: string;
  docKind: string;
  recipient?: string;
  onAssign: (serial: string) => void;
}) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const sync = () => setTick((n) => n + 1);
    window.addEventListener(OFFLINE_SERIALS_EVENT, sync);
    return () => window.removeEventListener(OFFLINE_SERIALS_EVENT, sync);
  }, []);

  if (!orgId) return null;
  const active = getActiveSerialBlock(orgId, prefix);
  const remaining = remainingInBlock(active);
  const allBlocks = listSerialBlocks(orgId, prefix);
  const deviceId = getOfflineDeviceId();
  const low = active !== null && remaining <= 10;

  return (
    <div className="rounded-[12px] border border-line bg-surface-elevated/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-[12px]">
      <div className="flex items-center gap-2 min-w-0">
        <span className={cx('w-7 h-7 rounded-[8px] grid place-items-center shrink-0', low ? 'bg-brass-100 text-brass-700' : 'bg-pine-50 text-pine-700')}>
          <IcShield size={14} />
        </span>
        <div className="min-w-0">
          <p className="font-medium text-ink truncate">
            Offline serial block · <span className="font-mono text-[11px]">{deviceId}</span>
          </p>
          <p className={cx('text-[11px]', low ? 'text-brass-700 font-medium' : 'text-ink-faint')}>
            {active
              ? `${remaining} of ${OFFLINE_BLOCK_SIZE} left (${active.prefix} ${active.startSeq}–${active.endSeq})${low ? ' · allocate next block soon' : ''}`
              : `No active block (${allBlocks.length} used previously)`}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        <button
          type="button"
          className="btn-ghost btn-sm"
          onClick={() => allocateSerialBlock(orgId, prefix)}
          title={`Reserve next ${OFFLINE_BLOCK_SIZE} collision-free serial numbers on this device`}
        >
          <IcPlus size={13} /> Reserve {OFFLINE_BLOCK_SIZE}
        </button>
        <button
          type="button"
          className="btn-primary btn-sm"
          onClick={() => {
            const res = claimNextOfflineSerial({ orgId, prefix, docKind, recipient });
            onAssign(res.serial);
          }}
        >
          Use next serial
        </button>
      </div>
    </div>
  );
}
