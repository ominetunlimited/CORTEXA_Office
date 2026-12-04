import React, { useMemo } from 'react';
import { useStore } from '../lib/store';
import { daysUntil, dateOnly } from '../lib/utils';
import type { Route } from '../lib/types';

/* The sector's own dashboard widgets, showing only figures the application can actually compute.
   Widgets whose source module is not built yet are not drawn as if they were live; they are counted
   in the footer instead. No figure here is invented, and an empty register shows zero. */

type Source = { count: (c: Counts) => number; route: Route; };
interface Counts { incoming: number; outgoing: number; overdueResponses: number; pendingApprovals: number; meetings: number; activeTasks: number; overdueTasks: number; openMatters: number; announcements: number }

const IN: Source = { count: (c) => c.incoming, route: { name: 'correspondence' } as Route };
const APPR: Source = { count: (c) => c.pendingApprovals, route: { name: 'approvals' } as Route };
const MEET: Source = { count: (c) => c.meetings, route: { name: 'meetings' } as Route };
const TASK: Source = { count: (c) => c.activeTasks, route: { name: 'tasks' } as Route };
const MATT: Source = { count: (c) => c.openMatters, route: { name: 'matters' } as Route };

const SOURCES: Record<string, Source> = {
  donor_correspondence: IN, incoming_institutional_correspondence: IN, incoming_official_correspondence: IN, incoming_administrative_correspondence: IN, incoming_correspondence: IN,
  outgoing_correspondence: { count: (c) => c.outgoing, route: { name: 'correspondence' } as Route },
  overdue_responses: { count: (c) => c.overdueResponses, route: { name: 'correspondence' } as Route },
  approval_requests: APPR, pending_approvals: APPR, management_approvals: APPR, matters_pending_approval: APPR,
  academic_committee_meetings: MEET, official_meetings: MEET, committee_meetings: MEET, meetings: MEET, upcoming_meetings: MEET,
  departmental_tasks: TASK, pending_administrative_actions: TASK, outstanding_administrative_actions: TASK,
  outstanding_deadlines: { count: (c) => c.overdueTasks, route: { name: 'tasks' } as Route },
  senate_and_board_matters: MATT, policy_and_programme_matters: MATT,
  institutional_announcements: { count: (c) => c.announcements, route: { name: 'announcements' } as Route },
  announcements: { count: (c) => c.announcements, route: { name: 'announcements' } as Route },
};

export function SectorPriorities() {
  const { me, db, sector, nav, moduleOn } = useStore();
  const counts = useMemo<Counts>(() => {
    const o = me?.orgId;
    const corr = db.correspondence.filter((c) => c.orgId === o && !c.archived);
    const open = ['Received', 'Registered', 'Pending Review', 'Assigned', 'In Progress', 'Awaiting Response'];
    const tasks = db.tasks.filter((t) => t.orgId === o && !t.archived);
    return {
      incoming: corr.filter((c) => c.direction === 'incoming' && open.includes(c.status)).length,
      outgoing: corr.filter((c) => c.direction === 'outgoing').length,
      overdueResponses: corr.filter((c) => c.responseRequired && c.responseDeadline && daysUntil(c.responseDeadline) < 0 && !['Responded', 'Closed', 'Archived'].includes(c.status)).length,
      pendingApprovals: db.approvals.filter((a) => a.orgId === o && a.overall === 'Pending').length,
      meetings: db.meetings.filter((m) => m.orgId === o && !m.archived && m.status !== 'Cancelled' && m.status !== 'Completed' && daysUntil(m.date) >= 0).length,
      activeTasks: tasks.filter((t) => ['Not Started', 'In Progress', 'Pending'].includes(t.status)).length,
      overdueTasks: tasks.filter((t) => !['Completed', 'Cancelled'].includes(t.status) && t.dueDate && daysUntil(t.dueDate) < 0).length,
      openMatters: db.matters.filter((m) => m.orgId === o && !m.archived && !['Closed', 'Archived'].includes(String(m.status))).length,
      announcements: db.announcements.filter((a) => a.orgId === o && (!a.expiresAt || a.expiresAt >= dateOnly(0))).length,
    };
  }, [db, me]);

  const widgets = sector?.dashboard ?? [];
  if (!sector || widgets.length === 0) return null;
  const live = widgets.filter((w) => SOURCES[w.key]);
  const waiting = widgets.length - live.length;

  return (
    <section aria-label={`${sector.name} priorities`} className="mb-5">
      <div className="flex items-baseline justify-between mb-2">
        <h2 className="text-[13px] font-semibold text-ink">Your priorities</h2>
        {waiting > 0 && <span className="text-[11px] text-ink-faint">{waiting} more will appear as their modules are built</span>}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2.5">
        {live.map((w) => {
          const s = SOURCES[w.key];
          const n = s.count(counts);
          return (
            <button key={w.key} type="button" onClick={() => nav(s.route)} className="card p-3 text-left hover:border-pine-300 transition-colors cursor-pointer">
              <p className="text-[22px] font-bold text-ink leading-none tabular-nums">{n}</p>
              <p className="text-[12px] text-ink-soft mt-1.5 leading-snug">{w.title}</p>
            </button>
          );
        })}
      </div>
    </section>
  );
}
