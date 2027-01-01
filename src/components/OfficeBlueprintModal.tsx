import React, { useState } from 'react';
import {
  OFFICE_SCHEMAS, OFFICE_WORK_MODES, exportSchemaJson,
  type OfficeWorkspaceSchema, type WorkMode,
} from '../lib/office-schemas';
import { Modal } from './ui';
import { STUDIO_ASSETS } from '../lib/studio-assets';
import { cx } from '../lib/utils';
import { IcCheck, IcCopy, IcHybrid, IcRemote, IcOffline, IcCloud, IcLock, IcGov, IcCollab, IcShield } from './icons';

function ModeIcon({ mode, size = 15 }: { mode: WorkMode; size?: number }) {
  if (mode === 'online') return <IcCloud size={size} />;
  if (mode === 'remote') return <IcRemote size={size} />;
  if (mode === 'offline') return <IcOffline size={size} />;
  if (mode === 'airgapped') return <IcLock size={size} />;
  return <IcHybrid size={size} />;
}

function PostureIcon({ posture }: { posture: OfficeWorkspaceSchema['posture'] }) {
  if (posture === 'government') return <IcGov size={16} variant="branded" />;
  if (posture === 'hybrid_public_private') return <IcCollab size={16} variant="branded" />;
  if (posture === 'healthcare') return <IcShield size={16} variant="branded" />;
  return <IcHybrid size={16} variant="branded" />;
}

export function OfficeBlueprintModal({
  open,
  onClose,
  activeSchemaId,
  activeWorkMode,
  onSelectSchema,
  onSelectWorkMode,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  activeSchemaId: string;
  activeWorkMode: WorkMode;
  onSelectSchema: (id: string) => void;
  onSelectWorkMode: (mode: WorkMode) => void;
  onToast?: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [inspectId, setInspectId] = useState(activeSchemaId);
  const selected = OFFICE_SCHEMAS.find((s) => s.id === inspectId) ?? OFFICE_SCHEMAS[0];

  const handleCopyJson = async () => {
    const json = exportSchemaJson(selected, activeWorkMode);
    try {
      await navigator.clipboard.writeText(json);
      onToast?.('Workspace schema JSON copied', 'success');
    } catch {
      onToast?.('Could not access clipboard', 'error');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Office workspace blueprint"
      subtitle="Choose an operating schema for how your organisation collaborates, syncs, and governs records."
      w="max-w-4xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <button type="button" className="btn-ghost btn-sm" onClick={handleCopyJson}>
            <IcCopy size={14} /> Copy schema JSON
          </button>
          <div className="flex items-center gap-2">
            <button type="button" className="btn-ghost btn-sm" onClick={onClose}>Close</button>
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => {
                onSelectSchema(selected.id);
                onToast?.(`${selected.shortLabel} blueprint applied`, 'success');
                onClose();
              }}
            >
              <IcCheck size={14} /> Apply {selected.shortLabel}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Work mode selector */}
        <div>
          <p className="cx-kicker mb-2.5">Active operating mode</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2" role="radiogroup" aria-label="Operating mode">
            {OFFICE_WORK_MODES.map((m) => {
              const active = activeWorkMode === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onSelectWorkMode(m.value)}
                  className={cx(
                    'flex items-center gap-2 px-3 py-2.5 min-h-[44px] rounded-[12px] border text-left transition-colors cursor-pointer',
                    active
                      ? 'border-pine-600 bg-pine-50 text-ink font-semibold'
                      : 'border-line bg-surface-elevated/60 text-ink-soft hover:text-ink hover:border-control',
                  )}
                >
                  <span className={active ? 'text-pine-600' : 'text-ink-faint'}>
                    <ModeIcon mode={m.value} />
                  </span>
                  <span className="text-[12px] truncate">{m.shortLabel}</span>
                </button>
              );
            })}
          </div>
          <p className="text-[12px] text-ink-faint mt-2">
            {OFFICE_WORK_MODES.find((m) => m.value === activeWorkMode)?.summary}
          </p>
        </div>

        {/* Blueprint cards + live policy preview */}
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-4 items-stretch">
          <div className="space-y-2">
            <p className="cx-kicker">Institutional blueprints</p>
            {OFFICE_SCHEMAS.map((s) => {
              const isSelected = s.id === selected.id;
              const isActive = s.id === activeSchemaId;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setInspectId(s.id)}
                  className={cx(
                    'w-full flex items-start gap-3 p-3.5 rounded-[14px] border text-left transition-colors cursor-pointer min-h-[58px]',
                    isSelected
                      ? 'border-pine-600 bg-surface-elevated'
                      : 'border-line bg-card hover:bg-surface-elevated/60',
                  )}
                >
                  <span className="w-9 h-9 rounded-[11px] bg-paper border border-line-soft grid place-items-center shrink-0 mt-0.5">
                    <PostureIcon posture={s.posture} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                      <span className="truncate">{s.label}</span>
                      {isActive && <span className="font-mono text-[9.5px] text-pine-600 shrink-0">Active</span>}
                    </span>
                    <span className="block text-[11.5px] text-ink-faint mt-0.5 leading-snug">{s.tagline}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="rounded-[18px] border border-line bg-surface-elevated overflow-hidden flex flex-col">
            <div className="relative h-40 bg-[#170f42] overflow-hidden shrink-0">
              {selected.imageUrl ? (
                <img
                  src={selected.imageUrl}
                  alt={selected.label}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <img
                  src={STUDIO_ASSETS.orbitalEmblem}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover opacity-85"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#170f42]/92 via-[#170f42]/38 to-transparent" />
              <div className="absolute bottom-3 left-4 right-4 text-white">
                <p className="font-mono text-[9.5px] tracking-[0.12em] uppercase text-[#91eaf1]">
                  {selected.posture.replace(/_/g, ' ')} · {selected.collaboration.topology.replace(/_/g, ' ')}
                </p>
                <p className="font-editorial text-[20px] leading-tight mt-0.5">{selected.shortLabel} schema</p>
              </div>
            </div>

            <div className="p-4 space-y-4 flex-1 text-[12px]">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-b border-line-soft pb-3.5">
                <div>
                  <dt className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-faint">Offline cache</dt>
                  <dd className="font-medium text-ink tabular-nums mt-0.5">{selected.sync.offlineCacheDays} days</dd>
                </div>
                <div>
                  <dt className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-faint">Retention</dt>
                  <dd className="font-medium text-ink tabular-nums mt-0.5">{selected.governance.defaultRetentionYears} years</dd>
                </div>
                <div>
                  <dt className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-faint">Signatures</dt>
                  <dd className="font-medium text-ink mt-0.5 capitalize">{selected.governance.signaturePosture.replace(/_/g, ' ')}</dd>
                </div>
                <div>
                  <dt className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-faint">Audit log</dt>
                  <dd className="font-medium text-ink mt-0.5 capitalize">{selected.governance.auditGranularity}</dd>
                </div>
              </dl>

              <div>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-faint mb-1.5">Classification tiers</p>
                <p className="text-[12px] text-ink-soft">
                  {selected.governance.classificationLevels.join(' · ')}
                </p>
              </div>

              <div>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-faint mb-1.5">Key capabilities</p>
                <ul className="space-y-1.5 text-ink-soft">
                  {selected.highlights.map((h) => (
                    <li key={h} className="flex items-start gap-2">
                      <span className="text-pine-600 mt-0.5 shrink-0"><IcCheck size={13} /></span>
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
