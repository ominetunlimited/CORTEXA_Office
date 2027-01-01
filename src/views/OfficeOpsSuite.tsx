import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { Field, Modal, Tabs, Toggle } from '../components/ui';
import { IcPlus, IcSearch, IcCheck, IcX } from '../components/icons';
import { cx } from '../lib/utils';
import {
  OFFICE_OPS_EVENT,
  exportOpsCsv,
  fmtMoney,
  loadOfficeOps,
  saveOfficeOps,
  type CourierRecord,
  type FacilityWorkOrder,
  type FleetTrip,
  type FleetVehicle,
  type InventoryItem,
  type OfficeOpsState,
  type RoomBooking,
  type VisitorRecord,
} from '../lib/office-ops-modules';

function useOpsState() {
  const { me, toast } = useStore();
  const orgId = me?.orgId;
  const [state, setState] = useState<OfficeOpsState>(() => loadOfficeOps(orgId));
  useEffect(() => {
    setState(loadOfficeOps(orgId));
    const sync = () => setState(loadOfficeOps(orgId));
    window.addEventListener(OFFICE_OPS_EVENT, sync);
    return () => window.removeEventListener(OFFICE_OPS_EVENT, sync);
  }, [orgId]);
  const update = (next: OfficeOpsState, msg?: string) => {
    setState(next);
    saveOfficeOps(orgId, next);
    if (msg) toast(msg, 'success');
  };
  return { state, update, me };
}

function OpsKpi({ label, value, sub, tone }: { label: string; value: string | number; sub?: string; tone?: 'pine' | 'clay' | 'brass' }) {
  return (
    <div className="card p-4">
      <p className="text-[11px] font-medium text-ink-faint">{label}</p>
      <p className={cx('font-display font-bold text-[22px] tabular-nums mt-1', tone === 'pine' ? 'text-pine-600' : tone === 'clay' ? 'text-clay-600' : tone === 'brass' ? 'text-brass-600' : 'text-ink')}>
        {value}
      </p>
      {sub && <p className="text-[11px] text-ink-faint mt-0.5">{sub}</p>}
    </div>
  );
}

/* ── 1. Front Desk: Visitors, Mailroom/Courier & Lost & Found ─────────── */
export function VisitorsView() {
  const { state, update } = useOpsState();
  const [tab, setTab] = useState<'visitors' | 'couriers' | 'lost'>('visitors');
  const [q, setQ] = useState('');
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [courierOpen, setCourierOpen] = useState(false);
  const [lostOpen, setLostOpen] = useState(false);

  const onSite = state.visitors.filter((v) => v.status === 'On Site').length;
  const pendingCouriers = state.couriers.filter((c) => c.status !== 'Delivered' && c.status !== 'Collected').length;
  const custodyItems = state.lostFound.filter((l) => l.status === 'In Custody').length;

  const ql = q.trim().toLowerCase();
  const visitors = state.visitors.filter((v) => !ql || [v.fullName, v.organisation, v.hostName, v.badgeNo, v.purpose].some((s) => s.toLowerCase().includes(ql)));
  const couriers = state.couriers.filter((c) => !ql || [c.trackingNo, c.carrier, c.counterparty, c.description, c.assignedTo].some((s) => s.toLowerCase().includes(ql)));
  const lost = state.lostFound.filter((l) => !ql || [l.ref, l.item, l.locationFound, l.foundBy].some((s) => s.toLowerCase().includes(ql)));

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-pine-600">Reception &amp; Mailroom</p>
          <h1 className="font-display font-extrabold text-[24px] text-ink tracking-tight">Front Desk &amp; Visitor Log</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={() => exportOpsCsv('visitor-log.csv', ['Badge', 'Name', 'Organisation', 'Host', 'Purpose', 'Status', 'Check In', 'Check Out'], state.visitors.map((v) => [v.badgeNo, v.fullName, v.organisation, v.hostName, v.purpose, v.status, v.checkInAt, v.checkOutAt ?? '']))}
          >
            Export CSV
          </button>
          {tab === 'visitors' && <button type="button" className="btn-primary btn-sm" onClick={() => setCheckInOpen(true)}><IcPlus size={13} /> Check in visitor</button>}
          {tab === 'couriers' && <button type="button" className="btn-primary btn-sm" onClick={() => setCourierOpen(true)}><IcPlus size={13} /> Log courier</button>}
          {tab === 'lost' && <button type="button" className="btn-primary btn-sm" onClick={() => setLostOpen(true)}><IcPlus size={13} /> Log item</button>}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <OpsKpi label="Visitors on site" value={onSite} tone="pine" />
        <OpsKpi label="Total visitor entries" value={state.visitors.length} />
        <OpsKpi label="Active parcels / mail" value={pendingCouriers} tone={pendingCouriers > 0 ? 'brass' : undefined} />
        <OpsKpi label="Lost & found in custody" value={custodyItems} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          active={tab}
          onChange={(id) => setTab(id as typeof tab)}
          tabs={[
            { id: 'visitors', label: 'Visitor Log', count: state.visitors.length },
            { id: 'couriers', label: 'Courier & Dispatch', count: state.couriers.length },
            { id: 'lost', label: 'Lost & Found', count: state.lostFound.length },
          ]}
        />
        <div className="relative w-full sm:w-64">
          <IcSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
          <input className="input pl-9" placeholder="Filter records…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {tab === 'visitors' && (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {visitors.length === 0 ? <p className="p-6 text-center text-[13px] text-ink-faint">No visitor records match.</p> : visitors.map((v) => (
            <div key={v.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-semibold text-ink">
                  {v.fullName} <span className="font-normal text-ink-faint">· {v.organisation}</span>
                </p>
                <p className="text-[12px] text-ink-soft mt-0.5">
                  Badge <span className="font-mono">{v.badgeNo}</span> · Host: {v.hostName} · {v.purpose}
                </p>
                <p className="text-[11px] font-mono text-ink-faint mt-0.5">
                  In: {new Date(v.checkInAt).toLocaleString()} {v.checkOutAt ? `· Out: ${new Date(v.checkOutAt).toLocaleString()}` : ''} · {v.idVerified ? 'ID checked' : 'ID pending'} · {v.safetyBriefed ? 'Safety briefed' : 'Briefing pending'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className={cx('text-[12px] font-medium', v.status === 'On Site' ? 'text-pine-600' : 'text-ink-faint')}>{v.status}</span>
                {v.status === 'On Site' && (
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => update({
                      ...state,
                      visitors: state.visitors.map((x) => (x.id === v.id ? { ...x, status: 'Checked Out', checkOutAt: new Date().toISOString() } : x)),
                    }, `${v.fullName} checked out`)}
                  >
                    Check out
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'couriers' && (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {couriers.length === 0 ? <p className="p-6 text-center text-[13px] text-ink-faint">No courier records match.</p> : couriers.map((c) => (
            <div key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-semibold text-ink">
                  {c.description} <span className="font-normal text-ink-faint">· {c.direction}</span>
                </p>
                <p className="text-[12px] text-ink-soft mt-0.5">
                  <span className="font-mono">{c.trackingNo}</span> · {c.carrier} · {c.counterparty} · Assigned: {c.assignedTo}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[12px] font-medium text-ink-soft">{c.status}</span>
                {c.status !== 'Delivered' && c.status !== 'Collected' && (
                  <button
                    type="button"
                    className="btn-ghost btn-sm !text-pine-600"
                    onClick={() => update({
                      ...state,
                      couriers: state.couriers.map((x) => (x.id === c.id ? { ...x, status: c.direction === 'Incoming' ? 'Collected' : 'Delivered' } : x)),
                    }, `Parcel ${c.trackingNo} completed`)}
                  >
                    {c.direction === 'Incoming' ? 'Mark collected' : 'Mark delivered'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'lost' && (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {lost.length === 0 ? <p className="p-6 text-center text-[13px] text-ink-faint">No lost &amp; found items.</p> : lost.map((l) => (
            <div key={l.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[13.5px] font-semibold text-ink">{l.item} <span className="font-mono font-normal text-[11.5px] text-ink-faint">· {l.ref}</span></p>
                <p className="text-[12px] text-ink-soft">Found at {l.locationFound} by {l.foundBy} · {l.loggedAt}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className={cx('text-[12px] font-medium', l.status === 'Claimed' ? 'text-pine-600' : 'text-ink-soft')}>{l.status}</span>
                {l.status === 'In Custody' && (
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => update({ ...state, lostFound: state.lostFound.map((x) => (x.id === l.id ? { ...x, status: 'Claimed' } : x)) }, `${l.ref} marked claimed`)}
                  >
                    Mark claimed
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {checkInOpen && (
        <CheckInVisitorModal
          nextBadge={`V-${String(state.visitors.length + 14).padStart(3, '0')}`}
          onClose={() => setCheckInOpen(false)}
          onSave={(v) => { update({ ...state, visitors: [v, ...state.visitors] }, `${v.fullName} checked in`); setCheckInOpen(false); }}
        />
      )}
      {courierOpen && (
        <LogCourierModal
          onClose={() => setCourierOpen(false)}
          onSave={(c) => { update({ ...state, couriers: [c, ...state.couriers] }, `Courier ${c.trackingNo} logged`); setCourierOpen(false); }}
        />
      )}
      {lostOpen && (
        <LogLostModal
          nextRef={`LF-${new Date().getFullYear()}-${String(state.lostFound.length + 1).padStart(2, '0')}`}
          onClose={() => setLostOpen(false)}
          onSave={(l) => { update({ ...state, lostFound: [l, ...state.lostFound] }, 'Item logged'); setLostOpen(false); }}
        />
      )}
    </div>
  );
}

function CheckInVisitorModal({ nextBadge, onClose, onSave }: { nextBadge: string; onClose: () => void; onSave: (v: VisitorRecord) => void }) {
  const [fullName, setFullName] = useState('');
  const [organisation, setOrganisation] = useState('');
  const [phone, setPhone] = useState('');
  const [hostName, setHostName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [idVerified, setIdVerified] = useState(true);
  const [safetyBriefed, setSafetyBriefed] = useState(true);
  return (
    <Modal open onClose={onClose} w="max-w-md" title="Check in visitor" subtitle={`Badge ${nextBadge}`} footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!fullName.trim() || !hostName.trim()} onClick={() => onSave({ id: `vis_${Date.now()}`, badgeNo: nextBadge, fullName: fullName.trim(), organisation: organisation.trim() || 'Independent', phone: phone.trim(), hostName: hostName.trim(), purpose: purpose.trim() || 'Official visit', idVerified, safetyBriefed, checkInAt: new Date().toISOString(), status: 'On Site' })}>Check in</button></>}>
      <div className="space-y-3">
        <Field label="Visitor full name" req><input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Organisation"><input className="input" value={organisation} onChange={(e) => setOrganisation(e.target.value)} /></Field>
          <Field label="Phone"><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        </div>
        <Field label="Host employee / office" req><input className="input" value={hostName} onChange={(e) => setHostName(e.target.value)} /></Field>
        <Field label="Purpose of visit"><input className="input" value={purpose} onChange={(e) => setPurpose(e.target.value)} /></Field>
        <div className="flex items-center justify-between text-[12.5px]"><span>Government ID verified</span><Toggle checked={idVerified} onChange={setIdVerified} /></div>
        <div className="flex items-center justify-between text-[12.5px]"><span>Safety briefing / NDA acknowledged</span><Toggle checked={safetyBriefed} onChange={setSafetyBriefed} /></div>
      </div>
    </Modal>
  );
}

function LogCourierModal({ onClose, onSave }: { onClose: () => void; onSave: (c: CourierRecord) => void }) {
  const [direction, setDirection] = useState<'Incoming' | 'Outgoing'>('Incoming');
  const [trackingNo, setTrackingNo] = useState('');
  const [carrier, setCarrier] = useState('DHL Express');
  const [counterparty, setCounterparty] = useState('');
  const [description, setDescription] = useState('');
  const [assignedTo, setAssignedTo] = useState('Registry Desk');
  return (
    <Modal open onClose={onClose} w="max-w-md" title="Log mail / courier dispatch" footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!description.trim() || !counterparty.trim()} onClick={() => onSave({ id: `cou_${Date.now()}`, trackingNo: trackingNo.trim() || `PKG-${Date.now().toString().slice(-5)}`, direction, carrier, counterparty: counterparty.trim(), description: description.trim(), assignedTo: assignedTo.trim() || 'Mailroom', status: direction === 'Incoming' ? 'Logged' : 'In Transit', loggedAt: new Date().toISOString().slice(0, 10) })}>Save entry</button></>}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Direction"><select className="input" value={direction} onChange={(e) => setDirection(e.target.value as 'Incoming' | 'Outgoing')}><option>Incoming</option><option>Outgoing</option></select></Field>
          <Field label="Carrier"><input className="input" value={carrier} onChange={(e) => setCarrier(e.target.value)} /></Field>
        </div>
        <Field label="Tracking / waybill number"><input className="input font-mono" value={trackingNo} onChange={(e) => setTrackingNo(e.target.value)} /></Field>
        <Field label={direction === 'Incoming' ? 'Sender' : 'Recipient'} req><input className="input" value={counterparty} onChange={(e) => setCounterparty(e.target.value)} /></Field>
        <Field label="Contents / description" req><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label="Assigned desk / officer"><input className="input" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function LogLostModal({ nextRef, onClose, onSave }: { nextRef: string; onClose: () => void; onSave: (l: OfficeOpsState['lostFound'][number]) => void }) {
  const [item, setItem] = useState('');
  const [locationFound, setLocationFound] = useState('');
  const [foundBy, setFoundBy] = useState('Reception');
  return (
    <Modal open onClose={onClose} w="max-w-sm" title="Log lost & found item" footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!item.trim()} onClick={() => onSave({ id: `lf_${Date.now()}`, ref: nextRef, item: item.trim(), locationFound: locationFound.trim() || 'Lobby', foundBy: foundBy.trim() || 'Staff', status: 'In Custody', loggedAt: new Date().toISOString().slice(0, 10) })}>Log item</button></>}>
      <div className="space-y-3">
        <Field label="Item description" req><input className="input" value={item} onChange={(e) => setItem(e.target.value)} /></Field>
        <Field label="Location found"><input className="input" value={locationFound} onChange={(e) => setLocationFound(e.target.value)} /></Field>
        <Field label="Found by"><input className="input" value={foundBy} onChange={(e) => setFoundBy(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

/* ── 2. Inventory & Consumables Store ─────────────────────────────────── */
export function InventoryView() {
  const { state, update, me } = useOpsState();
  const [q, setQ] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [moveItem, setMoveItem] = useState<InventoryItem | null>(null);

  const lowCount = state.inventory.filter((i) => i.quantity <= i.reorderLevel).length;
  const totalValue = state.inventory.reduce((s, i) => s + i.quantity * i.unitCost, 0);
  const items = state.inventory.filter((i) => {
    if (lowOnly && i.quantity > i.reorderLevel) return false;
    if (!q.trim()) return true;
    const qq = q.toLowerCase();
    return [i.sku, i.name, i.category, i.location].some((s) => s.toLowerCase().includes(qq));
  });

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-pine-600">Stores &amp; Supplies</p>
          <h1 className="font-display font-extrabold text-[24px] text-ink tracking-tight">Inventory &amp; Consumables</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost btn-sm" onClick={() => exportOpsCsv('inventory-stock.csv', ['SKU', 'Item', 'Category', 'Qty', 'Reorder', 'Unit', 'Unit Cost', 'Location'], state.inventory.map((i) => [i.sku, i.name, i.category, i.quantity, i.reorderLevel, i.unit, i.unitCost, i.location]))}>Export CSV</button>
          <button type="button" className="btn-primary btn-sm" onClick={() => setAddOpen(true)}><IcPlus size={13} /> Add stock item</button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <OpsKpi label="Stock items (SKUs)" value={state.inventory.length} />
        <OpsKpi label="Low-stock alerts" value={lowCount} tone={lowCount > 0 ? 'clay' : 'pine'} sub={lowCount > 0 ? 'Below reorder level' : 'All healthy'} />
        <OpsKpi label="Total stock value" value={fmtMoney(totalValue)} />
        <OpsKpi label="Recent movements" value={state.stockMoves.length} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <IcSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
          <input className="input pl-9" placeholder="Search SKU, item, bin…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label className="inline-flex items-center gap-2 text-[12.5px] text-ink-soft cursor-pointer">
          <Toggle checked={lowOnly} onChange={setLowOnly} /> Low stock only
        </label>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-[12.5px]">
          <thead className="bg-surface-elevated/55 text-[10.5px] font-mono uppercase tracking-[0.08em] text-ink-faint border-b border-line-soft">
            <tr>
              <th className="px-4 py-2.5">Item</th>
              <th className="px-4 py-2.5">Category</th>
              <th className="px-4 py-2.5">Location</th>
              <th className="px-4 py-2.5">In stock</th>
              <th className="px-4 py-2.5">Value</th>
              <th className="px-4 py-2.5 text-right">Adjust</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {items.map((it) => {
              const low = it.quantity <= it.reorderLevel;
              return (
                <tr key={it.id} className="hover:bg-surface-elevated/35">
                  <td className="px-4 py-3">
                    <p className="font-medium text-ink">{it.name}</p>
                    <p className="font-mono text-[11px] text-ink-faint">{it.sku}</p>
                  </td>
                  <td className="px-4 py-3 text-ink-soft">{it.category}</td>
                  <td className="px-4 py-3 text-ink-soft">{it.location}</td>
                  <td className="px-4 py-3 font-mono tabular-nums">
                    <span className={cx('font-semibold', low ? 'text-clay-600' : 'text-ink')}>{it.quantity} {it.unit}</span>
                    <span className="block text-[10.5px] text-ink-faint">Min {it.reorderLevel}</span>
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-ink">{fmtMoney(it.quantity * it.unitCost)}</td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" className="btn-ghost btn-sm" onClick={() => setMoveItem(it)}>Stock In / Out</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="card p-5 space-y-2.5">
        <h3 className="font-display font-bold text-[14.5px] text-ink">Recent stock movement ledger</h3>
        <div className="divide-y divide-line-soft">
          {state.stockMoves.slice(0, 8).map((m) => (
            <div key={m.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
              <span className="text-ink"><strong className={m.type === 'IN' ? 'text-pine-600' : 'text-clay-600'}>{m.type} {m.quantity}</strong> · {m.itemName}</span>
              <span className="text-[11.5px] text-ink-faint">{m.recipientOrSource} · {m.actor} · {m.at}</span>
            </div>
          ))}
        </div>
      </div>

      {addOpen && (
        <AddInventoryModal
          onClose={() => setAddOpen(false)}
          onSave={(it) => { update({ ...state, inventory: [it, ...state.inventory] }, `${it.name} added`); setAddOpen(false); }}
        />
      )}
      {moveItem && (
        <StockMoveModal
          item={moveItem}
          onClose={() => setMoveItem(null)}
          onSave={(type, qty, who, note) => {
            const nextQty = type === 'IN' ? moveItem.quantity + qty : type === 'OUT' ? Math.max(0, moveItem.quantity - qty) : qty;
            update({
              ...state,
              inventory: state.inventory.map((x) => (x.id === moveItem.id ? { ...x, quantity: nextQty, updatedAt: new Date().toISOString().slice(0, 10) } : x)),
              stockMoves: [{ id: `sm_${Date.now()}`, itemId: moveItem.id, itemName: moveItem.name, type, quantity: qty, recipientOrSource: who, actor: me?.name ?? 'Store Officer', at: new Date().toISOString().slice(0, 10), note }, ...state.stockMoves],
            }, `Stock updated (${nextQty} ${moveItem.unit})`);
            setMoveItem(null);
          }}
        />
      )}
    </div>
  );
}

function AddInventoryModal({ onClose, onSave }: { onClose: () => void; onSave: (i: InventoryItem) => void }) {
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState<InventoryItem['category']>('Stationery');
  const [unit, setUnit] = useState('unit');
  const [quantity, setQuantity] = useState(10);
  const [reorderLevel, setReorderLevel] = useState(5);
  const [unitCost, setUnitCost] = useState(5000);
  const [location, setLocation] = useState('Store A');
  return (
    <Modal open onClose={onClose} w="max-w-md" title="Add inventory item" footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!name.trim()} onClick={() => onSave({ id: `inv_${Date.now()}`, sku: sku.trim().toUpperCase() || `SKU-${Date.now().toString().slice(-4)}`, name: name.trim(), category, unit, quantity: Math.max(0, quantity), reorderLevel: Math.max(0, reorderLevel), unitCost: Math.max(0, unitCost), location: location.trim() || 'Main Store', updatedAt: new Date().toISOString().slice(0, 10) })}>Add item</button></>}>
      <div className="space-y-3">
        <Field label="Item name" req><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="SKU"><input className="input font-mono uppercase" value={sku} onChange={(e) => setSku(e.target.value)} /></Field>
          <Field label="Category"><select className="input" value={category} onChange={(e) => setCategory(e.target.value as InventoryItem['category'])}><option>Stationery</option><option>IT Consumables</option><option>Printing</option><option>Sanitation</option><option>Pantry</option><option>Safety &amp; Medical</option><option>Field Supplies</option></select></Field>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Qty"><input type="number" min={0} className="input" value={quantity} onChange={(e) => setQuantity(Number(e.target.value) || 0)} /></Field>
          <Field label="Reorder min"><input type="number" min={0} className="input" value={reorderLevel} onChange={(e) => setReorderLevel(Number(e.target.value) || 0)} /></Field>
          <Field label="Unit"><input className="input" value={unit} onChange={(e) => setUnit(e.target.value)} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Unit cost"><input type="number" min={0} className="input" value={unitCost} onChange={(e) => setUnitCost(Number(e.target.value) || 0)} /></Field>
          <Field label="Store / Bin"><input className="input" value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
        </div>
      </div>
    </Modal>
  );
}

function StockMoveModal({ item, onClose, onSave }: { item: InventoryItem; onClose: () => void; onSave: (type: 'IN' | 'OUT' | 'ADJUST', qty: number, who: string, note?: string) => void }) {
  const [type, setType] = useState<'IN' | 'OUT' | 'ADJUST'>('OUT');
  const [qty, setQty] = useState(1);
  const [who, setWho] = useState('');
  const [note, setNote] = useState('');
  return (
    <Modal open onClose={onClose} w="max-w-sm" title={item.name} subtitle={`Current stock: ${item.quantity} ${item.unit}`} footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={qty < 0 || !who.trim()} onClick={() => onSave(type, qty, who.trim(), note.trim() || undefined)}>Record movement</button></>}>
      <div className="space-y-3">
        <Field label="Movement type"><select className="input" value={type} onChange={(e) => setType(e.target.value as 'IN' | 'OUT' | 'ADJUST')}><option value="OUT">Issue / Stock Out</option><option value="IN">Restock / Stock In</option><option value="ADJUST">Count Adjustment (set exact)</option></select></Field>
        <Field label={type === 'ADJUST' ? 'New exact quantity' : 'Quantity'}><input type="number" min={0} className="input" value={qty} onChange={(e) => setQty(Number(e.target.value) || 0)} /></Field>
        <Field label={type === 'IN' ? 'Supplier / PO' : 'Department / Recipient'} req><input className="input" value={who} onChange={(e) => setWho(e.target.value)} /></Field>
        <Field label="Note"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

/* ── 3. Fleet & Vehicle Management ────────────────────────────────────── */
export function FleetView() {
  const { state, update } = useOpsState();
  const [tab, setTab] = useState<'vehicles' | 'trips' | 'service'>('vehicles');
  const [vehOpen, setVehOpen] = useState(false);
  const [tripOpen, setTripOpen] = useState(false);

  const soonExpiring = state.vehicles.filter((v) => {
    const d1 = (new Date(v.insuranceExpiry).getTime() - Date.now()) / 86400000;
    const d2 = (new Date(v.roadworthyExpiry).getTime() - Date.now()) / 86400000;
    return d1 <= 30 || d2 <= 30;
  }).length;
  const fuelSpend = state.fleetTrips.reduce((s, t) => s + t.fuelCost, 0);
  const maintSpend = state.fleetServices.reduce((s, m) => s + m.cost, 0);

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-pine-600">Transport &amp; Logistics</p>
          <h1 className="font-display font-extrabold text-[24px] text-ink tracking-tight">Fleet &amp; Vehicles</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost btn-sm" onClick={() => setTripOpen(true)}><IcPlus size={13} /> Log trip</button>
          <button type="button" className="btn-primary btn-sm" onClick={() => setVehOpen(true)}><IcPlus size={13} /> Add vehicle</button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <OpsKpi label="Fleet vehicles" value={state.vehicles.length} />
        <OpsKpi label="Compliance due ≤30d" value={soonExpiring} tone={soonExpiring > 0 ? 'clay' : 'pine'} />
        <OpsKpi label="Fuel spend logged" value={fmtMoney(fuelSpend)} />
        <OpsKpi label="Maintenance spend" value={fmtMoney(maintSpend)} />
      </div>

      <Tabs active={tab} onChange={(id) => setTab(id as typeof tab)} tabs={[
        { id: 'vehicles', label: 'Vehicles', count: state.vehicles.length },
        { id: 'trips', label: 'Trips & Fuel', count: state.fleetTrips.length },
        { id: 'service', label: 'Maintenance', count: state.fleetServices.length },
      ]} />

      {tab === 'vehicles' && (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {state.vehicles.map((v) => (
            <div key={v.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[13.5px] font-semibold text-ink">{v.label} <span className="font-mono font-normal text-[11.5px] text-ink-faint">· {v.plateNo}</span></p>
                <p className="text-[12px] text-ink-soft">{v.department} · Driver: {v.driver} · {v.odometerKm.toLocaleString()} km</p>
                <p className="text-[11px] font-mono text-ink-faint mt-0.5">Insurance exp: {v.insuranceExpiry} · Roadworthy exp: {v.roadworthyExpiry}</p>
              </div>
              <select
                className="input !w-auto min-w-[140px]"
                value={v.status}
                aria-label={`Status for ${v.plateNo}`}
                onChange={(e) => update({ ...state, vehicles: state.vehicles.map((x) => (x.id === v.id ? { ...x, status: e.target.value as FleetVehicle['status'] } : x)) }, `${v.plateNo} updated`)}
              >
                <option>Available</option><option>On Trip</option><option>Maintenance</option><option>Grounded</option>
              </select>
            </div>
          ))}
        </div>
      )}

      {tab === 'trips' && (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {state.fleetTrips.map((t) => (
            <div key={t.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[13.5px] font-semibold text-ink">{t.destination} <span className="font-normal text-ink-faint">· {t.vehicleLabel}</span></p>
                <p className="text-[12px] text-ink-soft">{t.driver} · {t.purpose} · {t.date} · {t.distanceKm} km · Fuel {fmtMoney(t.fuelCost)}</p>
              </div>
              {t.status === 'Scheduled' ? (
                <button type="button" className="btn-ghost btn-sm !text-pine-600" onClick={() => update({ ...state, fleetTrips: state.fleetTrips.map((x) => (x.id === t.id ? { ...x, status: 'Completed' } : x)) }, 'Trip marked completed')}>Complete</button>
              ) : <span className="text-[12px] font-medium text-pine-600">Completed</span>}
            </div>
          ))}
        </div>
      )}

      {tab === 'service' && (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {state.fleetServices.map((s) => (
            <div key={s.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[13.5px] font-semibold text-ink">{s.serviceType} <span className="font-normal text-ink-faint">· {s.vehicleLabel}</span></p>
                <p className="text-[12px] text-ink-soft">{s.vendor} · {s.date} · Next due: {s.nextDueDate || 'TBD'}</p>
              </div>
              <span className="font-mono font-semibold text-[13px] text-ink">{fmtMoney(s.cost)}</span>
            </div>
          ))}
        </div>
      )}

      {vehOpen && <AddVehicleModal onClose={() => setVehOpen(false)} onSave={(v) => { update({ ...state, vehicles: [v, ...state.vehicles] }, `${v.plateNo} added`); setVehOpen(false); }} />}
      {tripOpen && <AddTripModal vehicles={state.vehicles} onClose={() => setTripOpen(false)} onSave={(t) => { update({ ...state, fleetTrips: [t, ...state.fleetTrips] }, 'Trip logged'); setTripOpen(false); }} />}
    </div>
  );
}

function AddVehicleModal({ onClose, onSave }: { onClose: () => void; onSave: (v: FleetVehicle) => void }) {
  const [plateNo, setPlateNo] = useState('');
  const [label, setLabel] = useState('');
  const [department, setDepartment] = useState('Operations');
  const [driver, setDriver] = useState('');
  const [ins, setIns] = useState(new Date(Date.now() + 86400000 * 180).toISOString().slice(0, 10));
  const [rw, setRw] = useState(new Date(Date.now() + 86400000 * 180).toISOString().slice(0, 10));
  return (
    <Modal open onClose={onClose} w="max-w-md" title="Add fleet vehicle" footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!plateNo.trim() || !label.trim()} onClick={() => onSave({ id: `veh_${Date.now()}`, plateNo: plateNo.trim().toUpperCase(), label: label.trim(), department, driver: driver.trim() || 'Pool Driver', odometerKm: 0, insuranceExpiry: ins, roadworthyExpiry: rw, status: 'Available' })}>Add vehicle</button></>}>
      <div className="space-y-3">
        <Field label="Plate number" req><input className="input font-mono uppercase" value={plateNo} onChange={(e) => setPlateNo(e.target.value)} /></Field>
        <Field label="Vehicle make / model" req><input className="input" value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Department"><input className="input" value={department} onChange={(e) => setDepartment(e.target.value)} /></Field>
          <Field label="Primary driver"><input className="input" value={driver} onChange={(e) => setDriver(e.target.value)} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Insurance expiry"><input type="date" className="input" value={ins} onChange={(e) => setIns(e.target.value)} /></Field>
          <Field label="Roadworthy expiry"><input type="date" className="input" value={rw} onChange={(e) => setRw(e.target.value)} /></Field>
        </div>
      </div>
    </Modal>
  );
}

function AddTripModal({ vehicles, onClose, onSave }: { vehicles: FleetVehicle[]; onClose: () => void; onSave: (t: FleetTrip) => void }) {
  const [vehicleId, setVehicleId] = useState(vehicles[0]?.id ?? '');
  const [destination, setDestination] = useState('');
  const [purpose, setPurpose] = useState('');
  const [distanceKm, setDistanceKm] = useState(20);
  const [fuelCost, setFuelCost] = useState(8000);
  const v = vehicles.find((x) => x.id === vehicleId);
  return (
    <Modal open onClose={onClose} w="max-w-md" title="Log fleet trip & fuel" footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!v || !destination.trim()} onClick={() => { if (!v) return; onSave({ id: `trp_${Date.now()}`, vehicleId: v.id, vehicleLabel: v.label, driver: v.driver, destination: destination.trim(), purpose: purpose.trim() || 'Official duty', date: new Date().toISOString().slice(0, 10), distanceKm, fuelCost, status: 'Scheduled' }); }}>Save trip</button></>}>
      <div className="space-y-3">
        <Field label="Vehicle"><select className="input" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>{vehicles.map((x) => <option key={x.id} value={x.id}>{x.label} ({x.plateNo})</option>)}</select></Field>
        <Field label="Destination" req><input className="input" value={destination} onChange={(e) => setDestination(e.target.value)} /></Field>
        <Field label="Purpose"><input className="input" value={purpose} onChange={(e) => setPurpose(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Distance (km)"><input type="number" min={0} className="input" value={distanceKm} onChange={(e) => setDistanceKm(Number(e.target.value) || 0)} /></Field>
          <Field label="Fuel cost"><input type="number" min={0} className="input" value={fuelCost} onChange={(e) => setFuelCost(Number(e.target.value) || 0)} /></Field>
        </div>
      </div>
    </Modal>
  );
}

/* ── 4. Facilities, Maintenance (CMMS) & Room Bookings ────────────────── */
export function FacilitiesView() {
  const { state, update } = useOpsState();
  const [tab, setTab] = useState<'workorders' | 'rooms'>('workorders');
  const [woOpen, setWoOpen] = useState(false);
  const [bkOpen, setBkOpen] = useState(false);

  const openWo = state.workOrders.filter((w) => w.status !== 'Completed').length;
  const estCost = state.workOrders.reduce((s, w) => s + w.estimatedCost, 0);
  const bookingsToday = useMemo(() => state.roomBookings.filter((b) => b.status === 'Confirmed').length, [state.roomBookings]);

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-pine-600">Buildings &amp; Maintenance</p>
          <h1 className="font-display font-extrabold text-[24px] text-ink tracking-tight">Facilities &amp; Rooms</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost btn-sm" onClick={() => setBkOpen(true)}><IcPlus size={13} /> Book room</button>
          <button type="button" className="btn-primary btn-sm" onClick={() => setWoOpen(true)}><IcPlus size={13} /> New work order</button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <OpsKpi label="Open work orders" value={openWo} tone={openWo > 0 ? 'brass' : 'pine'} />
        <OpsKpi label="Work order budget" value={fmtMoney(estCost)} />
        <OpsKpi label="Managed rooms" value={state.rooms.length} />
        <OpsKpi label="Confirmed bookings" value={bookingsToday} />
      </div>

      <Tabs active={tab} onChange={(id) => setTab(id as typeof tab)} tabs={[
        { id: 'workorders', label: 'Maintenance Work Orders', count: state.workOrders.length },
        { id: 'rooms', label: 'Rooms & Bookings', count: state.rooms.length },
      ]} />

      {tab === 'workorders' && (
        <div className="card divide-y divide-line-soft overflow-hidden">
          {state.workOrders.map((w) => (
            <div key={w.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[13.5px] font-semibold text-ink">{w.title} <span className="font-mono font-normal text-[11.5px] text-ink-faint">· {w.ref}</span></p>
                <p className="text-[12px] text-ink-soft">{w.category} · {w.location} · {w.priority} priority · {w.assignee} · {fmtMoney(w.estimatedCost)}</p>
              </div>
              <div className="flex items-center gap-2">
                {w.status !== 'Completed' ? (
                  <button type="button" className="btn-ghost btn-sm !text-pine-600" onClick={() => update({ ...state, workOrders: state.workOrders.map((x) => (x.id === w.id ? { ...x, status: 'Completed' } : x)) }, `${w.ref} completed`)}>
                    <IcCheck size={13} /> Complete
                  </button>
                ) : <span className="text-[12px] font-medium text-pine-600">Completed</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'rooms' && (
        <div className="space-y-4">
          <div className="grid md:grid-cols-3 gap-3">
            {state.rooms.map((r) => (
              <div key={r.id} className="card p-4 space-y-1.5">
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-faint">{r.floor} · {r.capacity} seats · {r.status}</p>
                <h3 className="font-display font-bold text-[15px] text-ink">{r.name}</h3>
                <p className="text-[12px] text-ink-soft">{r.equipment}</p>
              </div>
            ))}
          </div>
          <div className="card divide-y divide-line-soft overflow-hidden">
            {state.roomBookings.map((b) => (
              <div key={b.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[13.5px] font-semibold text-ink">{b.title} <span className="font-normal text-ink-faint">· {b.roomName}</span></p>
                  <p className="text-[12px] text-ink-soft">{b.hostName} · {b.date} · {b.timeRange}</p>
                </div>
                {b.status === 'Confirmed' ? (
                  <button type="button" className="btn-ghost btn-sm !text-clay-600" onClick={() => update({ ...state, roomBookings: state.roomBookings.map((x) => (x.id === b.id ? { ...x, status: 'Cancelled' } : x)) }, 'Booking cancelled')}>
                    <IcX size={13} /> Cancel
                  </button>
                ) : <span className="text-[12px] text-ink-faint">Cancelled</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {woOpen && <NewWorkOrderModal nextRef={`WO-${new Date().getFullYear()}-${String(11 + state.workOrders.length + 1).padStart(3, '0')}`} onClose={() => setWoOpen(false)} onSave={(w) => { update({ ...state, workOrders: [w, ...state.workOrders] }, `${w.ref} opened`); setWoOpen(false); }} />}
      {bkOpen && <BookRoomModal rooms={state.rooms} onClose={() => setBkOpen(false)} onSave={(b) => { update({ ...state, roomBookings: [b, ...state.roomBookings] }, 'Room booked'); setBkOpen(false); }} />}
    </div>
  );
}

function NewWorkOrderModal({ nextRef, onClose, onSave }: { nextRef: string; onClose: () => void; onSave: (w: FacilityWorkOrder) => void }) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<FacilityWorkOrder['category']>('Electrical');
  const [location, setLocation] = useState('');
  const [priority, setPriority] = useState<FacilityWorkOrder['priority']>('Normal');
  const [assignee, setAssignee] = useState('Maintenance Team');
  const [cost, setCost] = useState(0);
  return (
    <Modal open onClose={onClose} w="max-w-md" title="Create maintenance work order" subtitle={nextRef} footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!title.trim()} onClick={() => onSave({ id: `wo_${Date.now()}`, ref: nextRef, title: title.trim(), category, location: location.trim() || 'Main Building', priority, assignee, estimatedCost: Math.max(0, cost), status: 'Open', createdAt: new Date().toISOString().slice(0, 10) })}>Create work order</button></>}>
      <div className="space-y-3">
        <Field label="Issue title" req><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category"><select className="input" value={category} onChange={(e) => setCategory(e.target.value as FacilityWorkOrder['category'])}><option>Electrical</option><option>Plumbing</option><option>HVAC</option><option>Generator</option><option>Cleaning</option><option>Security</option><option>Structural</option><option>IT Cabling</option></select></Field>
          <Field label="Priority"><select className="input" value={priority} onChange={(e) => setPriority(e.target.value as FacilityWorkOrder['priority'])}><option>Normal</option><option>High</option><option>Urgent</option></select></Field>
        </div>
        <Field label="Location"><input className="input" value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Assigned team / vendor"><input className="input" value={assignee} onChange={(e) => setAssignee(e.target.value)} /></Field>
          <Field label="Est. cost"><input type="number" min={0} className="input" value={cost} onChange={(e) => setCost(Number(e.target.value) || 0)} /></Field>
        </div>
      </div>
    </Modal>
  );
}

function BookRoomModal({ rooms, onClose, onSave }: { rooms: OfficeOpsState['rooms']; onClose: () => void; onSave: (b: RoomBooking) => void }) {
  const [roomId, setRoomId] = useState(rooms[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [hostName, setHostName] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [timeRange, setTimeRange] = useState('10:00 – 11:30');
  const room = rooms.find((r) => r.id === roomId);
  return (
    <Modal open onClose={onClose} w="max-w-sm" title="Reserve meeting room" footer={<><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!room || !title.trim()} onClick={() => { if (!room) return; onSave({ id: `rb_${Date.now()}`, roomId: room.id, roomName: room.name, title: title.trim(), hostName: hostName.trim() || 'Team', date, timeRange, status: 'Confirmed' }); }}>Reserve</button></>}>
      <div className="space-y-3">
        <Field label="Room"><select className="input" value={roomId} onChange={(e) => setRoomId(e.target.value)}>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.capacity} seats)</option>)}</select></Field>
        <Field label="Meeting title" req><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Host"><input className="input" value={hostName} onChange={(e) => setHostName(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Time"><input className="input" value={timeRange} onChange={(e) => setTimeRange(e.target.value)} /></Field>
        </div>
      </div>
    </Modal>
  );
}
