import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { EmptyState, Field, Modal } from './ui';
import { IcPlus, IcDownload, IcSearch } from './icons';
import { cx, dateOnly, download, fmtDate, toCSV } from '../lib/utils';
import { getActiveOfficeSchema, type OrgPosture } from '../lib/office-schemas';
import {
  FIN_SCHEMA_EVENT,
  loadFinanceSchemas,
  saveFinanceSchema,
  loadExtendedFinanceRecords,
  addExtendedFinanceRecord,
  updateExtendedFinanceStatus,
  type FinanceDirection,
  type FinanceRecordSchema,
  type ExtendedFinanceRecord,
} from '../lib/finance-schemas';

export function AdaptiveFinanceLedger() {
  const { me, org, departments, fmtMoney, canUser, toast } = useStore();
  const [tick, setTick] = useState(0);
  const [showAllPostures, setShowAllPostures] = useState(false);
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [entrySchema, setEntrySchema] = useState<FinanceRecordSchema | null>(null);
  const [newSchemaOpen, setNewSchemaOpen] = useState(false);

  useEffect(() => {
    const onChange = () => setTick((n) => n + 1);
    window.addEventListener(FIN_SCHEMA_EVENT, onChange);
    return () => window.removeEventListener(FIN_SCHEMA_EVENT, onChange);
  }, []);

  const activeSchema = useMemo(() => getActiveOfficeSchema(org?.sector), [org?.sector]);
  const allSchemas = useMemo(() => loadFinanceSchemas(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const visibleSchemas = useMemo(() => {
    if (showAllPostures) return allSchemas;
    return allSchemas.filter((s) => s.postures.includes('all') || s.postures.includes(activeSchema.posture));
  }, [allSchemas, showAllPostures, activeSchema.posture]);

  const records = useMemo(() => loadExtendedFinanceRecords(me?.orgId), [me?.orgId, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const filtered = records.filter((r) => {
    if (typeFilter && r.schemaId !== typeFilter) return false;
    if (!q.trim()) return true;
    const qq = q.toLowerCase();
    return [r.ref, r.schemaName, r.party, r.description, r.category, ...Object.values(r.customValues)]
      .some((v) => String(v ?? '').toLowerCase().includes(qq));
  });

  const canRecord = canUser('finance') || canUser('manageOrg') || me?.role === 'Organisation Admin' || me?.role === 'Super Admin';

  const exportCsv = () => {
    const rows = filtered.map((r) => ({
      Ref: r.ref,
      Type: r.schemaName,
      Direction: r.direction,
      Date: r.date,
      Party: r.party,
      Description: r.description,
      Amount: r.amount,
      Tax: r.taxAmount ?? 0,
      Status: r.status,
      RecordedBy: r.recordedByName,
      ...r.customValues,
    }));
    download(`cortexa-finance-records-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(rows), 'text/csv');
    toast('Financial records exported to CSV');
  };

  return (
    <div className="space-y-4">
      {/* Record Types Shelf */}
      <div className="card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[10.5px] font-mono uppercase tracking-[0.1em] text-ink-faint">
              Office posture · {activeSchema.shortLabel}
            </p>
            <h3 className="font-display font-bold text-[15px] text-ink mt-0.5">
              Financial record types ({visibleSchemas.length})
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => setShowAllPostures((v) => !v)}
            >
              {showAllPostures ? 'Show office-recommended' : `Show all ${allSchemas.length} types`}
            </button>
            {canRecord && (
              <button type="button" className="btn-ghost btn-sm" onClick={() => setNewSchemaOpen(true)}>
                <IcPlus size={13} /> Custom type
              </button>
            )}
          </div>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {visibleSchemas.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => canRecord && setEntrySchema(s)}
              className="text-left p-3 rounded-[11px] border border-line bg-surface-elevated/30 hover:bg-surface-elevated hover:border-pine-600/60 transition-colors cursor-pointer"
            >
              <p className="text-[10px] font-mono text-ink-faint uppercase">
                {s.code} · {s.direction}
              </p>
              <p className="text-[13px] font-semibold text-ink mt-0.5 truncate">{s.name}</p>
              <p className="text-[11px] text-ink-soft mt-0.5 line-clamp-2">{s.description}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Filter & Actions */}
      <div className="card p-3 flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-2 flex-1 min-w-[200px] px-2.5 h-[36px] rounded-[9px] border border-line bg-surface-elevated/50">
          <IcSearch size={14} className="text-ink-faint shrink-0" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search vouchers, PO numbers, grant codes, claims…"
            className="bg-transparent border-0 outline-none text-[12.5px] text-ink w-full placeholder:text-ink-faint"
          />
        </div>
        <select className="input !w-auto !py-1.5 text-[12.5px]" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
          <option value="">All record types</option>
          {allSchemas.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <button type="button" className="btn-ghost btn-sm" onClick={exportCsv}>
          <IcDownload size={13} /> Export CSV
        </button>
      </div>

      {/* Ledger Table */}
      <div className="card overflow-x-auto">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<IcPlus size={20} />}
            title="No entries match"
            body="Select any record type above — Payment Voucher, Grant Receipt, Payroll, HMO Claim, Tuition, Purchase Order, or custom — to log a financial entry."
          />
        ) : (
          <table className="w-full min-w-[820px]">
            <thead>
              <tr>
                <th className="th">Ref</th>
                <th className="th">Record type</th>
                <th className="th">Date</th>
                <th className="th">Counterparty</th>
                <th className="th">Details &amp; fields</th>
                <th className="th text-right">Amount</th>
                <th className="th">Status</th>
                <th className="th">Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} className="tr-hover">
                  <td className="td ref text-pine-700 whitespace-nowrap">{r.ref}</td>
                  <td className="td text-[12px] font-medium text-ink whitespace-nowrap">{r.schemaName}</td>
                  <td className="td text-[12px] text-ink-soft whitespace-nowrap">{fmtDate(r.date)}</td>
                  <td className="td text-[12.5px] font-medium text-ink">{r.party}</td>
                  <td className="td min-w-[200px]">
                    <p className="text-[12.5px] text-ink-soft">{r.description}</p>
                    {Object.entries(r.customValues).length > 0 && (
                      <p className="text-[10.5px] font-mono text-ink-faint mt-0.5">
                        {Object.entries(r.customValues).filter(([, v]) => v).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join(' · ')}
                      </p>
                    )}
                  </td>
                  <td className={cx(
                    'td ref text-right font-bold tabular-nums whitespace-nowrap',
                    r.direction === 'inflow' ? 'text-pine-700' : r.direction === 'outflow' ? 'text-clay-600' : 'text-ink-soft',
                  )}>
                    {r.direction === 'inflow' ? '+' : r.direction === 'outflow' ? '−' : ''}{fmtMoney(r.amount)}
                  </td>
                  <td className="td text-[12px] text-ink-soft whitespace-nowrap">{r.status}</td>
                  <td className="td whitespace-nowrap">
                    {canRecord && r.status === 'Submitted' && (
                      <button type="button" className="btn-ghost btn-sm" onClick={() => { updateExtendedFinanceStatus(r.id, 'Approved'); toast(`${r.ref} approved`); }}>
                        Approve
                      </button>
                    )}
                    {canRecord && r.status === 'Approved' && (
                      <button type="button" className="btn-ghost btn-sm" onClick={() => { updateExtendedFinanceStatus(r.id, 'Posted'); toast(`${r.ref} posted to ledger`); }}>
                        Post
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Entry Modal */}
      {entrySchema && me && (
        <FinanceEntryModal
          schema={entrySchema}
          departments={departments}
          onClose={() => setEntrySchema(null)}
          onSave={(payload) => {
            addExtendedFinanceRecord({
              orgId: me.orgId,
              schemaId: entrySchema.id,
              schemaCode: entrySchema.code,
              schemaName: entrySchema.name,
              direction: entrySchema.direction,
              party: payload.party,
              description: payload.description,
              amount: payload.amount,
              taxAmount: payload.taxAmount,
              date: payload.date,
              departmentId: payload.departmentId || undefined,
              category: entrySchema.defaultCategory,
              status: entrySchema.requiresApproval ? 'Submitted' : 'Posted',
              customValues: payload.customValues,
              recordedById: me.id,
              recordedByName: me.name,
            });
            setEntrySchema(null);
            toast(`${entrySchema.name} recorded`);
          }}
        />
      )}

      {/* Custom Finance Record Type Modal */}
      {newSchemaOpen && (
        <CreateFinanceSchemaModal
          defaultPosture={activeSchema.posture}
          onClose={() => setNewSchemaOpen(false)}
          onSave={(s) => {
            saveFinanceSchema(s);
            setNewSchemaOpen(false);
            toast(`Finance record type "${s.name}" created`);
          }}
        />
      )}
    </div>
  );
}

function FinanceEntryModal({
  schema,
  departments,
  onClose,
  onSave,
}: {
  schema: FinanceRecordSchema;
  departments: { id: string; name: string }[];
  onClose: () => void;
  onSave: (p: { party: string; description: string; amount: number; taxAmount?: number; date: string; departmentId: string; customValues: Record<string, string> }) => void;
}) {
  const [party, setParty] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [taxAmount, setTaxAmount] = useState('');
  const [date, setDate] = useState(dateOnly(0));
  const [departmentId, setDepartmentId] = useState('');
  const [customValues, setCustomValues] = useState<Record<string, string>>({});

  const valid = party.trim() && description.trim() && Number(amount) > 0;

  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-lg"
      title={`Record ${schema.name}`}
      subtitle={`${schema.code} · ${schema.direction} · ${schema.requiresApproval ? 'Requires approval' : 'Direct posting'}`}
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!valid}
            onClick={() => onSave({
              party: party.trim(),
              description: description.trim(),
              amount: Number(amount),
              taxAmount: taxAmount ? Number(taxAmount) : undefined,
              date,
              departmentId,
              customValues,
            })}
          >
            Save entry
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={schema.partyLabel} req>
          <input className="input" value={party} onChange={(e) => setParty(e.target.value)} />
        </Field>
        <Field label="Description" req>
          <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount" req>
            <input type="number" min="0" className="input" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Date" req>
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Department">
            <select className="input" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">General</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          {schema.taxApplicable && (
            <Field label="Tax / VAT (optional)">
              <input type="number" min="0" className="input" value={taxAmount} onChange={(e) => setTaxAmount(e.target.value)} placeholder="0" />
            </Field>
          )}
        </div>

        {schema.fields.length > 0 && (
          <div className="pt-2 border-t border-line-soft grid sm:grid-cols-2 gap-3">
            {schema.fields.map((f) => (
              <Field key={f.key} label={f.label} req={f.required}>
                {f.type === 'select' ? (
                  <select
                    className="input"
                    value={customValues[f.key] ?? ''}
                    onChange={(e) => setCustomValues((p) => ({ ...p, [f.key]: e.target.value }))}
                  >
                    <option value="">Select…</option>
                    {(f.options ?? []).map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                  </select>
                ) : (
                  <input
                    type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                    className="input"
                    placeholder={f.placeholder}
                    value={customValues[f.key] ?? ''}
                    onChange={(e) => setCustomValues((p) => ({ ...p, [f.key]: e.target.value }))}
                  />
                )}
              </Field>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

function CreateFinanceSchemaModal({
  defaultPosture,
  onClose,
  onSave,
}: {
  defaultPosture: OrgPosture;
  onClose: () => void;
  onSave: (s: FinanceRecordSchema) => void;
}) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [direction, setDirection] = useState<FinanceDirection>('outflow');
  const [partyLabel, setPartyLabel] = useState('Counterparty');
  const [category, setCategory] = useState('Custom Ledger');
  const [description, setDescription] = useState('');
  const [fieldLabel, setFieldLabel] = useState('');
  const [customFields, setCustomFields] = useState<string[]>(['Reference Number']);

  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-lg"
      title="Create custom financial record type"
      subtitle="Add any voucher, levy, fee, grant, asset, or treasury ledger your office uses."
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!name.trim()}
            onClick={() => onSave({
              id: `fs_custom_${Date.now()}`,
              code: (code.trim() || name.trim().slice(0, 3)).toUpperCase().slice(0, 4),
              name: name.trim(),
              direction,
              postures: [defaultPosture, 'all'],
              description: description.trim() || `Custom ${direction} financial record type.`,
              partyLabel: partyLabel.trim() || 'Counterparty',
              requiresApproval: true,
              taxApplicable: true,
              defaultCategory: category.trim() || 'Custom',
              enabled: true,
              fields: customFields.map((lbl, idx) => ({
                key: lbl.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 18) || `field_${idx}`,
                label: lbl,
                type: 'text',
              })),
            })}
          >
            Save record type
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-[1fr_100px] gap-3">
          <Field label="Record type name" req>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Fuel Coupon, Board Sitting Allowance" />
          </Field>
          <Field label="Code">
            <input className="input font-mono uppercase" maxLength={4} value={code} onChange={(e) => setCode(e.target.value)} placeholder="BSA" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Direction">
            <select className="input" value={direction} onChange={(e) => setDirection(e.target.value as FinanceDirection)}>
              <option value="inflow">Inflow (money in)</option>
              <option value="outflow">Outflow (money out)</option>
              <option value="neutral">Neutral / Reconciliation</option>
            </select>
          </Field>
          <Field label="Counterparty label">
            <input className="input" value={partyLabel} onChange={(e) => setPartyLabel(e.target.value)} />
          </Field>
        </div>
        <Field label="Category">
          <input className="input" value={category} onChange={(e) => setCategory(e.target.value)} />
        </Field>
        <Field label="Description">
          <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <div className="pt-2 border-t border-line-soft space-y-2">
          <p className="text-[11.5px] font-semibold text-ink">Extra custom fields</p>
          <div className="flex flex-wrap gap-1.5">
            {customFields.map((lbl, i) => (
              <span key={i} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] bg-surface-elevated border border-line text-[11.5px] text-ink-soft">
                {lbl}
                <button type="button" className="text-clay-600 cursor-pointer" onClick={() => setCustomFields((p) => p.filter((_, idx) => idx !== i))}>×</button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input className="input flex-1" value={fieldLabel} onChange={(e) => setFieldLabel(e.target.value)} placeholder="e.g. Grant Line, Vehicle Reg, Cost Centre" />
            <button
              type="button"
              className="btn-ghost"
              onClick={() => { if (fieldLabel.trim()) { setCustomFields((p) => [...p, fieldLabel.trim()]); setFieldLabel(''); } }}
            >
              Add field
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
