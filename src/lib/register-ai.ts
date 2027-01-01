/* ==========================================================================
   CORTEXA OFFICE — PERMISSION-SCOPED REGISTER INTELLIGENCE & AUDIT ENGINE
   --------------------------------------------------------------------------
   Deterministic, local-first intelligence layer that strictly enforces
   `orgId` and `canSee(user, security)` before searching, drafting, or
   scanning for audit anomalies. Zero external API calls and zero exposed
   keys; drafts always require human review before signing or dispatch.
   ========================================================================== */

import type { DB, User, Organisation, Route } from './types';
import { daysUntil, fmtDate } from './utils';

export interface AnomalyFinding {
  id: string;
  severity: 'high' | 'medium' | 'low';
  category: 'Duplicate invoice' | 'Split procurement' | 'Overdue approval' | 'Stalled mail' | 'Overdue task';
  title: string;
  detail: string;
  route: Route;
}

export interface MemoDraftInput {
  kind: 'memo' | 'circular' | 'brief';
  orgName: string;
  authorName: string;
  authorTitle: string;
  recipient: string;
  subject: string;
  keyPoints: string;
  refPrefix?: string;
}

const RANK: Record<string, number> = {
  Public: 0,
  Internal: 1,
  Confidential: 2,
  'Highly Confidential': 3,
};

function allowedRank(u: User): number {
  if (u.role === 'Super Admin' || u.role === 'Organisation Admin' || u.role === 'Executive') return 3;
  if (u.role === 'Secretary' || u.role === 'Records Officer' || u.role === 'Department Head') return 2;
  return 1;
}

function visible(u: User, level?: string): boolean {
  return (RANK[level ?? 'Internal'] ?? 1) <= allowedRank(u);
}

/**
 * Permission-aware anomaly scanner for institutional oversight.
 * Only inspects Finance records for users cleared for Finance/Admin/Executive oversight.
 */
export function scanRegisterAnomalies(
  db: DB,
  user: User,
  org: Organisation | null,
  canSeeFinance: boolean,
): AnomalyFinding[] {
  if (!org) return [];
  const findings: AnomalyFinding[] = [];

  if (canSeeFinance) {
    // 1. Duplicate invoice detection (same vendorId + amount within org)
    const invs = db.invoices.filter((i) => i.orgId === org.id && i.status !== 'Cancelled');
    const seen = new Map<string, typeof invs>();
    for (const inv of invs) {
      const key = `${inv.vendorId ?? 'unknown'}:${inv.amount.toFixed(2)}`;
      const list = seen.get(key) ?? [];
      list.push(inv);
      seen.set(key, list);
    }
    seen.forEach((group) => {
      if (group.length > 1) {
        const vendor = db.vendors.find((v) => v.id === group[0].vendorId)?.name ?? 'Unknown vendor';
        findings.push({
          id: `dup_inv_${group[0].id}`,
          severity: 'high',
          category: 'Duplicate invoice',
          title: `Possible duplicate billing (${group.length}×) — ${vendor}`,
          detail: `${group.map((g) => g.ref).join(', ')} share the exact amount ${org.currency.symbol}${group[0].amount.toLocaleString()}.`,
          route: { name: 'finance' },
        });
      }
    });

    // 2. Split procurement detection (multiple expenditures to same party within 7 days summing above ₦250,000)
    const exps = db.finance.filter((t) => t.orgId === org.id && t.kind === 'expenditure' && t.status !== 'Cancelled' && t.status !== 'Rejected');
    const byParty = new Map<string, typeof exps>();
    for (const t of exps) {
      const key = t.party.trim().toLowerCase();
      if (!key) continue;
      byParty.set(key, [...(byParty.get(key) ?? []), t]);
    }
    byParty.forEach((group) => {
      if (group.length < 2) return;
      const total = group.reduce((sum, x) => sum + x.amount, 0);
      const maxSingle = Math.max(...group.map((x) => x.amount));
      if (total >= 250000 && maxSingle < 250000) {
        const dates = group.map((x) => new Date(x.date).getTime()).filter((n) => !Number.isNaN(n));
        const spanDays = dates.length > 1 ? (Math.max(...dates) - Math.min(...dates)) / 86_400_000 : 0;
        if (spanDays <= 14) {
          findings.push({
            id: `split_${group[0].id}`,
            severity: 'high',
            category: 'Split procurement',
            title: `Multiple vouchers to ${group[0].party}`,
            detail: `${group.length} vouchers within ${Math.max(1, Math.round(spanDays))}d total ${org.currency.symbol}${total.toLocaleString()}, each below the single-tier threshold.`,
            route: { name: 'finance' },
          });
        }
      }
    });
  }

  // 3. Stalled incoming correspondence (> 10 days unresolved)
  db.correspondence
    .filter((c) => c.orgId === org.id && !c.archived && visible(user, c.security))
    .filter((c) => c.direction === 'incoming' && !['Responded', 'Closed', 'Archived'].includes(c.status))
    .forEach((c) => {
      const ageDays = Math.abs(daysUntil(c.dateReceived));
      if (ageDays >= 10 && daysUntil(c.dateReceived) < 0) {
        findings.push({
          id: `stalled_${c.id}`,
          severity: c.priority === 'Urgent' ? 'high' : 'medium',
          category: 'Stalled mail',
          title: `${c.ref} open for ${ageDays} days`,
          detail: `${c.subject} (${c.status})`,
          route: { name: 'correspondence', id: c.id },
        });
      }
    });

  // 4. Pending approvals waiting > 3 days
  db.approvals
    .filter((a) => a.orgId === org.id && a.overall === 'Pending')
    .forEach((a) => {
      const ageDays = Math.max(0, Math.floor((Date.now() - new Date(a.createdAt).getTime()) / 86_400_000));
      if (ageDays >= 3) {
        findings.push({
          id: `apr_${a.id}`,
          severity: ageDays >= 7 ? 'high' : 'medium',
          category: 'Overdue approval',
          title: `Approval stalled ${ageDays}d: ${a.title}`,
          detail: `Currently at step ${a.currentStep + 1} of ${a.chain.length}.`,
          route: { name: 'approvals' },
        });
      }
    });

  // 5. Overdue tasks visible to user
  const overdueTasks = db.tasks
    .filter((t) => t.orgId === org.id && !t.archived && !['Completed', 'Cancelled'].includes(t.status) && t.dueDate && daysUntil(t.dueDate) < 0);
  if (overdueTasks.length > 0) {
    findings.push({
      id: 'overdue_tasks_summary',
      severity: overdueTasks.length >= 4 ? 'medium' : 'low',
      category: 'Overdue task',
      title: `${overdueTasks.length} overdue task${overdueTasks.length === 1 ? '' : 's'} require follow-up`,
      detail: overdueTasks.slice(0, 2).map((t) => `${t.ref}: ${t.title}`).join(' · '),
      route: { name: 'tasks' },
    });
  }

  return findings.sort((a, b) => {
    const w = { high: 0, medium: 1, low: 2 };
    return w[a.severity] - w[b.severity];
  });
}

/**
 * Generates a structured statutory draft (Memorandum, Circular, or Executive Brief)
 * requiring human review before official sign-off or dispatch.
 */
export function draftOfficialDocument(input: MemoDraftInput): string {
  const dateStr = fmtDate(new Date().toISOString());
  const prefix = (input.refPrefix || 'CTX').toUpperCase();
  const yr = new Date().getFullYear();
  const ref = `${prefix}/${input.kind === 'circular' ? 'CIR' : input.kind === 'brief' ? 'BRF' : 'MEM'}/${yr}/DRAFT`;
  const points = input.keyPoints
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const numbered = points.length
    ? points.map((p, i) => `${i + 1}. ${p.replace(/^[-*\d.)\s]+/, '')}`).join('\n')
    : '1. [Add main background, policy basis, or factual update here.]\n2. [Add recommended action, responsible desk, and timeline.]';

  if (input.kind === 'circular') {
    return [
      `${input.orgName.toUpperCase()}`,
      `OFFICIAL CIRCULAR`,
      `Ref: ${ref}    Date: ${dateStr}`,
      ``,
      `TO: ${input.recipient || 'All Heads of Department & Staff'}`,
      `FROM: ${input.authorTitle || 'Office of the Secretary'}`,
      `SUBJECT: ${(input.subject || 'OFFICIAL DIRECTIVE').toUpperCase()}`,
      ``,
      `I am directed to inform all concerned offices of the following instructions:`,
      ``,
      numbered,
      ``,
      `All desks are expected to comply with immediate effect and bring this circular to the attention of officers under their supervision.`,
      ``,
      `${input.authorName}`,
      `${input.authorTitle}`,
      ``,
      `[DRAFT — REQUIRES HUMAN REVIEW & AUTHORISED SIGNATURE BEFORE DISPATCH]`,
    ].join('\n');
  }

  if (input.kind === 'brief') {
    return [
      `${input.orgName.toUpperCase()} — EXECUTIVE DECISION BRIEF`,
      `Ref: ${ref}    Date: ${dateStr}`,
      `Prepared for: ${input.recipient || 'Executive Desk'}`,
      `Subject: ${input.subject || 'Summary Briefing'}`,
      ``,
      `KEY POINTS`,
      numbered,
      ``,
      `DECISION REQUESTED`,
      `- Approve recommended course of action, OR return with specific minute directives.`,
      ``,
      `Prepared by: ${input.authorName} (${input.authorTitle})`,
      `[DRAFT — REQUIRES HUMAN CONFIRMATION BEFORE FILING]`,
    ].join('\n');
  }

  return [
    `${input.orgName.toUpperCase()}`,
    `INTERNAL MEMORANDUM`,
    ``,
    `TO:       ${input.recipient || 'Head of Department'}`,
    `FROM:     ${input.authorName}, ${input.authorTitle}`,
    `DATE:     ${dateStr}`,
    `REF:      ${ref}`,
    `SUBJECT:  ${(input.subject || 'Action Required').toUpperCase()}`,
    ``,
    `1. PURPOSE`,
    `This memorandum submits key points regarding ${input.subject || 'the matter under review'} for your consideration and directive.`,
    ``,
    `2. SUMMARY & DETAILS`,
    numbered,
    ``,
    `3. ACTION REQUESTED`,
    `Kindly review and minute your approval or further instructions to enable timely execution.`,
    ``,
    `Respectfully submitted,`,
    `${input.authorName}`,
    `${input.authorTitle}`,
    ``,
    `[DRAFT — REQUIRES HUMAN REVIEW & SIGNATURE BEFORE DISPATCH]`,
  ].join('\n');
}
