import React, { useMemo, useState } from 'react';
import { Field, Modal, Toggle } from './ui';
import { IcPlus, IcSearch, IcShield, IcLock, IcCheck, IcX, IcCopy, IcArchive } from './icons';
import { cx } from '../lib/utils';
import {
  formatPlanPrice,
  type BroadcastSeverity,
  type CurrencyCode,
  type InvoiceStatus,
  type OminetPlatformState,
  type PlatformBroadcast,
  type PlatformInvoice,
  type PlatformSupportTicket,
  type TicketPriority,
  type TicketStatus,
} from '../lib/ominet-platform';

type CommitFn = (next: OminetPlatformState, action: string, target: string, msg?: string) => void;

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(v: unknown): string {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/* ── 1. Subscriptions & Invoices Ledger ───────────────────────────────── */
export function InvoicesPanel({ state, onCommit }: { state: OminetPlatformState; onCommit: CommitFn }) {
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [createOpen, setCreateOpen] = useState(false);

  const visible = useMemo(
    () => state.invoices.filter((i) => !statusFilter || i.status === statusFilter),
    [state.invoices, statusFilter],
  );
  const totals = useMemo(() => {
    const paid = state.invoices.filter((i) => i.status === 'Paid').reduce((s, i) => s + i.amount, 0);
    const pending = state.invoices.filter((i) => i.status === 'Pending').reduce((s, i) => s + i.amount, 0);
    const overdue = state.invoices.filter((i) => i.status === 'Overdue').reduce((s, i) => s + i.amount, 0);
    return { paid, pending, overdue };
  }, [state.invoices]);

  const exportCsv = () => {
    const header = ['Invoice', 'Organisation', 'Plan', 'Amount', 'Currency', 'Status', 'Issued', 'Due', 'Paid'].join(',');
    const rows = state.invoices.map((i) => [i.number, i.tenantName, i.plan, i.amount, i.currency, i.status, i.issuedAt, i.dueAt, i.paidAt ?? ''].map(csvCell).join(','));
    downloadFile('cortexa-platform-invoices.csv', [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-3 gap-3">
        {[
          { label: 'Collected (Paid)', value: formatPlanPrice(totals.paid, state.payments.defaultCurrency), tone: 'text-pine-600' },
          { label: 'Awaiting payment', value: formatPlanPrice(totals.pending, state.payments.defaultCurrency), tone: 'text-ink' },
          { label: 'Overdue balance', value: formatPlanPrice(totals.overdue, state.payments.defaultCurrency), tone: totals.overdue > 0 ? 'text-clay-600' : 'text-ink' },
        ].map((k) => (
          <div key={k.label} className="card p-4">
            <p className="text-[11px] font-medium text-ink-faint">{k.label}</p>
            <p className={cx('font-display font-bold text-[22px] tabular-nums mt-1', k.tone)}>{k.value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <select
          className="input !w-auto min-w-[150px]"
          aria-label="Filter invoices by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="">All statuses</option>
          <option value="Paid">Paid</option>
          <option value="Pending">Pending</option>
          <option value="Overdue">Overdue</option>
        </select>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-ghost btn-sm" onClick={exportCsv}>Export CSV</button>
          <button type="button" className="btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
            <IcPlus size={13} /> New invoice
          </button>
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-[12.5px]">
          <thead className="bg-surface-elevated/55 text-[10.5px] font-mono uppercase tracking-[0.08em] text-ink-faint border-b border-line-soft">
            <tr>
              <th className="px-4 py-2.5">Invoice</th>
              <th className="px-4 py-2.5">Organisation</th>
              <th className="px-4 py-2.5">Plan</th>
              <th className="px-4 py-2.5">Amount</th>
              <th className="px-4 py-2.5">Due</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {visible.map((inv) => (
              <tr key={inv.id} className="hover:bg-surface-elevated/35">
                <td className="px-4 py-3 font-mono text-[11.5px] text-ink">{inv.number}</td>
                <td className="px-4 py-3 font-medium text-ink">{inv.tenantName}</td>
                <td className="px-4 py-3 text-ink-soft">{inv.plan}</td>
                <td className="px-4 py-3 font-mono tabular-nums text-ink">{formatPlanPrice(inv.amount, inv.currency)}</td>
                <td className="px-4 py-3 font-mono text-[11.5px] text-ink-faint">{inv.dueAt}</td>
                <td className="px-4 py-3">
                  <span className={cx('font-medium', inv.status === 'Paid' ? 'text-pine-600' : inv.status === 'Overdue' ? 'text-clay-600' : 'text-brass-600')}>
                    {inv.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                  {inv.status !== 'Paid' && (
                    <button
                      type="button"
                      className="btn-ghost btn-sm !text-pine-600"
                      onClick={() => {
                        const next = {
                          ...state,
                          invoices: state.invoices.map((x) =>
                            x.id === inv.id ? { ...x, status: 'Paid' as InvoiceStatus, paidAt: new Date().toISOString().slice(0, 10) } : x,
                          ),
                        };
                        onCommit(next, 'Marked invoice paid', inv.number, `${inv.number} marked Paid`);
                      }}
                    >
                      Mark paid
                    </button>
                  )}
                  {inv.status === 'Pending' && (
                    <button
                      type="button"
                      className="btn-ghost btn-sm !text-clay-600"
                      onClick={() => {
                        const next = {
                          ...state,
                          invoices: state.invoices.map((x) => (x.id === inv.id ? { ...x, status: 'Overdue' as InvoiceStatus } : x)),
                        };
                        onCommit(next, 'Flagged invoice overdue', inv.number, `${inv.number} marked Overdue`);
                      }}
                    >
                      Mark overdue
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 && <p className="p-6 text-center text-[12.5px] text-ink-faint">No invoices match this filter.</p>}
      </div>

      {createOpen && (
        <CreateInvoiceModal
          state={state}
          onClose={() => setCreateOpen(false)}
          onCreate={(inv) => {
            onCommit({ ...state, invoices: [inv, ...state.invoices] }, 'Issued platform invoice', inv.number, `Invoice ${inv.number} created`);
            setCreateOpen(false);
          }}
        />
      )}
    </div>
  );
}

function CreateInvoiceModal({
  state,
  onClose,
  onCreate,
}: {
  state: OminetPlatformState;
  onClose: () => void;
  onCreate: (inv: PlatformInvoice) => void;
}) {
  const firstTenant = state.tenants[0];
  const [tenantId, setTenantId] = useState(firstTenant?.id ?? '');
  const [plan, setPlan] = useState<string>(firstTenant?.plan ?? 'Growth');
  const [amount, setAmount] = useState(45000);
  const [currency, setCurrency] = useState<CurrencyCode>(state.payments.defaultCurrency);
  const [dueAt, setDueAt] = useState(() => {
    const d = new Date(Date.now() + 86400000 * 14);
    return d.toISOString().slice(0, 10);
  });
  const [note, setNote] = useState('');

  const tenant = state.tenants.find((t) => t.id === tenantId);

  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-md"
      title="Issue platform invoice"
      subtitle="Adds a billing record to the Owner Admin Centre ledger."
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!tenant || amount <= 0}
            onClick={() => {
              if (!tenant) return;
              const num = `${state.payments.invoicePrefix}-${new Date().getFullYear()}-${String(100 + state.invoices.length + 1).padStart(4, '0')}`;
              onCreate({
                id: `inv_${Date.now()}`,
                number: num,
                tenantId: tenant.id,
                tenantName: tenant.name,
                plan,
                amount: Math.max(0, Number(amount) || 0),
                currency,
                status: 'Pending',
                issuedAt: new Date().toISOString().slice(0, 10),
                dueAt,
                note: note.trim() || undefined,
              });
            }}
          >
            Create invoice
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Client organisation" req>
          <select className="input" value={tenantId} onChange={(e) => {
            const t = state.tenants.find((x) => x.id === e.target.value);
            setTenantId(e.target.value);
            if (t) setPlan(t.plan);
          }}>
            {state.tenants.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.code})</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount" req>
            <input type="number" min={0} className="input" value={amount} onChange={(e) => setAmount(Number(e.target.value) || 0)} />
          </Field>
          <Field label="Currency">
            <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value as CurrencyCode)}>
              <option value="NGN">NGN</option>
              <option value="USD">USD</option>
              <option value="GBP">GBP</option>
              <option value="EUR">EUR</option>
            </select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Plan tier"><input className="input" value={plan} onChange={(e) => setPlan(e.target.value)} /></Field>
          <Field label="Due date"><input type="date" className="input" value={dueAt} onChange={(e) => setDueAt(e.target.value)} /></Field>
        </div>
        <Field label="Payment note"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional transfer instructions" /></Field>
      </div>
    </Modal>
  );
}

/* ── 2. Support Desk & Platform Broadcasts ───────────────────────────── */
export function SupportBroadcastsPanel({
  state,
  actorEmail,
  onCommit,
}: {
  state: OminetPlatformState;
  actorEmail: string;
  onCommit: CommitFn;
}) {
  const [ticketQ, setTicketQ] = useState('');
  const [newBroadcastOpen, setNewBroadcastOpen] = useState(false);
  const [newTicketOpen, setNewTicketOpen] = useState(false);
  const [activeTicket, setActiveTicket] = useState<PlatformSupportTicket | null>(null);
  const [replyDraft, setReplyDraft] = useState('');

  const filteredTickets = state.supportTickets.filter((t) => {
    if (!ticketQ.trim()) return true;
    const qq = ticketQ.toLowerCase();
    return [t.ref, t.tenantName, t.subject, t.requesterEmail, t.status].some((v) => v.toLowerCase().includes(qq));
  });

  return (
    <div className="grid lg:grid-cols-[1.25fr_0.95fr] gap-4 items-start">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <IcSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
            <input className="input pl-9" placeholder="Search support tickets…" value={ticketQ} onChange={(e) => setTicketQ(e.target.value)} />
          </div>
          <button type="button" className="btn-primary btn-sm" onClick={() => setNewTicketOpen(true)}>
            <IcPlus size={13} /> Log ticket
          </button>
        </div>

        <div className="card divide-y divide-line-soft overflow-hidden">
          {filteredTickets.length === 0 ? (
            <p className="p-6 text-center text-[12.5px] text-ink-faint">No support tickets found.</p>
          ) : (
            filteredTickets.map((t) => (
              <div key={t.id} className="p-4 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-[10.5px] text-ink-faint">
                      {t.ref} · {t.priority} · {t.status}
                    </p>
                    <h4 className="text-[13.5px] font-semibold text-ink">{t.subject}</h4>
                    <p className="text-[11.5px] text-ink-soft">{t.tenantName} · {t.requesterEmail}</p>
                  </div>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => { setActiveTicket(t); setReplyDraft(t.replyNote ?? ''); }}
                  >
                    Manage
                  </button>
                </div>
                <p className="text-[12.5px] text-ink-soft leading-relaxed">{t.message}</p>
                {t.replyNote && (
                  <p className="text-[11.5px] text-pine-700 bg-pine-50/70 border border-pine-100 rounded-lg px-3 py-2">
                    Owner note: {t.replyNote}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-[14.5px] text-ink">Platform broadcasts</h3>
            <p className="text-[11.5px] text-ink-faint">Notices and maintenance announcements across workspaces.</p>
          </div>
          <button type="button" className="btn-ghost btn-sm" onClick={() => setNewBroadcastOpen(true)}>
            <IcPlus size={13} /> Post notice
          </button>
        </div>

        <div className="card divide-y divide-line-soft overflow-hidden">
          {state.broadcasts.length === 0 ? (
            <p className="p-5 text-center text-[12.5px] text-ink-faint">No broadcasts posted yet.</p>
          ) : (
            state.broadcasts.map((b) => (
              <div key={b.id} className={cx('p-4 space-y-2', !b.active && 'opacity-65')}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-faint">
                      {b.severity} · {b.audience} · {b.createdAt}
                    </p>
                    <p className="text-[13px] font-semibold text-ink mt-0.5">{b.title}</p>
                  </div>
                  <Toggle
                    checked={b.active}
                    onChange={(v) => {
                      const next = { ...state, broadcasts: state.broadcasts.map((x) => (x.id === b.id ? { ...x, active: v } : x)) };
                      onCommit(next, `${v ? 'Activated' : 'Paused'} broadcast`, b.title, `Broadcast ${v ? 'live' : 'paused'}`);
                    }}
                  />
                </div>
                <p className="text-[12px] text-ink-soft leading-relaxed">{b.message}</p>
                <button
                  type="button"
                  className="text-[11.5px] text-clay-600 hover:underline cursor-pointer"
                  onClick={() => {
                    onCommit(
                      { ...state, broadcasts: state.broadcasts.filter((x) => x.id !== b.id) },
                      'Removed broadcast',
                      b.title,
                      'Broadcast deleted',
                    );
                  }}
                >
                  Delete notice
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {activeTicket && (
        <Modal
          open
          onClose={() => setActiveTicket(null)}
          w="max-w-md"
          title={`Ticket ${activeTicket.ref}`}
          subtitle={activeTicket.tenantName}
          footer={
            <>
              <button type="button" className="btn-ghost" onClick={() => setActiveTicket(null)}>Cancel</button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  const status: TicketStatus = activeTicket.status === 'Open' ? 'In Progress' : 'Resolved';
                  const next = {
                    ...state,
                    supportTickets: state.supportTickets.map((t) =>
                      t.id === activeTicket.id
                        ? { ...t, status: activeTicket.status, replyNote: replyDraft.trim() || undefined, updatedAt: new Date().toISOString().slice(0, 10) }
                        : t,
                    ),
                  };
                  onCommit(next, `Updated ticket (${activeTicket.status || status})`, activeTicket.ref, `Ticket ${activeTicket.ref} saved`);
                  setActiveTicket(null);
                }}
              >
                Save update
              </button>
            </>
          }
        >
          <div className="space-y-3">
            <Field label="Status">
              <select
                className="input"
                value={activeTicket.status}
                onChange={(e) => setActiveTicket({ ...activeTicket, status: e.target.value as TicketStatus })}
              >
                <option value="Open">Open</option>
                <option value="In Progress">In Progress</option>
                <option value="Resolved">Resolved</option>
              </select>
            </Field>
            <Field label="Priority">
              <select
                className="input"
                value={activeTicket.priority}
                onChange={(e) => setActiveTicket({ ...activeTicket, priority: e.target.value as TicketPriority })}
              >
                <option value="Normal">Normal</option>
                <option value="High">High</option>
                <option value="Urgent">Urgent</option>
              </select>
            </Field>
            <Field label="Resolution / owner reply note">
              <textarea rows={4} className="input" value={replyDraft} onChange={(e) => setReplyDraft(e.target.value)} placeholder="Record reply or resolution steps…" />
            </Field>
          </div>
        </Modal>
      )}

      {newBroadcastOpen && (
        <NewBroadcastModal
          actorEmail={actorEmail}
          onClose={() => setNewBroadcastOpen(false)}
          onCreate={(b) => {
            onCommit({ ...state, broadcasts: [b, ...state.broadcasts] }, 'Published broadcast', b.title, 'Broadcast posted');
            setNewBroadcastOpen(false);
          }}
        />
      )}

      {newTicketOpen && (
        <NewTicketModal
          state={state}
          onClose={() => setNewTicketOpen(false)}
          onCreate={(t) => {
            onCommit({ ...state, supportTickets: [t, ...state.supportTickets] }, 'Logged support ticket', t.ref, `Ticket ${t.ref} logged`);
            setNewTicketOpen(false);
          }}
        />
      )}
    </div>
  );
}

function NewBroadcastModal({
  actorEmail,
  onClose,
  onCreate,
}: {
  actorEmail: string;
  onClose: () => void;
  onCreate: (b: PlatformBroadcast) => void;
}) {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [severity, setSeverity] = useState<BroadcastSeverity>('info');
  const [audience, setAudience] = useState<PlatformBroadcast['audience']>('All organisations');
  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-md"
      title="Post platform broadcast"
      subtitle="Publish a notice or maintenance announcement."
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!title.trim() || !message.trim()}
            onClick={() => onCreate({
              id: `brd_${Date.now()}`,
              title: title.trim(),
              message: message.trim(),
              severity,
              active: true,
              audience,
              createdBy: actorEmail,
              createdAt: new Date().toISOString().slice(0, 10),
            })}
          >
            Publish notice
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Headline" req><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Message" req><textarea rows={3} className="input" value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Severity">
            <select className="input" value={severity} onChange={(e) => setSeverity(e.target.value as BroadcastSeverity)}>
              <option value="info">Info</option>
              <option value="success">Success</option>
              <option value="warning">Warning / Maintenance</option>
            </select>
          </Field>
          <Field label="Audience">
            <select className="input" value={audience} onChange={(e) => setAudience(e.target.value as PlatformBroadcast['audience'])}>
              <option>All organisations</option>
              <option>Active paid plans</option>
              <option>Trial workspaces</option>
            </select>
          </Field>
        </div>
      </div>
    </Modal>
  );
}

function NewTicketModal({
  state,
  onClose,
  onCreate,
}: {
  state: OminetPlatformState;
  onClose: () => void;
  onCreate: (t: PlatformSupportTicket) => void;
}) {
  const [tenantName, setTenantName] = useState(state.tenants[0]?.name ?? '');
  const [requesterEmail, setRequesterEmail] = useState(state.tenants[0]?.adminEmail ?? '');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [priority, setPriority] = useState<TicketPriority>('Normal');
  return (
    <Modal
      open
      onClose={onClose}
      w="max-w-md"
      title="Log tenant support ticket"
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!subject.trim() || !requesterEmail.includes('@')}
            onClick={() => onCreate({
              id: `tkt_${Date.now()}`,
              ref: `SUP-${new Date().getFullYear()}-${String(15 + state.supportTickets.length + 1).padStart(3, '0')}`,
              tenantName: tenantName.trim() || 'General',
              requesterEmail: requesterEmail.trim(),
              subject: subject.trim(),
              message: message.trim() || subject.trim(),
              priority,
              status: 'Open',
              createdAt: new Date().toISOString().slice(0, 10),
              updatedAt: new Date().toISOString().slice(0, 10),
            })}
          >
            Log ticket
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Organisation"><input className="input" value={tenantName} onChange={(e) => setTenantName(e.target.value)} /></Field>
        <Field label="Requester email" req><input type="email" className="input" value={requesterEmail} onChange={(e) => setRequesterEmail(e.target.value)} /></Field>
        <Field label="Subject" req><input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
        <Field label="Details"><textarea rows={3} className="input" value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
        <Field label="Priority">
          <select className="input" value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)}>
            <option>Normal</option>
            <option>High</option>
            <option>Urgent</option>
          </select>
        </Field>
      </div>
    </Modal>
  );
}

/* ── 3. Developer API Keys (metadata only) & Webhooks ────────────────── */
export function DevelopersPanel({
  state,
  actorEmail,
  onCommit,
  onCopy,
}: {
  state: OminetPlatformState;
  actorEmail: string;
  onCommit: CommitFn;
  onCopy: (value: string, label: string) => void;
}) {
  const [keyLabel, setKeyLabel] = useState('');
  const [keyScopes, setKeyScopes] = useState('registry:read, reports:read');
  const [hookUrl, setHookUrl] = useState('');
  const [hookEvents, setHookEvents] = useState('tenant.provisioned, certificate.issued');

  const addApiKey = (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyLabel.trim()) return;
    const suffix = Math.random().toString(16).slice(2, 6);
    const next = {
      ...state,
      apiKeys: [
        {
          id: `ak_${Date.now()}`,
          label: keyLabel.trim(),
          prefix: `omx_prev_••••${suffix}`,
          scopes: keyScopes.split(',').map((s) => s.trim()).filter(Boolean),
          ownerEmail: actorEmail,
          active: true,
          createdAt: new Date().toISOString().slice(0, 10),
        },
        ...state.apiKeys,
      ],
    };
    setKeyLabel('');
    onCommit(next, 'Registered API key metadata', next.apiKeys[0].label, 'API key record created (live secret belongs on your server)');
  };

  const addWebhook = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = hookUrl.trim();
    if (!/^https:\/\//i.test(trimmed)) return;
    const next = {
      ...state,
      webhooks: [
        {
          id: `wh_${Date.now()}`,
          url: trimmed,
          events: hookEvents.split(',').map((s) => s.trim()).filter(Boolean),
          active: false,
          lastStatus: 'Saved — configure signing secret on server',
          createdAt: new Date().toISOString().slice(0, 10),
        },
        ...state.webhooks,
      ],
    };
    setHookUrl('');
    onCommit(next, 'Registered webhook endpoint', trimmed, 'Webhook endpoint saved');
  };

  return (
    <div className="grid lg:grid-cols-2 gap-4 items-start">
      <div className="card p-5 space-y-4">
        <div className="pb-2 border-b border-line-soft">
          <h3 className="font-display font-bold text-[15px] text-ink flex items-center gap-2">
            <IcLock size={15} className="text-pine-600" /> Scoped API keys (metadata only)
          </h3>
          <p className="text-[11.5px] text-ink-faint mt-0.5">Real secret tokens are never stored or displayed in browser storage. Provision secrets in server environment variables.</p>
        </div>

        <form onSubmit={addApiKey} className="space-y-2.5">
          <Field label="Key label"><input className="input" value={keyLabel} onChange={(e) => setKeyLabel(e.target.value)} placeholder="e.g. BI Warehouse Read" /></Field>
          <Field label="Scopes (comma-separated)"><input className="input font-mono text-[12px]" value={keyScopes} onChange={(e) => setKeyScopes(e.target.value)} /></Field>
          <button type="submit" disabled={!keyLabel.trim()} className="btn-primary btn-sm">Register key record</button>
        </form>

        <ul className="divide-y divide-line-soft border-t border-line-soft">
          {state.apiKeys.map((k) => (
            <li key={k.id} className={cx('py-3 flex items-center justify-between gap-3', !k.active && 'opacity-55')}>
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-ink truncate">{k.label}</p>
                <p className="text-[11px] font-mono text-ink-faint">
                  <button type="button" onClick={() => onCopy(k.prefix, 'Key prefix')} className="hover:text-pine-600 inline-flex items-center gap-1 cursor-pointer">
                    {k.prefix} <IcCopy size={10} />
                  </button>
                  {' '}· {k.scopes.join(', ')}
                </p>
              </div>
              <button
                type="button"
                className={cx('btn-ghost btn-sm', k.active && '!text-clay-600')}
                onClick={() => onCommit(
                  { ...state, apiKeys: state.apiKeys.map((x) => (x.id === k.id ? { ...x, active: !x.active } : x)) },
                  k.active ? 'Revoked API key record' : 'Reactivated API key record',
                  k.label,
                  k.active ? 'Key record revoked' : 'Key record reactivated',
                )}
              >
                {k.active ? 'Revoke' : 'Restore'}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="card p-5 space-y-4">
        <div className="pb-2 border-b border-line-soft">
          <h3 className="font-display font-bold text-[15px] text-ink flex items-center gap-2">
            <IcShield size={15} className="text-brass-600" /> Webhook endpoints
          </h3>
          <p className="text-[11.5px] text-ink-faint mt-0.5">HTTPS endpoints notified when platform events occur in production.</p>
        </div>

        <form onSubmit={addWebhook} className="space-y-2.5">
          <Field label="HTTPS endpoint URL"><input className="input font-mono text-[12px]" value={hookUrl} onChange={(e) => setHookUrl(e.target.value)} placeholder="https://example.org/webhooks/cortexa" /></Field>
          <Field label="Events (comma-separated)"><input className="input font-mono text-[12px]" value={hookEvents} onChange={(e) => setHookEvents(e.target.value)} /></Field>
          <button type="submit" disabled={!/^https:\/\//i.test(hookUrl.trim())} className="btn-primary btn-sm">Add webhook</button>
        </form>

        <ul className="divide-y divide-line-soft border-t border-line-soft">
          {state.webhooks.map((w) => (
            <li key={w.id} className="py-3 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <p className="font-mono text-[11.5px] text-ink break-all">{w.url}</p>
                <Toggle
                  checked={w.active}
                  onChange={(v) => onCommit(
                    { ...state, webhooks: state.webhooks.map((x) => (x.id === w.id ? { ...x, active: v } : x)) },
                    `${v ? 'Enabled' : 'Disabled'} webhook`,
                    w.url,
                    'Webhook updated',
                  )}
                />
              </div>
              <p className="text-[11px] text-ink-faint">{w.events.join(', ')} · {w.lastStatus ?? 'Saved'}</p>
              <button
                type="button"
                className="text-[11.5px] text-clay-600 hover:underline cursor-pointer"
                onClick={() => onCommit(
                  { ...state, webhooks: state.webhooks.filter((x) => x.id !== w.id) },
                  'Deleted webhook',
                  w.url,
                  'Webhook removed',
                )}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ── 4. System Settings, Domains, SEO, Backups & Exports ─────────────── */
export function SystemConfigPanel({ state, onCommit }: { state: OminetPlatformState; onCommit: CommitFn }) {
  const [draft, setDraft] = useState(state.settings);

  const exportFullBackup = () => {
    downloadFile(
      `ominet-platform-snapshot-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(state, null, 2),
      'application/json;charset=utf-8',
    );
  };

  const exportAuditCsv = () => {
    const header = ['ID', 'Actor', 'Action', 'Target', 'Timestamp'].join(',');
    const rows = state.audit.map((a) => [a.id, a.actor, a.action, a.target, a.at].map(csvCell).join(','));
    downloadFile('ominet-platform-audit.csv', [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
  };

  const exportTenantsCsv = () => {
    const header = ['Code', 'Name', 'Posture', 'Mode', 'Plan', 'Status', 'Seats Used', 'Seat Limit', 'Storage GB', 'Admin Email', 'Country', 'Created'].join(',');
    const rows = state.tenants.map((t) => [t.code, t.name, t.posture, t.workMode, t.plan, t.status, t.seatsUsed, t.seatLimit, t.storageGb, t.adminEmail, t.country, t.createdAt].map(csvCell).join(','));
    downloadFile('ominet-organisations.csv', [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
  };

  return (
    <div className="grid lg:grid-cols-[1.25fr_0.95fr] gap-4 items-start">
      <div className="card p-5 space-y-4">
        <div className="pb-2 border-b border-line-soft">
          <h3 className="font-display font-bold text-[15px] text-ink">Global platform configuration &amp; SEO defaults</h3>
          <p className="text-[11.5px] text-ink-faint mt-0.5">Defaults applied to new organisations, the public Welcome site, and the Blog.</p>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Platform name"><input className="input" value={draft.platformName} onChange={(e) => setDraft({ ...draft, platformName: e.target.value })} /></Field>
          <Field label="Primary domain"><input className="input font-mono text-[12px]" value={draft.primaryDomain} onChange={(e) => setDraft({ ...draft, primaryDomain: e.target.value })} /></Field>
          <Field label="Support email"><input type="email" className="input" value={draft.supportEmail} onChange={(e) => setDraft({ ...draft, supportEmail: e.target.value })} /></Field>
          <Field label="Default country (ISO2)"><input className="input uppercase font-mono" maxLength={2} value={draft.defaultCountry} onChange={(e) => setDraft({ ...draft, defaultCountry: e.target.value.toUpperCase() })} /></Field>
          <Field label="Default free trial days"><input type="number" min={0} className="input" value={draft.defaultTrialDays} onChange={(e) => setDraft({ ...draft, defaultTrialDays: Math.max(0, Number(e.target.value) || 0) })} /></Field>
          <Field label="Default currency">
            <select className="input" value={draft.defaultCurrency} onChange={(e) => setDraft({ ...draft, defaultCurrency: e.target.value as CurrencyCode })}>
              <option value="NGN">NGN</option>
              <option value="USD">USD</option>
              <option value="GBP">GBP</option>
              <option value="EUR">EUR</option>
            </select>
          </Field>
        </div>

        <Field label="Default SEO title"><input className="input" value={draft.seoTitle} onChange={(e) => setDraft({ ...draft, seoTitle: e.target.value })} /></Field>
        <Field label="Default SEO description"><textarea rows={2} className="input" value={draft.seoDescription} onChange={(e) => setDraft({ ...draft, seoDescription: e.target.value })} /></Field>
        <Field label="Backup & retention note"><textarea rows={2} className="input" value={draft.backupPolicyNote} onChange={(e) => setDraft({ ...draft, backupPolicyNote: e.target.value })} /></Field>

        <div className="space-y-2.5 pt-2 border-t border-line-soft">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-ink">Public Blog &amp; Feature Guide</p>
              <p className="text-[11.5px] text-ink-faint">Allow visitors to read full feature articles before signing in.</p>
            </div>
            <Toggle checked={draft.publicBlogEnabled} onChange={(v) => setDraft({ ...draft, publicBlogEnabled: v })} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-ink">Allow self-service organisation signup</p>
              <p className="text-[11.5px] text-ink-faint">Disable when operating in invite-only institutional mode.</p>
            </div>
            <Toggle checked={draft.allowSelfSignup} onChange={(v) => setDraft({ ...draft, allowSelfSignup: v })} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-ink">Maintenance mode flag</p>
              <p className="text-[11.5px] text-ink-faint">Flags planned maintenance for operators and downstream API checks.</p>
            </div>
            <Toggle checked={draft.maintenanceMode} onChange={(v) => setDraft({ ...draft, maintenanceMode: v })} />
          </div>
        </div>

        <button
          type="button"
          className="btn-primary btn-sm"
          onClick={() => onCommit({ ...state, settings: draft }, 'Updated global platform settings', draft.primaryDomain, 'Platform settings saved')}
        >
          <IcCheck size={14} /> Save settings
        </button>
      </div>

      <div className="space-y-4">
        <div className="card p-5 space-y-3">
          <h3 className="font-display font-bold text-[15px] text-ink flex items-center gap-2">
            <IcArchive size={15} className="text-pine-600" /> Backup &amp; compliance exports
          </h3>
          <p className="text-[12px] text-ink-soft leading-relaxed">
            Export snapshots of your Owner Admin Centre registry, organisations list, and platform audit log at any time. Store downloaded exports securely.
          </p>
          <div className="grid gap-2">
            <button type="button" className="btn-ghost w-full justify-between" onClick={exportFullBackup}>
              <span>Download full platform snapshot</span>
              <span className="font-mono text-[10.5px] text-ink-faint">JSON</span>
            </button>
            <button type="button" className="btn-ghost w-full justify-between" onClick={exportTenantsCsv}>
              <span>Export client organisations</span>
              <span className="font-mono text-[10.5px] text-ink-faint">CSV</span>
            </button>
            <button type="button" className="btn-ghost w-full justify-between" onClick={exportAuditCsv}>
              <span>Export platform audit trail</span>
              <span className="font-mono text-[10.5px] text-ink-faint">CSV</span>
            </button>
          </div>
        </div>

        <div className="card p-5 space-y-2 border-brass-500/35">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-brass-600">Honest backup notice</p>
          <p className="text-[12.5px] text-ink-soft leading-relaxed">{state.settings.backupPolicyNote}</p>
        </div>

        <div className="card p-5 space-y-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-faint">Authorised access summary</p>
          <p className="text-[12.5px] text-ink-soft leading-relaxed">
            <strong className="text-ink">{state.operators.filter((o) => o.active).length}</strong> active email{state.operators.filter((o) => o.active).length === 1 ? '' : 's'} can enter the Owner Admin Centre. Primary owners <span className="font-mono text-[11.5px]">ominet2031@gmail.com</span> and <span className="font-mono text-[11.5px]">ominet@live.com</span> cannot be removed.
          </p>
          <div className="flex items-center gap-2 text-[11.5px] text-ink-faint pt-1">
            <IcX size={12} className="text-clay-600 shrink-0" />
            <span>Unlisted accounts are blocked automatically from both navigation and direct routes.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
