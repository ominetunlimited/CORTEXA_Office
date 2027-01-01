import { useEffect, useMemo, useState } from 'react';
import { useStore } from './store';
import { supabase } from './supabase';
import { loadEnterprise } from './enterprise-modules';
import { loadOfficeOps } from './office-ops-modules';
import { loadOrgHierarchy } from './org-hierarchy';

export type HitKind =
  | 'correspondence' | 'document' | 'matter' | 'meeting' | 'task' | 'contact'
  | 'contract' | 'project' | 'procurement' | 'hr' | 'connect'
  | 'visitor' | 'inventory' | 'fleet' | 'facility' | 'helpdesk' | 'travel' | 'compliance' | 'service' | 'position';
export interface Hit { kind: HitKind; id: string; ref: string; title: string; detail: string; archived: boolean; openable: boolean }
export interface RecordSearch { hits: Hit[]; searching: boolean; deviceOnly: boolean }

/* In the live app the server searches everything the person may read. What the browser has loaded is used in the
   demonstration, and as a clearly labelled fallback when the server cannot be reached. */
export function useRecordSearch(query: string): RecordSearch {
  const { searchAll, backend, me, db } = useStore();
  const q = query.trim();
  const [server, setServer] = useState<{ q: string; hits: Omit<Hit, 'openable'>[] | null }>({ q: '', hits: [] });
  const orgId = me?.orgId;

  useEffect(() => {
    if (!backend || !orgId || q.length < 2) return;
    let stale = false;
    const t = window.setTimeout(async () => {
      let hits: Omit<Hit, 'openable'>[] | null = null;
      try {
        const { data, error } = await supabase().rpc('search_records', { p_org: orgId, p_query: q, p_limit: 10 });
        if (!error) hits = (data as Omit<Hit, 'openable'>[] | null) ?? [];
      } catch { /* offline: fall back to the device */ }
      if (!stale) setServer({ q, hits });
    }, 250);
    return () => { stale = true; window.clearTimeout(t); };
  }, [backend, orgId, q]);

  const local = useMemo<Omit<Hit, 'openable'>[]>(() => {
    const r = searchAll(q);
    const ql = q.toLowerCase();
    const hit = (kind: HitKind, id: string, ref: string, title: string, detail: string) => ({ kind, id, ref, title, detail, archived: false });
    const ent = loadEnterprise(orgId);
    const ops = loadOfficeOps(orgId);
    const hier = loadOrgHierarchy(orgId);
    const extra: Omit<Hit, 'openable'>[] = ql.length < 2 ? [] : [
      ...ent.contracts.filter((x) => [x.ref, x.title, x.counterparty].some((s) => s.toLowerCase().includes(ql))).map((x) => hit('contract', x.id, x.ref, x.title, `${x.counterparty} · ${x.status}`)),
      ...ent.projects.filter((x) => [x.code, x.title, x.departmentName].some((s) => s.toLowerCase().includes(ql))).map((x) => hit('project', x.id, x.code, x.title, `${x.health} · ${x.progress}%`)),
      ...ent.procurements.filter((x) => [x.ref, x.title, x.poNumber ?? ''].some((s) => s.toLowerCase().includes(ql))).map((x) => hit('procurement', x.id, x.ref, x.title, x.status)),
      ...ent.employees.filter((x) => [x.staffNo, x.fullName, x.jobTitle].some((s) => s.toLowerCase().includes(ql))).map((x) => hit('hr', x.id, x.staffNo, x.fullName, `${x.jobTitle} · ${x.departmentName}`)),
      ...ent.connectWorkspaces.filter((x) => [x.title, x.partnerName, x.purpose].some((s) => s.toLowerCase().includes(ql))).map((x) => hit('connect', x.id, 'CONNECT', x.title, x.partnerName)),
      ...ops.visitors.filter((x) => [x.fullName, x.organisation, x.badgeNo, x.hostName].some((s) => s.toLowerCase().includes(ql))).map((x) => hit('visitor', x.id, x.badgeNo, x.fullName, `${x.organisation} · ${x.status}`)),
      ...ops.inventory.filter((x) => [x.sku, x.name, x.category, x.location].some((s) => s.toLowerCase().includes(ql))).map((x) => hit('inventory', x.id, x.sku, x.name, `${x.quantity} ${x.unit} · ${x.location}`)),
      ...ops.vehicles.filter((x) => [x.plateNo, x.label, x.driver].some((s) => s.toLowerCase().includes(ql))).map((x) => hit('fleet', x.id, x.plateNo, x.label, `${x.driver} · ${x.status}`)),
      ...ops.workOrders.filter((x) => [x.ref, x.title, x.location].some((s) => s.toLowerCase().includes(ql))).map((x) => hit('facility', x.id, x.ref, x.title, `${x.location} · ${x.status}`)),
      ...ops.helpdesk.filter((x) => [x.ref, x.subject, x.category, x.requester].some((s) => s.toLowerCase().includes(ql))).map((x) => hit('helpdesk', x.id, x.ref, x.subject, `${x.category} · ${x.status}`)),
      ...ops.travelRequests.filter((x) => [x.ref, x.destination, x.staffName, x.purpose].some((s) => s.toLowerCase().includes(ql))).map((x) => hit('travel', x.id, x.ref, x.destination, `${x.staffName} · ${x.status}`)),
      ...ops.filings.filter((x) => [x.ref, x.title, x.authority].some((s) => s.toLowerCase().includes(ql))).map((x) => hit('compliance', x.id, x.ref, x.title, `${x.authority} · ${x.status}`)),
      ...ops.serviceCases.filter((x) => [x.ref, x.subject, x.requesterName, x.caseType].some((s) => s.toLowerCase().includes(ql))).map((x) => hit('service', x.id, x.ref, x.subject, `${x.requesterName} · ${x.status}`)),
      ...hier.positions.filter((x) => [x.code, x.title, x.gradeLabel, x.department, x.baseRole, ...x.holderNames].some((s) => s.toLowerCase().includes(ql))).map((x) => hit('position', x.id, x.code, x.title, `T${x.tier} · ${x.gradeLabel} · ${x.department}`)),
    ];
    return [
      ...r.correspondence.map((c) => hit('correspondence', c.id, c.ref, c.subject, c.senderOrg ?? c.recipientOrg ?? '')),
      ...r.documents.map((d) => hit('document', d.id, d.fileNumber, d.title, d.category)),
      ...r.matters.map((m) => hit('matter', m.id, m.fileNumber, m.title, m.category)),
      ...r.meetings.map((m) => hit('meeting', m.id, m.ref, m.title, [m.date, m.venue].filter(Boolean).join(' · '))),
      ...r.tasks.map((t) => hit('task', t.id, t.ref, t.title, t.status)),
      ...r.contacts.map((c) => hit('contact', c.id, '', c.name, c.organisation)),
      ...extra,
    ];
  }, [q, searchAll, orgId]);

  const loaded = useMemo(() => new Set([db.correspondence, db.documents, db.matters, db.meetings, db.tasks, db.contacts].flatMap((list) => list.map((x) => x.id))), [db]);
  const current = server.q === q;
  const waiting = !!backend && q.length >= 2 && !current;
  const deviceOnly = !!backend && current && server.hits === null;
  const localKinds = ['contract', 'project', 'procurement', 'hr', 'connect', 'visitor', 'inventory', 'fleet', 'facility', 'helpdesk', 'travel', 'compliance', 'service', 'position'];
  const rows = q.length < 2 ? [] : !backend || deviceOnly ? local : current ? [...(server.hits ?? []), ...local.filter((x) => localKinds.includes(x.kind))] : [];
  return { hits: rows.map((h) => ({ ...h, openable: localKinds.includes(h.kind) ? true : loaded.has(h.id) })), searching: waiting, deviceOnly };
}
