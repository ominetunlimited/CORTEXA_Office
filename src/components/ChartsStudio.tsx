import React, { useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { Avatar } from './ui';
import { IcChart, IcDownload, IcLock } from './icons';
import { cx, download, lastNMonthKeys, monthKey, monthLabel, toCSV } from '../lib/utils';
import { loadExtendedFinanceRecords } from '../lib/finance-schemas';
import { checkModuleAccess } from '../lib/access-control';

type ChartKind = 'grouped-bar' | 'line' | 'hbar' | 'donut' | 'stacked';
type DatasetKey =
  | 'fin-cashflow'
  | 'fin-record-types'
  | 'fin-dept'
  | 'fin-budget'
  | 'reg-corr'
  | 'reg-tasks'
  | 'reg-docs';

interface Point {
  label: string;
  a: number;
  b?: number;
  note?: string;
}

const PALETTE = [
  'var(--color-pine-600)',
  'var(--color-brass-500)',
  'var(--color-steel-500)',
  'var(--color-clay-500)',
  'var(--color-moss-600)',
  'var(--cx-accent, #0b8c78)',
];

const DATASETS: { key: DatasetKey; label: string; scope: 'finance' | 'reports'; unit: 'money' | 'count'; seriesA: string; seriesB?: string }[] = [
  { key: 'fin-cashflow', label: 'Income vs expenditure', scope: 'finance', unit: 'money', seriesA: 'Income', seriesB: 'Expenditure' },
  { key: 'fin-record-types', label: 'By financial record type', scope: 'finance', unit: 'money', seriesA: 'Total amount' },
  { key: 'fin-dept', label: 'Expenditure by department', scope: 'finance', unit: 'money', seriesA: 'Spend' },
  { key: 'fin-budget', label: 'Budget allocated vs spent', scope: 'finance', unit: 'money', seriesA: 'Allocated', seriesB: 'Spent' },
  { key: 'reg-corr', label: 'Correspondence volume', scope: 'reports', unit: 'count', seriesA: 'Incoming', seriesB: 'Outgoing' },
  { key: 'reg-tasks', label: 'Tasks by status', scope: 'reports', unit: 'count', seriesA: 'Tasks' },
  { key: 'reg-docs', label: 'Documents by category', scope: 'reports', unit: 'count', seriesA: 'Documents' },
];

export function ChartsStudio({ mode = 'all' }: { mode?: 'finance' | 'reports' | 'all' }) {
  const { db, me, users, departments, fmtMoney, budgetSpent, toast } = useStore();
  const available = useMemo(
    () => (mode === 'all' ? DATASETS : DATASETS.filter((d) => d.scope === mode)),
    [mode],
  );
  const [dataset, setDataset] = useState<DatasetKey>(available[0]?.key ?? 'fin-cashflow');
  const [chartKind, setChartKind] = useState<ChartKind>('grouped-bar');
  const [windowM, setWindowM] = useState<3 | 6 | 12>(6);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const meta = available.find((d) => d.key === dataset) ?? available[0];
  const extFin = useMemo(() => loadExtendedFinanceRecords(me?.orgId), [me?.orgId]);

  const points = useMemo<Point[]>(() => {
    const months = lastNMonthKeys(windowM);
    const fin = db.finance.filter((t) => t.orgId === me?.orgId && !['Rejected', 'Cancelled', 'Draft'].includes(t.status));
    if (meta.key === 'fin-cashflow') {
      return months.map((mk) => {
        const incBase = fin.filter((t) => t.kind === 'income' && monthKey(t.date) === mk).reduce((s, t) => s + t.amount, 0);
        const expBase = fin.filter((t) => t.kind === 'expenditure' && monthKey(t.date) === mk).reduce((s, t) => s + t.amount, 0);
        const incExt = extFin.filter((r) => r.direction === 'inflow' && r.status !== 'Rejected' && monthKey(r.date) === mk).reduce((s, r) => s + r.amount, 0);
        const expExt = extFin.filter((r) => r.direction === 'outflow' && r.status !== 'Rejected' && monthKey(r.date) === mk).reduce((s, r) => s + r.amount, 0);
        return { label: monthLabel(mk), a: incBase + incExt, b: expBase + expExt };
      });
    }
    if (meta.key === 'fin-record-types') {
      const map = new Map<string, number>();
      fin.forEach((t) => map.set(t.kind === 'income' ? 'Core Income' : 'Core Expenditure', (map.get(t.kind === 'income' ? 'Core Income' : 'Core Expenditure') ?? 0) + t.amount));
      extFin.filter((r) => r.status !== 'Rejected').forEach((r) => map.set(r.schemaName, (map.get(r.schemaName) ?? 0) + r.amount));
      return Array.from(map.entries()).map(([label, a]) => ({ label, a })).sort((x, y) => y.a - x.a).slice(0, 7);
    }
    if (meta.key === 'fin-dept') {
      return departments.map((d) => ({
        label: d.code || d.name.slice(0, 10),
        a: fin.filter((t) => t.kind === 'expenditure' && t.departmentId === d.id).reduce((s, t) => s + t.amount, 0),
        note: d.name,
      })).filter((p) => p.a > 0).sort((x, y) => y.a - x.a);
    }
    if (meta.key === 'fin-budget') {
      return db.budgets.filter((b) => b.orgId === me?.orgId).slice(0, 7).map((b) => ({
        label: b.category,
        a: b.allocated,
        b: budgetSpent(b.id),
      }));
    }
    if (meta.key === 'reg-corr') {
      const corr = db.correspondence.filter((c) => c.orgId === me?.orgId && !c.archived);
      return months.map((mk) => ({
        label: monthLabel(mk),
        a: corr.filter((c) => c.direction === 'incoming' && monthKey(c.dateReceived) === mk).length,
        b: corr.filter((c) => c.direction === 'outgoing' && monthKey(c.dateReceived) === mk).length,
      }));
    }
    if (meta.key === 'reg-tasks') {
      const tasks = db.tasks.filter((t) => t.orgId === me?.orgId && !t.archived);
      const map = new Map<string, number>();
      tasks.forEach((t) => map.set(t.status, (map.get(t.status) ?? 0) + 1));
      return Array.from(map.entries()).map(([label, a]) => ({ label, a })).sort((x, y) => y.a - x.a);
    }
    const docs = db.documents.filter((d) => d.orgId === me?.orgId && !d.archived);
    const map = new Map<string, number>();
    docs.forEach((d) => map.set(d.category, (map.get(d.category) ?? 0) + 1));
    return Array.from(map.entries()).map(([label, a]) => ({ label, a })).sort((x, y) => y.a - x.a).slice(0, 7);
  }, [meta.key, windowM, db, me?.orgId, extFin, departments, budgetSpent]);

  const fmtVal = (n: number) => (meta.unit === 'money' ? fmtMoney(n) : String(n));
  const totalA = points.reduce((s, p) => s + p.a, 0);
  const totalB = points.reduce((s, p) => s + (p.b ?? 0), 0);
  const maxVal = Math.max(1, ...points.flatMap((p) => [p.a, p.b ?? 0, chartKind === 'stacked' ? p.a + (p.b ?? 0) : 0]));

  const exportCsv = () => {
    const rows = points.map((p) => ({
      Label: p.note || p.label,
      [meta.seriesA]: p.a,
      ...(meta.seriesB ? { [meta.seriesB]: p.b ?? 0 } : {}),
    }));
    download(`cortexa-chart-${meta.key}-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(rows), 'text/csv');
    toast('Chart data exported to CSV');
  };

  const exportSvg = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const xml = new XMLSerializer().serializeToString(svg);
    download(`cortexa-chart-${meta.key}.svg`, xml, 'image/svg+xml');
    toast('Chart graphic exported as SVG');
  };

  const chartStaff = useMemo(() => {
    const mod = mode === 'finance' ? 'finance' : 'reports';
    return users
      .filter((u) => u.active && u.orgId === me?.orgId)
      .map((u) => ({ user: u, access: checkModuleAccess(u, mod) }))
      .filter((x) => x.access.allowed)
      .slice(0, 8);
  }, [users, me?.orgId, mode]);

  const W = 720, H = 260, PAD_L = 56, PAD_R = 20, PAD_T = 22, PAD_B = 40;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const isTimeSeries = meta.key === 'fin-cashflow' || meta.key === 'reg-corr';
  const hovered = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div className="space-y-4">
      {/* Controls Bar */}
      <div className="card p-4 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <label className="sr-only" htmlFor="cs-dataset">Dataset</label>
          <select
            id="cs-dataset"
            className="input !w-auto min-w-[210px] !py-1.5 text-[12.5px]"
            value={meta.key}
            onChange={(e) => { setDataset(e.target.value as DatasetKey); setHoverIdx(null); }}
          >
            {available.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
          </select>

          <div className="flex items-center gap-0.5 p-0.5 rounded-[10px] bg-surface-elevated border border-line" role="group" aria-label="Chart type">
            {([
              ['grouped-bar', 'Bars'],
              ['line', 'Line'],
              ['stacked', 'Stacked'],
              ['hbar', 'Rank'],
              ['donut', 'Share'],
            ] as [ChartKind, string][]).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setChartKind(k)}
                className={cx(
                  'px-2.5 py-1 text-[11.5px] font-medium rounded-[8px] cursor-pointer transition-colors whitespace-nowrap',
                  chartKind === k ? 'bg-card text-ink shadow-xs' : 'text-ink-faint hover:text-ink',
                )}
              >
                {lbl}
              </button>
            ))}
          </div>

          {isTimeSeries && (
            <div className="flex items-center gap-0.5 p-0.5 rounded-[10px] bg-surface-elevated border border-line" role="group" aria-label="Time window">
              {([3, 6, 12] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setWindowM(m)}
                  className={cx(
                    'px-2 py-1 text-[11px] font-mono rounded-[7px] cursor-pointer transition-colors',
                    windowM === m ? 'bg-card text-ink shadow-xs' : 'text-ink-faint hover:text-ink',
                  )}
                >
                  {m}M
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button type="button" className="btn-ghost btn-sm" onClick={exportSvg} disabled={chartKind === 'hbar'}>
            <IcDownload size={13} /> SVG
          </button>
          <button type="button" className="btn-ghost btn-sm" onClick={exportCsv}>
            <IcDownload size={13} /> CSV
          </button>
        </div>
      </div>

      {/* Main Chart Canvas */}
      <div className="grid xl:grid-cols-[minmax(0,1fr)_270px] gap-4 items-start">
        <div className="card p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-3 pb-3 mb-4 border-b border-line-soft">
            <div>
              <h3 className="font-display font-bold text-[15.5px] text-ink flex items-center gap-2">
                <IcChart size={15} className="text-pine-600" />
                {meta.label}
              </h3>
              <p className="text-[11.5px] text-ink-faint mt-0.5 tabular-nums">
                {meta.seriesA}: <strong className="text-ink">{fmtVal(totalA)}</strong>
                {meta.seriesB && (
                  <>
                    {' · '}
                    {meta.seriesB}: <strong className="text-ink">{fmtVal(totalB)}</strong>
                    {meta.key === 'fin-cashflow' && (
                      <>
                        {' · '}Net: <strong className={totalA - totalB >= 0 ? 'text-pine-600' : 'text-clay-600'}>{fmtVal(totalA - totalB)}</strong>
                      </>
                    )}
                  </>
                )}
              </p>
            </div>
            {hovered && (
              <div className="text-[12px] font-mono tabular-nums text-ink-soft">
                <span className="text-ink font-semibold">{hovered.note || hovered.label}</span>
                {' · '}
                {meta.seriesA} {fmtVal(hovered.a)}
                {meta.seriesB && hovered.b !== undefined ? ` · ${meta.seriesB} ${fmtVal(hovered.b)}` : ''}
              </div>
            )}
          </div>

          {points.length === 0 ? (
            <p className="py-12 text-center text-[13px] text-ink-faint">No records found for this dataset yet.</p>
          ) : chartKind === 'hbar' ? (
            <div className="space-y-3 py-1">
              {points.map((p, i) => (
                <div key={p.label} className="space-y-1">
                  <div className="flex items-center justify-between text-[12px] gap-2">
                    <span className="text-ink-soft truncate">{p.note || p.label}</span>
                    <span className="font-mono font-semibold text-ink tabular-nums whitespace-nowrap">
                      {fmtVal(p.a)}{p.b !== undefined ? ` / ${fmtVal(p.b)}` : ''}
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-line-soft overflow-hidden flex">
                    <div
                      className="h-full transition-all duration-500"
                      style={{ width: `${Math.max(2, (p.a / maxVal) * 100)}%`, background: PALETTE[i % PALETTE.length] }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : chartKind === 'donut' ? (
            <div className="flex flex-col sm:flex-row items-center gap-6 py-2">
              <svg ref={svgRef} viewBox="0 0 220 220" className="w-[210px] h-[210px] shrink-0">
                {(() => {
                  const total = Math.max(1, totalA);
                  const R = 74, C = 2 * Math.PI * R;
                  let acc = 0;
                  return (
                    <>
                      <g transform="rotate(-90 110 110)">
                        <circle cx="110" cy="110" r={R} fill="none" stroke="var(--color-line-soft)" strokeWidth="26" />
                        {points.map((p, i) => {
                          const frac = p.a / total;
                          const dash = frac * C;
                          const off = -acc * C;
                          acc += frac;
                          return (
                            <circle
                              key={p.label}
                              cx="110"
                              cy="110"
                              r={R}
                              fill="none"
                              stroke={PALETTE[i % PALETTE.length]}
                              strokeWidth={hoverIdx === i ? 30 : 26}
                              strokeDasharray={`${dash} ${C - dash}`}
                              strokeDashoffset={off}
                              className="transition-all duration-300 cursor-pointer"
                              onMouseEnter={() => setHoverIdx(i)}
                              onMouseLeave={() => setHoverIdx(null)}
                            />
                          );
                        })}
                      </g>
                      <text x="110" y="106" textAnchor="middle" fill="var(--color-ink-faint)" fontSize="10" fontFamily="DM Mono, monospace">TOTAL</text>
                      <text x="110" y="124" textAnchor="middle" fill="var(--color-ink)" fontSize="14" fontWeight="700" fontFamily="Onest, sans-serif">
                        {meta.unit === 'money' ? `${(totalA / 1000000).toFixed(1)}M` : totalA}
                      </text>
                    </>
                  );
                })()}
              </svg>
              <div className="flex-1 w-full space-y-2">
                {points.map((p, i) => {
                  const pct = totalA > 0 ? Math.round((p.a / totalA) * 100) : 0;
                  return (
                    <div
                      key={p.label}
                      onMouseEnter={() => setHoverIdx(i)}
                      onMouseLeave={() => setHoverIdx(null)}
                      className="flex items-center justify-between gap-3 py-1 border-b border-line-soft last:border-0 text-[12px]"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ background: PALETTE[i % PALETTE.length] }} />
                        <span className="text-ink-soft truncate">{p.note || p.label}</span>
                      </span>
                      <span className="font-mono tabular-nums text-ink font-medium whitespace-nowrap">
                        {fmtVal(p.a)} · {pct}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible" role="img" aria-label={meta.label}>
              {/* Horizontal gridlines */}
              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const y = PAD_T + plotH * (1 - t);
                const val = maxVal * t;
                const tick = meta.unit === 'money'
                  ? val >= 1e6 ? `${(val / 1e6).toFixed(1)}M` : val >= 1e3 ? `${Math.round(val / 1e3)}k` : String(Math.round(val))
                  : String(Math.round(val));
                return (
                  <g key={t}>
                    <line x1={PAD_L} y1={y} x2={W - PAD_R} y2={y} stroke="var(--color-line-soft)" strokeDasharray={t === 0 ? undefined : '3 3'} />
                    <text x={PAD_L - 8} y={y + 4} textAnchor="end" fontSize="10" fill="var(--color-ink-faint)" fontFamily="DM Mono, monospace">
                      {tick}
                    </text>
                  </g>
                );
              })}

              {chartKind === 'line' ? (() => {
                const step = points.length > 1 ? plotW / (points.length - 1) : plotW / 2;
                const xOf = (i: number) => PAD_L + (points.length > 1 ? i * step : plotW / 2);
                const yOf = (v: number) => PAD_T + plotH * (1 - v / maxVal);
                const dA = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i)} ${yOf(p.a)}`).join(' ');
                const areaA = `${dA} L ${xOf(points.length - 1)} ${PAD_T + plotH} L ${xOf(0)} ${PAD_T + plotH} Z`;
                const dB = meta.seriesB ? points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i)} ${yOf(p.b ?? 0)}`).join(' ') : '';
                return (
                  <>
                    <path d={areaA} fill="var(--color-pine-600)" opacity="0.1" />
                    <path d={dA} fill="none" stroke="var(--color-pine-600)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                    {dB && <path d={dB} fill="none" stroke="var(--color-clay-500)" strokeWidth="2.2" strokeDasharray="5 4" strokeLinecap="round" strokeLinejoin="round" />}
                    {points.map((p, i) => (
                      <g key={p.label} onMouseEnter={() => setHoverIdx(i)} onMouseLeave={() => setHoverIdx(null)} className="cursor-pointer">
                        <circle cx={xOf(i)} cy={yOf(p.a)} r={hoverIdx === i ? 5 : 3.5} fill="var(--color-pine-600)" />
                        {meta.seriesB && <circle cx={xOf(i)} cy={yOf(p.b ?? 0)} r={hoverIdx === i ? 5 : 3.2} fill="var(--color-clay-500)" />}
                        <text x={xOf(i)} y={H - 12} textAnchor="middle" fontSize="10" fill="var(--color-ink-faint)" fontFamily="DM Mono, monospace">
                          {p.label.slice(0, 10)}
                        </text>
                      </g>
                    ))}
                  </>
                );
              })() : (() => {
                const slot = plotW / Math.max(1, points.length);
                const bw = Math.min(34, slot * (meta.seriesB && chartKind === 'grouped-bar' ? 0.34 : 0.56));
                return points.map((p, i) => {
                  const cxSlot = PAD_L + slot * i + slot / 2;
                  const hA = Math.max(p.a ? 3 : 0, (p.a / maxVal) * plotH);
                  const hB = Math.max(p.b ? 3 : 0, ((p.b ?? 0) / maxVal) * plotH);
                  const yBase = PAD_T + plotH;
                  return (
                    <g key={p.label} onMouseEnter={() => setHoverIdx(i)} onMouseLeave={() => setHoverIdx(null)} className="cursor-pointer">
                      {chartKind === 'stacked' && meta.seriesB ? (
                        <>
                          <rect x={cxSlot - bw / 2} y={yBase - hA} width={bw} height={hA} rx="3" fill="var(--color-pine-600)" opacity={hoverIdx === null || hoverIdx === i ? 1 : 0.55} />
                          <rect x={cxSlot - bw / 2} y={yBase - hA - hB} width={bw} height={hB} rx="3" fill="var(--color-brass-500)" opacity={hoverIdx === null || hoverIdx === i ? 1 : 0.55} />
                        </>
                      ) : meta.seriesB ? (
                        <>
                          <rect x={cxSlot - bw - 2} y={yBase - hA} width={bw} height={hA} rx="3" fill="var(--color-pine-600)" opacity={hoverIdx === null || hoverIdx === i ? 1 : 0.55} />
                          <rect x={cxSlot + 2} y={yBase - hB} width={bw} height={hB} rx="3" fill="var(--color-clay-500)" opacity={hoverIdx === null || hoverIdx === i ? 1 : 0.55} />
                        </>
                      ) : (
                        <rect x={cxSlot - bw / 2} y={yBase - hA} width={bw} height={hA} rx="3" fill={PALETTE[i % PALETTE.length]} opacity={hoverIdx === null || hoverIdx === i ? 1 : 0.55} />
                      )}
                      <text x={cxSlot} y={H - 12} textAnchor="middle" fontSize="10" fill="var(--color-ink-faint)" fontFamily="DM Mono, monospace">
                        {p.label.slice(0, 10)}
                      </text>
                    </g>
                  );
                });
              })()}
            </svg>
          )}

          {/* Legend */}
          {meta.seriesB && chartKind !== 'hbar' && chartKind !== 'donut' && (
            <div className="flex flex-wrap items-center gap-4 mt-3 pt-3 border-t border-line-soft text-[11.5px] text-ink-soft">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: 'var(--color-pine-600)' }} />
                {meta.seriesA}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: chartKind === 'stacked' ? 'var(--color-brass-500)' : 'var(--color-clay-500)' }} />
                {meta.seriesB}
              </span>
            </div>
          )}
        </div>

        {/* Authorised Chart Staff Sidebar */}
        <aside className="card p-4 space-y-3">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-faint">Analytics access</p>
            <h4 className="font-display font-bold text-[13.5px] text-ink mt-1">Staff authorised for charts</h4>
            <p className="text-[11.5px] text-ink-faint mt-0.5 leading-snug">
              Controlled by role or active access token for {mode === 'finance' ? 'Finance' : 'Reports'}.
            </p>
          </div>
          <ul className="divide-y divide-line-soft">
            {chartStaff.map(({ user, access }) => (
              <li key={user.id} className="py-2 flex items-center gap-2.5">
                <Avatar name={user.name} color={user.color} size={26} photo={user.photo} />
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-medium text-ink truncate">{user.name}</p>
                  <p className="text-[10.5px] text-ink-faint truncate">{user.title}{access.via === 'token' ? ' · Token' : ''}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-ink-faint flex items-center gap-1.5 pt-1 border-t border-line-soft">
            <IcLock size={12} className="shrink-0" />
            Grant additional staff via Access tokens in Admin.
          </p>
        </aside>
      </div>
    </div>
  );
}
