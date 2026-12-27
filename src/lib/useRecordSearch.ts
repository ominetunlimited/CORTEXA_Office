import { useEffect, useMemo, useState } from 'react';
import { useStore } from './store';
import { supabase } from './supabase';

export type HitKind = 'correspondence' | 'document' | 'matter' | 'meeting' | 'task' | 'contact';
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
    const hit = (kind: HitKind, id: string, ref: string, title: string, detail: string) => ({ kind, id, ref, title, detail, archived: false });
    return [
      ...r.correspondence.map((c) => hit('correspondence', c.id, c.ref, c.subject, c.senderOrg ?? c.recipientOrg ?? '')),
      ...r.documents.map((d) => hit('document', d.id, d.fileNumber, d.title, d.category)),
      ...r.matters.map((m) => hit('matter', m.id, m.fileNumber, m.title, m.category)),
      ...r.meetings.map((m) => hit('meeting', m.id, m.ref, m.title, [m.date, m.venue].filter(Boolean).join(' · '))),
      ...r.tasks.map((t) => hit('task', t.id, t.ref, t.title, t.status)),
      ...r.contacts.map((c) => hit('contact', c.id, '', c.name, c.organisation)),
    ];
  }, [q, searchAll]);

  const loaded = useMemo(() => new Set([db.correspondence, db.documents, db.matters, db.meetings, db.tasks, db.contacts].flatMap((list) => list.map((x) => x.id))), [db]);
  const current = server.q === q;
  const waiting = !!backend && q.length >= 2 && !current;
  const deviceOnly = !!backend && current && server.hits === null;
  const rows = q.length < 2 ? [] : !backend || deviceOnly ? local : current ? server.hits ?? [] : [];
  return { hits: rows.map((h) => ({ ...h, openable: loaded.has(h.id) })), searching: waiting, deviceOnly };
}
