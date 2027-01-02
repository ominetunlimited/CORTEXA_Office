import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { cx } from '../lib/utils';
import {
  IcFile, IcStamp, IcCheckSquare, IcCalendar, IcUsers, IcEnvelope, IcSeal, IcBook, IcChart,
  IcArchive, IcColumns, IcBell, IcClock, IcShield, IcPlus, IcX, IcChevL, IcChevR, IcEdit, IcCheck,
} from './icons';
import {
  QA_CATALOGUE, QA_MAX, availableEntries, loadQuickAccess, saveQuickAccess, type QAId, type QAContext,
} from '../lib/quickaccess';

const ICONS: Record<QAId, (p: { size?: number }) => React.ReactElement> = {
  documents: IcFile, approvals: IcStamp, tasks: IcCheckSquare, calendar: IcCalendar, meetings: IcUsers,
  correspondence: IcEnvelope, matters: IcSeal, notes: IcBook, contacts: IcBook, reports: IcChart,
  archive: IcArchive, finance: IcChart, deadlines: IcClock, announcements: IcBell, assets: IcColumns,
  departments: IcColumns, admin: IcShield,
};

/* Quick Access: up to five shortcuts on the dashboard hero (desktop) and a
   horizontal rail below it (mobile). Saved per user; every shortcut opens a
   real page and only appears if the user may open that page.              */
export function QuickAccess({ variant }: { variant: 'hero' | 'rail' | 'bar' }) {
  const { me, nav, flag, canUser } = useStore();
  const ctx: QAContext = useMemo(
    () => ({ flag, canManage: canUser('manageOrg') || canUser('viewAudit') || canUser('manageUsers') }),
    [flag, canUser],
  );
  const userId = me?.id ?? '';
  const [list, setList] = useState<QAId[]>(() => loadQuickAccess(userId, ctx));
  const [editing, setEditing] = useState(false);

  useEffect(() => { setList(loadQuickAccess(userId, ctx)); }, [userId, ctx]);

  const commit = (next: QAId[]) => { setList(next); saveQuickAccess(userId, next); };
  const byId = (id: QAId) => QA_CATALOGUE.find((e) => e.id === id)!;
  const addable = availableEntries(ctx).filter((e) => !list.includes(e.id));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d; if (j < 0 || j >= list.length) return;
    const n = [...list]; [n[i], n[j]] = [n[j], n[i]]; commit(n);
  };

  const hero = variant === 'hero';
  const tile = (id: QAId, i: number) => {
    const e = byId(id); const Ic = ICONS[id];
    return (
      <li key={id} className="relative">
        <button
          onClick={() => !editing && nav({ name: e.route })}
          disabled={editing}
          className={cx(
            'flex flex-col items-center justify-center gap-1.5 rounded-xl cursor-pointer text-center transition-colors disabled:cursor-default',
            hero ? 'w-[84px] h-[76px] bg-white/10 hover:bg-white/20 border border-white/20 text-white'
                 : 'w-[78px] h-[72px] card text-ink',
          )}>
          <Ic size={18} />
          <span className="text-[10.5px] font-semibold leading-tight px-1 truncate max-w-full">{e.label}</span>
        </button>
        {editing && (
          <span className="absolute -top-2 left-0 right-0 flex justify-between px-0.5">
            <span className="flex gap-0.5">
              <button aria-label={`Move ${e.label} earlier`} disabled={i === 0} onClick={() => move(i, -1)} className="size-5 rounded-full bg-white text-pine-900 shadow grid place-items-center disabled:opacity-40 cursor-pointer"><IcChevL size={11} /></button>
              <button aria-label={`Move ${e.label} later`} disabled={i === list.length - 1} onClick={() => move(i, 1)} className="size-5 rounded-full bg-white text-pine-900 shadow grid place-items-center disabled:opacity-40 cursor-pointer"><IcChevR size={11} /></button>
            </span>
            <button aria-label={`Remove ${e.label}`} onClick={() => commit(list.filter((x) => x !== id))} className="size-5 rounded-full bg-clay-600 text-white shadow grid place-items-center cursor-pointer"><IcX size={11} /></button>
          </span>
        )}
      </li>
    );
  };

  return (
    <div className={hero ? 'relative' : variant === 'bar' ? '' : 'lg:hidden mb-5'} aria-label="Quick Access" role="group">
      <div className={cx('flex items-center gap-2 mb-2', hero ? 'justify-end' : 'justify-between')}>
        <h3 className={cx('text-[10px] font-bold uppercase tracking-[0.18em]', hero ? 'text-[#75dff0]' : 'text-ink-faint')}>Quick Access</h3>
        <button onClick={() => setEditing((v) => !v)} aria-pressed={editing}
          className={cx('inline-flex items-center gap-1 text-[10.5px] font-bold cursor-pointer', hero ? 'text-white/80 hover:text-white' : 'text-steel-600')}>
          {editing ? <><IcCheck size={12} /> Done</> : <><IcEdit size={12} /> Customise</>}
        </button>
      </div>
      {list.length === 0 && !editing && (
        <p className={cx('text-[12px]', hero ? 'text-[#c8c8e2]' : 'text-ink-faint')}>No shortcuts yet. Choose Customise to add up to {QA_MAX}.</p>
      )}
      <ul className={cx('flex gap-2.5', hero ? 'flex-wrap justify-end' : 'overflow-x-auto pb-1 -mx-1 px-1 snap-x')}>
        {list.map(tile)}
        {editing && list.length < QA_MAX && addable.length > 0 && (
          <li>
            <label className={cx('flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed cursor-pointer',
              hero ? 'w-[84px] h-[76px] border-white/40 text-white' : 'w-[78px] h-[72px] border-line text-ink-soft')}>
              <IcPlus size={16} />
              <span className="sr-only">Add a shortcut</span>
              <select aria-label="Add a shortcut" value="" onChange={(e) => e.target.value && commit([...list, e.target.value as QAId].slice(0, QA_MAX))}
                className="w-[70px] text-[10px] bg-transparent text-center cursor-pointer text-inherit [&>option]:text-black">
                <option value="">Add</option>
                {addable.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
              </select>
            </label>
          </li>
        )}
      </ul>
    </div>
  );
}
