/* Identity, organisation and invitation services backed by Supabase.
   Pure async functions: no React, no local store. The store calls these and
   projects the result into the shapes the existing interface already uses.
   Authority always comes from the database (RLS and RPC checks); the role
   mapping below only decides which legacy screens to show. */
import { localeForCountry, currencySymbol } from './locale.ts';
import { sectorForOrgType, type ModuleState, type SectorConfig } from './sectors';
import type { Session } from '@supabase/supabase-js';
import { supabase, throwawayClient } from './supabase';
import type { Department, OrgType, Organisation, Role, User } from './types';

export interface Result<T = undefined> { ok: boolean; error?: string; data?: T; code?: string }

export interface OrgDraft { orgName: string; orgType: OrgType; country: string; sector?: string; language?: string }

const fail = <T = undefined>(e: unknown, fallback = 'Something went wrong. Please try again.'): Result<T> => {
  const m = (e as { message?: string } | null)?.message;
  return { ok: false, error: friendly(m) ?? fallback, code: (e as { code?: string } | null)?.code };
};

/** Turn raw backend messages into plain language. Never echo SQL or stack text. */
export function friendly(m?: string): string | undefined {
  if (!m) return undefined;
  const s = m.toLowerCase();
  if (s.includes('invalid login credentials')) return 'Incorrect email or password.';
  if (s.includes('email not confirmed')) return 'This email address has not been verified yet. Complete verification to activate the account.';
  if (s.includes('already registered') || s.includes('already been registered')) return 'An account with this email already exists. Sign in instead.';
  if (s.includes('password') && s.includes('weak')) return 'Choose a stronger password.';
  if (s.includes('rate limit') || s.includes('too many')) return 'Too many attempts. Wait a few minutes and try again.';
  if (s.includes('expired') || s.includes('invalid') && s.includes('token')) return 'That code is incorrect or has expired. Request a new one.';
  if (s.includes('not allowed')) return 'You do not have permission to do that.';
  if (s.includes('only grant permissions you hold')) return 'You can only grant access that your own role already holds.';
  if (s.includes('recipient is not an active member')) return 'That person is not an active member of this organisation.';
  if (s.includes('duration must be')) return 'Choose a duration from 1 minute to 7 days.';
  if (s.includes('already a member')) return 'This person is already a member of the organisation.';
  if (s.includes('duplicate key') && s.includes('invitations')) return 'This person already has a pending invitation.';
  if (s.includes('more authority than your own')) return 'You cannot assign a role with more authority than your own.';
  if (s.includes('seat limit')) return 'Your plan has no free staff seats left. Remove a pending invitation or upgrade the plan to add more people.';
  if (s.includes('already used its trial')) return 'This organisation has already used its trial.';
  if (s.includes('does not include this feature')) return 'This feature is not included in your current plan.';
  if (s.includes('failed to fetch') || s.includes('network')) return 'Cannot reach the secure service. Check your connection and try again.';
  if (s.includes('already matches this revision')) return 'Your workspace already matches that revision, so there is nothing to restore.';
  if (s.includes('revision not found')) return 'That revision no longer exists. Refresh the history and try again.';
  if (s.includes('specialisation is already applied')) return 'A specialisation is already applied. Restore an earlier revision in the configuration history if you want to change it.';
  if (s.includes('unknown specialisation')) return 'That specialisation is not available for this organisation.';
  if (s.includes('verify your email')) return 'Verify your email address first.';
  if (s.includes('already exists for this email')) return 'An organisation already exists for this email address. Sign in to open it.';
  if (s.includes('already used by an organisation') || s.includes('organisations_official_email_unique')) return 'Another organisation already uses that email address. Use a different one.';
  return undefined;
}

/* ── authentication ─────────────────────────────────────────────────── */

export async function signUp(input: { email: string; password: string; fullName: string; draft?: OrgDraft }): Promise<Result<{ needsVerification: boolean }>> {
  const { data, error } = await supabase().auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      emailRedirectTo: window.location.origin,
      data: { full_name: input.fullName, ...(input.draft ? { org_draft: input.draft } : {}) },
    },
  });
  if (error) return fail(error);
  /* With confirmation on, an existing address returns a user with no identities. */
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return { ok: false, error: 'An account with this email already exists. Sign in instead.', code: 'exists' };
  }
  return { ok: true, data: { needsVerification: !data.session } };
}

export async function verifyCode(email: string, token: string): Promise<Result> {
  const { error } = await supabase().auth.verifyOtp({ email, token: token.trim(), type: 'signup' });
  return error ? fail(error) : { ok: true };
}

/** Change the password of the signed-in person. The current one is checked against the server first. */
export async function changePassword(email: string, current: string, next: string): Promise<Result> {
  const probe = throwawayClient();
  const check = await probe.auth.signInWithPassword({ email, password: current });
  if (check.error) {
    return /invalid login/i.test(check.error.message) ? { ok: false, error: 'Current password is incorrect.' } : fail(check.error);
  }
  await probe.auth.signOut({ scope: 'local' });
  const { error } = await supabase().auth.updateUser({ password: next });
  if (error) return fail(error);
  await supabase().auth.signOut({ scope: 'others' });
  return { ok: true };
}

/* Password reset. The code is exchanged on a separate client that stores nothing, so the app does
   not treat the person as signed in half way through. The client is kept until the new password is
   accepted, because a code works only once. */
let recovery: { email: string; client: ReturnType<typeof throwawayClient> } | null = null;

export async function requestPasswordReset(email: string): Promise<Result> {
  recovery = null;
  const { error } = await supabase().auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
  return error ? fail(error) : { ok: true };
}

export async function completePasswordReset(email: string, token: string, next: string): Promise<Result> {
  if (!recovery || recovery.email !== email) {
    const client = throwawayClient();
    const v = await client.auth.verifyOtp({ email, token: token.trim(), type: 'recovery' });
    if (v.error) return fail(v.error, 'That code is not correct or has expired. Ask for a new one.');
    recovery = { email, client };
  }
  const { error } = await recovery.client.auth.updateUser({ password: next });
  if (error) return fail(error);
  await recovery.client.auth.signOut({ scope: 'global' });
  recovery = null;
  return { ok: true };
}

export async function resendCode(email: string): Promise<Result> {
  const { error } = await supabase().auth.resend({ type: 'signup', email, options: { emailRedirectTo: window.location.origin } });
  return error ? fail(error) : { ok: true };
}

export async function signIn(email: string, password: string): Promise<Result> {
  const { error } = await supabase().auth.signInWithPassword({ email, password });
  return error ? fail(error) : { ok: true };
}

export async function signOut(): Promise<void> {
  try { await supabase().auth.signOut(); } catch { /* local session is cleared regardless */ }
}

export const NETWORK_MESSAGE = 'Cannot reach the secure service. Check your connection and try again.';
/** True when a failed call was caused by having no connection rather than by the server refusing it. */
export const isNetworkFailure = (r: { error?: string; code?: string }) => (typeof navigator !== 'undefined' && navigator.onLine === false) || (!r.code && r.error === NETWORK_MESSAGE);

/** At start-up: the live session, or, when there is no connection to refresh it, the person the device still remembers.
 *  The remembered person only opens the sealed on-device snapshot. Nothing is sent to the server on their behalf until
 *  the session has been refreshed, so a revoked or expired session cannot do anything once the device is back online. */
export async function bootSession(): Promise<{ session: Session | null; remembered?: { id: string; email: string } }> {
  const known = typeof navigator !== 'undefined' && navigator.onLine === false;
  /* Refreshing an expired session retries for a long time when there is no network, so it is given a few seconds to answer. */
  const got = known ? null : await Promise.race([
    supabase().auth.getSession().then((r) => ({ session: r.data.session, msg: r.error?.message ?? '' })),
    new Promise<{ session: null; msg: string }>((res) => setTimeout(() => res({ session: null, msg: 'timed out' }), 6000)),
  ]);
  if (got?.session) return { session: got.session };
  if (!known && !/fetch|network|timed out/i.test(got?.msg ?? '')) return { session: null };
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? '';
      if (!/^sb-.*-auth-token$/.test(k)) continue;
      const u = (JSON.parse(localStorage.getItem(k) ?? 'null') as { user?: { id?: string; email?: string } } | null)?.user;
      if (u?.id) return { session: null, remembered: { id: u.id, email: (u.email ?? '').toLowerCase() } };
    }
  } catch { /* storage unavailable */ }
  return { session: null };
}

export async function currentSession(): Promise<Session | null> {
  const { data } = await supabase().auth.getSession();
  return data.session;
}

/* ── workspace ──────────────────────────────────────────────────────── */

export interface PendingInvitation { invitation_id: string; org_name: string; role_name: string; title: string | null; expires_at: string }

export async function myPendingInvitations(): Promise<Result<PendingInvitation[]>> {
  const { data, error } = await supabase().rpc('my_pending_invitations');
  return error ? fail(error) : { ok: true, data: (data ?? []) as PendingInvitation[] };
}

export async function acceptInvitations(): Promise<Result<number>> {
  const { data, error } = await supabase().rpc('accept_invitations');
  return error ? fail(error) : { ok: true, data: Number(data ?? 0) };
}

export async function createOrganisation(d: OrgDraft & { timezone?: string; currency?: string; language?: string }): Promise<Result<string>> {
  const { data, error } = await supabase().rpc('create_organisation', {
    p_name: d.orgName,
    p_type: d.orgType,
    p_timezone: d.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC',
    p_country: d.country,
    p_sector: d.sector ?? sectorForOrgType(d.orgType),
    p_subsector: d.orgType,
    p_language: d.language ?? localeForCountry(d.country).language,
    p_currency: d.currency ?? localeForCountry(d.country).currency,
  });
  return error ? fail(error) : { ok: true, data: String(data) };
}

export async function inviteStaff(org: string, email: string, roleKey: string, title?: string, department?: string): Promise<Result<string>> {
  const { data, error } = await supabase().rpc('invite_staff', {
    p_org: org, p_email: email, p_role_key: roleKey, p_department: department ?? null, p_title: title ?? null,
  });
  return error ? fail(error) : { ok: true, data: String(data) };
}

export async function createDepartments(org: string, deps: { name: string; code: string }[]): Promise<Result<Department[]>> {
  if (!deps.length) return { ok: true, data: [] };
  const { data, error } = await supabase().from('departments')
    .insert(deps.map((d) => ({ org_id: org, name: d.name.trim(), code: d.code.trim().toUpperCase() })))
    .select('id,name,code');
  if (error) return fail(error);
  return { ok: true, data: (data ?? []).map((r) => ({ id: r.id as string, orgId: org, name: r.name as string, code: (r.code as string) ?? '', description: '' })) };
}

/* Database role key to the closest legacy role. Presentation only. */
export function legacyRole(key: string | undefined): Role {
  switch (key) {
    case 'owner': case 'admin': return 'Organisation Admin';
    case 'executive': return 'Executive';
    case 'secretary': return 'Secretary';
    case 'registry': return 'Records Officer';
    case 'auditor': return 'Viewer';
    default: return 'Staff';
  }
}

const PALETTE = ['#146355', '#9C6B1E', '#3E5C76', '#A8402C', '#2E7D4F'];
const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '??';

export interface Workspace { org: Organisation; me: User; staff: User[]; departments: Department[]; roleKey: string }

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/* The organisation a person last worked in is a per-device convenience only. It is never trusted:
   loadWorkspace picks from the caller's own active memberships, so a stale or forged id falls back safely. */
const orgKey = (userId: string) => `cortexa.org.${userId}`;
export function rememberedOrg(userId: string): string | undefined {
  try { return localStorage.getItem(orgKey(userId)) ?? undefined; } catch { return undefined; }
}
export function rememberOrg(userId: string, orgId: string): void {
  try { localStorage.setItem(orgKey(userId), orgId); } catch { /* storage unavailable */ }
}

export interface OrgChoice { id: string; name: string; roleName: string }

/** Every active organisation the caller belongs to (row-level security limits this to their own memberships). */
export async function listMyOrganisations(userId: string): Promise<Result<OrgChoice[]>> {
  const { data, error } = await supabase().from('memberships')
    .select('org_id,roles(name),organisations(id,name,status)')
    .eq('user_id', userId).eq('status', 'active').order('created_at', { ascending: true });
  if (error) return fail(error);
  const out = ((data ?? []) as unknown as Row[])
    .filter((r) => r.organisations?.status === 'active')
    .map((r) => ({ id: r.org_id as string, name: r.organisations.name as string, roleName: (r.roles?.name as string) ?? 'Staff' }));
  return { ok: true, data: out };
}

/** Load the caller's workspace: the preferred organisation if they still belong to it, otherwise the first active one. Returns null when they belong to none. */
export async function loadWorkspace(userId: string, email: string, preferredOrg?: string): Promise<Result<Workspace | null>> {
  const sb = supabase();
  const mem = await sb.from('memberships')
    .select('org_id,title,department_id,status,roles(key,name),organisations(id,name,org_type,country,currency,language,timezone,created_at,status,address,official_email,phone,logo_initials,ref_prefix)')
    .eq('user_id', userId).eq('status', 'active').order('created_at', { ascending: true });
  if (mem.error) return fail(mem.error);
  const rows = (mem.data ?? []) as unknown as Row[];
  const want = preferredOrg ?? rememberedOrg(userId);
  const mine = rows.find((r) => r.org_id === want && r.organisations?.status === 'active') ?? rows.find((r) => r.organisations?.status === 'active') ?? null;
  if (!mine) return { ok: true, data: null };
  const o = mine.organisations as Row;
  const orgId = o.id as string;
  rememberOrg(userId, orgId);

  const [staffQ, depQ, profQ, cfgQ, modQ] = await Promise.all([
    sb.from('memberships').select('user_id,title,department_id,status,roles(key,name),profiles(full_name,email)').eq('org_id', orgId).eq('status', 'active'),
    sb.from('departments').select('id,name,code').eq('org_id', orgId).eq('active', true).order('name'),
    sb.from('profiles').select('full_name,email,phone,country,avatar').eq('id', userId).maybeSingle(),
    sb.from('org_config').select('sector_key,template_version,config').eq('org_id', orgId).maybeSingle(),
    sb.rpc('my_modules', { p_org: orgId }),
  ]);
  if (staffQ.error) return fail(staffQ.error);
  if (depQ.error) return fail(depQ.error);

  const ccy = (o.currency as string) || 'USD';
  const org: Organisation = {
    id: orgId, name: o.name, type: (o.org_type as OrgType) ?? 'Other / Not listed',
    logoInitials: (o.logo_initials as string) || String(o.name).slice(0, 2).toUpperCase(), address: (o.address as string) ?? '', email: (o.official_email as string) || email, phone: (o.phone as string) ?? '',
    country: o.country ?? undefined,
    refPrefix: (o.ref_prefix as string) || String(o.name).slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'X'),
    approvalChain: ['Department Head', 'Executive', 'Organisation Admin'],
    notificationPrefs: ['Meetings', 'Tasks', 'Approvals', 'Correspondence', 'Deadlines', 'System']
      .map((category) => ({ category, inApp: true, email: category !== 'Correspondence' && category !== 'System', browser: false })),
    setupComplete: (depQ.data ?? []).length > 0,
    currency: { code: ccy, symbol: currencySymbol(ccy) }, language: (o.language as string) || 'en',
    brand: { primary: '#146355', secondary: '#9C6B1E' },
    flags: { finance: true, assets: true, announcements: true, deadlines: true, ai: true, hr: false, procurement: true, projects: false, board: false },
    aiSeats: 0, pettyCashOpening: 0, budgetAlertPct: [70, 80, 90, 100],
    createdAt: o.created_at,
  };
  // Sector configuration and module states are server-authoritative. If they cannot be read the app
  // falls back to the bundled sector (display only) and shows every built module rather than hiding work.
  const cfg = cfgQ.data as { sector_key: string | null; config: SectorConfig } | null;
  if (cfg?.sector_key) { org.sector = cfg.sector_key; org.sectorConfig = cfg.config; }
  if (!modQ.error && Array.isArray(modQ.data)) {
    org.modules = Object.fromEntries((modQ.data as { module_key: string; state: ModuleState }[]).map((m) => [m.module_key, m.state]));
    const on = (k: string) => org.modules?.[k] === 'active';
    org.flags = { ...org.flags, finance: on('finance'), assets: on('assets'), announcements: on('announcements'), deadlines: on('deadlines'), procurement: on('procurement'), projects: on('projects'), hr: on('hr_admin') };
  }

  const mk = (r: Row, i: number): User => {
    const p = (r.profiles ?? {}) as Row;
    const name = (p.full_name as string) || String(p.email ?? '').split('@')[0] || 'Member';
    return {
      id: r.user_id, orgId, name, email: p.email ?? '', title: r.title ?? (r.roles?.name as string) ?? 'Staff',
      role: legacyRole(r.roles?.key), departmentId: r.department_id ?? undefined, active: true,
      initials: initialsOf(name), color: PALETTE[i % PALETTE.length], emailVerified: true, aiEnabled: false,
    };
  };
  const staff = ((staffQ.data ?? []) as unknown as Row[]).map(mk);
  const meRow = staff.find((u) => u.id === userId);
  const prof = (profQ.data ?? {}) as Row;
  const me0: User = meRow ?? mk({ user_id: userId, profiles: { full_name: prof.full_name, email }, roles: mine.roles, title: mine.title, department_id: mine.department_id }, 0);
  const me: User = { ...me0, phone: (prof.phone as string) || undefined, country: (prof.country as string) || undefined, photo: (prof.avatar as string) || undefined };
  return {
    ok: true,
    data: { org, me, staff: staff.length ? staff.map((x) => (x.id === me.id ? me : x)) : [me], departments: (depQ.data ?? []).map((d) => ({ id: d.id as string, orgId, name: d.name as string, code: (d.code as string) ?? '', description: '' })), roleKey: mine.roles?.key as string },
  };
}

/** After a verified sign-in: accept invitations, otherwise create the organisation drafted at sign-up. */
export async function bootstrap(userId: string, email: string, draft?: OrgDraft): Promise<Result<Workspace | null>> {
  const acc = await acceptInvitations();
  if (!acc.ok && acc.code !== '42501') return { ok: false, error: acc.error, code: acc.code };
  let ws = await loadWorkspace(userId, email);
  if (ws.ok && !ws.data && draft?.orgName) {
    const made = await createOrganisation(draft);
    if (!made.ok) return { ok: false, error: made.error, code: made.code };
    ws = await loadWorkspace(userId, email, made.data);
  }
  return ws;
}

/* ── member administration (server-authoritative) ─────────────────────── */

export async function setMemberStatus(org: string, user: string, status: 'active' | 'suspended' | 'removed', reason?: string): Promise<Result> {
  const { error } = await supabase().rpc('set_member_status', { p_org: org, p_user: user, p_status: status, p_reason: reason ?? null });
  return error ? fail(error) : { ok: true };
}

export async function changeMemberRole(org: string, user: string, roleKey: string): Promise<Result> {
  const { error } = await supabase().rpc('change_member_role', { p_org: org, p_user: user, p_role_key: roleKey });
  return error ? fail(error) : { ok: true };
}

export interface InvitationRow { id: string; email: string; title: string | null; status: string; expires_at: string; emailed_at: string | null; email_error: string | null; roles: { name: string } | null }

export async function listInvitations(org: string): Promise<Result<InvitationRow[]>> {
  const { data, error } = await supabase().from('invitations')
    .select('id,email,title,status,expires_at,emailed_at,email_error,roles(name)').eq('org_id', org).eq('status', 'pending').order('created_at', { ascending: false });
  return error ? fail(error) : { ok: true, data: (data ?? []) as unknown as InvitationRow[] };
}

export async function revokeInvitation(id: string): Promise<Result> {
  const { error } = await supabase().rpc('revoke_invitation', { p_invitation: id });
  return error ? fail(error) : { ok: true };
}

/** Role label to database role key. Viewer has no safe equivalent yet, so it is refused rather than over-granted. */
export const ROLE_KEY: Partial<Record<Role, string>> = {
  'Organisation Admin': 'admin', Executive: 'executive', Secretary: 'secretary', 'Records Officer': 'registry',
  'Department Head': 'staff', Staff: 'staff',
};

/* ── emailed invitation links ─────────────────────────────────────────── */

export interface InvitationPreview { org_name: string; role_name: string; email: string; status: string; expired: boolean }

/** Public lookup for the /join page. Holding the token proves the email was received. */
export async function invitationPreview(token: string): Promise<Result<InvitationPreview | null>> {
  const { data, error } = await supabase().rpc('invitation_preview', { p_token: token });
  if (error) return fail(error);
  const row = (data as InvitationPreview[] | null)?.[0] ?? null;
  return { ok: true, data: row };
}

export interface SendResult { invitation_id: string; emailed: boolean; reason?: string }

async function callSend(body: Record<string, unknown>): Promise<Result<SendResult>> {
  const { data, error } = await supabase().functions.invoke('send-invitation', { body });
  if (error) {
    let msg: string | undefined;
    try { msg = ((await (error as { context?: Response }).context?.json?.()) as { error?: string } | undefined)?.error; } catch { /* body not JSON */ }
    return { ok: false, error: msg ?? friendly((error as { message?: string }).message) ?? 'The invitation service is not reachable. Try again shortly.' };
  }
  return { ok: true, data: data as SendResult };
}

/** Records the invitation as the calling administrator and emails the link when delivery is configured. */
export const sendInvitation = (org: string, email: string, roleKey: string, title?: string, department?: string) =>
  callSend({ org, email, role_key: roleKey, title: title ?? null, department: department ?? null });

/** Issues a fresh link (the previous one stops working) and emails it again. */
export const resendInvitation = (invitationId: string) => callSend({ invitation_id: invitationId });

/** Issues a fresh single-use link for an administrator to hand over personally (WhatsApp, in person). Only the hash is stored.
    The previous link, emailed or copied, stops working. The database checks the administrator's permission and audits it. */
export async function issueInvitationLink(invitationId: string): Promise<Result<{ link: string }>> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hash = [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const { error } = await supabase().rpc('set_invitation_token', { p_invitation: invitationId, p_token_hash: hash });
  if (error) return fail(error);
  return { ok: true, data: { link: `${window.location.origin}/join?t=${token}` } };
}

/* ── workspace settings, plan and billing (Stage 1C gap fixes) ─────────────
   Thin wrappers over the server functions. Authority is always decided by
   the database; the interface only decides what to show. */

export interface ModuleRow { key: string; name: string; pillar: string; isCore: boolean; state: ModuleState }
export interface EntitlementRow { key: string; kind: string; enabled: boolean; limit: number | null; used: number | null }
export interface SubscriptionRow { plan: string; planName: string; status: string; trialEndsAt?: string; trialUsed: boolean; periodEnd?: string }
export interface BillingProfileRow { email: string; contact: string; legalName: string; taxId: string }
export interface UpgradeStatus { sector: string; current: number; latest: number; available: boolean; additions: string[] }

const str = (v: unknown) => (v == null ? '' : String(v));

export async function listModules(orgId: string): Promise<Result<ModuleRow[]>> {
  const { data, error } = await supabase().rpc('my_modules', { p_org: orgId });
  if (error) return fail(error);
  return { ok: true, data: ((data ?? []) as Row[]).map((r) => ({ key: str(r.module_key), name: str(r.name), pillar: str(r.pillar), isCore: !!r.is_core, state: r.state as ModuleState })) };
}

export async function setOrgModule(orgId: string, module: string, enabled: boolean): Promise<Result> {
  const { error } = await supabase().rpc('set_org_module', { p_org: orgId, p_module: module, p_enabled: enabled });
  return error ? fail(error) : { ok: true };
}

export async function updateOrgConfig(orgId: string, section: string, value: unknown): Promise<Result> {
  const { error } = await supabase().rpc('update_org_config', { p_org: orgId, p_section: section, p_value: value });
  return error ? fail(error) : { ok: true };
}

export async function chooseSector(orgId: string, sector: string): Promise<Result> {
  const { error } = await supabase().rpc('choose_sector', { p_org: orgId, p_sector: sector });
  return error ? fail(error) : { ok: true };
}

export async function templateUpgradeStatus(orgId: string): Promise<Result<UpgradeStatus | null>> {
  const { data, error } = await supabase().rpc('template_upgrade_status', { p_org: orgId });
  if (error) return fail(error);
  const r = ((data ?? []) as Row[])[0];
  if (!r) return { ok: true, data: null };
  return { ok: true, data: { sector: str(r.sector_key), current: Number(r.current_version), latest: Number(r.latest_version), available: !!r.upgrade_available, additions: (r.additions as string[] | null) ?? [] } };
}

export async function applyTemplateUpgrade(orgId: string): Promise<Result<string[]>> {
  const { data, error } = await supabase().rpc('apply_template_upgrade', { p_org: orgId });
  return error ? fail(error) : { ok: true, data: (data as string[] | null) ?? [] };
}

export interface ConfigRevision { revision: number; templateVersion: number | null; reason: string; sections: string[]; actor: string; at: string; current: boolean }
export interface ConfigDiffRow { section: string; change: 'added' | 'removed' | 'changed'; added: string[]; removed: string[] }

export async function configRevisions(orgId: string): Promise<Result<ConfigRevision[]>> {
  const { data, error } = await supabase().rpc('config_revisions', { p_org: orgId });
  if (error) return fail(error);
  return { ok: true, data: ((data ?? []) as Row[]).map((r) => ({
    revision: Number(r.revision), templateVersion: r.template_version == null ? null : Number(r.template_version), reason: str(r.reason),
    sections: (r.sections as string[] | null) ?? [], actor: str(r.actor_name), at: str(r.created_at), current: !!r.is_current })) };
}

export async function configRevisionDiff(orgId: string, revision: number): Promise<Result<ConfigDiffRow[]>> {
  const { data, error } = await supabase().rpc('config_revision_diff', { p_org: orgId, p_revision: revision });
  if (error) return fail(error);
  return { ok: true, data: ((data ?? []) as Row[]).map((r) => ({ section: str(r.section), change: str(r.change) as ConfigDiffRow['change'], added: (r.added as string[] | null) ?? [], removed: (r.removed as string[] | null) ?? [] })) };
}

export async function rollbackOrgConfig(orgId: string, revision: number): Promise<Result<number>> {
  const { data, error } = await supabase().rpc('rollback_org_config', { p_org: orgId, p_revision: revision });
  return error ? fail(error) : { ok: true, data: Number(data) };
}

export interface SubsectorOverlay { key: string; label: string; description: string; version: number; applied: boolean }

export async function subsectorOverlays(orgId: string): Promise<Result<SubsectorOverlay[]>> {
  const { data, error } = await supabase().rpc('list_subsector_overlays', { p_org: orgId });
  if (error) return fail(error);
  return { ok: true, data: ((data ?? []) as Row[]).map((r) => ({ key: str(r.subsector_key), label: str(r.label), description: str(r.description), version: Number(r.version), applied: !!r.applied })) };
}

export async function previewSubsectorOverlay(orgId: string, key: string): Promise<Result<string[]>> {
  const { data, error } = await supabase().rpc('preview_subsector_overlay', { p_org: orgId, p_subsector: key });
  return error ? fail(error) : { ok: true, data: (data as string[] | null) ?? [] };
}

export async function applySubsectorOverlay(orgId: string, key: string): Promise<Result<string[]>> {
  const { data, error } = await supabase().rpc('apply_subsector_overlay', { p_org: orgId, p_subsector: key });
  return error ? fail(error) : { ok: true, data: (data as string[] | null) ?? [] };
}

export async function myEntitlements(orgId: string): Promise<Result<EntitlementRow[]>> {
  const { data, error } = await supabase().rpc('my_entitlements', { p_org: orgId });
  if (error) return fail(error);
  return { ok: true, data: ((data ?? []) as Row[]).map((r) => ({ key: str(r.feature_key), kind: str(r.kind), enabled: !!r.enabled, limit: r.limit_value == null ? null : Number(r.limit_value), used: r.used == null ? null : Number(r.used) })) };
}

export async function getSubscription(orgId: string): Promise<Result<SubscriptionRow | null>> {
  const { data, error } = await supabase().from('subscriptions').select('plan_key,status,trial_started_at,trial_ends_at,current_period_end').eq('org_id', orgId).maybeSingle();
  if (error) return fail(error);
  if (!data) return { ok: true, data: null };
  const plan = await supabase().from('plans').select('name').eq('key', data.plan_key).maybeSingle();
  return { ok: true, data: { plan: data.plan_key, planName: plan.data?.name ?? data.plan_key, status: data.status, trialEndsAt: data.trial_ends_at ?? undefined, trialUsed: !!data.trial_started_at, periodEnd: data.current_period_end ?? undefined } };
}

/** Only people with billing.view can read this; everyone else gets null, which the screen treats as "not shown". */
export async function getBillingProfile(orgId: string): Promise<Result<BillingProfileRow | null>> {
  const { data, error } = await supabase().from('billing_profiles').select('billing_email,billing_contact,legal_name,tax_id').eq('org_id', orgId).maybeSingle();
  if (error) return fail(error);
  if (!data) return { ok: true, data: null };
  return { ok: true, data: { email: data.billing_email, contact: str(data.billing_contact), legalName: str(data.legal_name), taxId: str(data.tax_id) } };
}

export async function updateBillingProfile(orgId: string, p: BillingProfileRow): Promise<Result> {
  const { error } = await supabase().rpc('update_billing_profile', { p_org: orgId, p_billing_email: p.email, p_billing_contact: p.contact, p_legal_name: p.legalName, p_tax_id: p.taxId });
  return error ? fail(error) : { ok: true };
}

export async function startTrial(orgId: string, plan = 'professional'): Promise<Result<string>> {
  const { data, error } = await supabase().rpc('start_trial', { p_org: orgId, p_plan: plan });
  return error ? fail(error) : { ok: true, data: str(data) };
}

export interface OrgProfilePatch { name: string; address: string; email: string; phone: string; logoInitials: string; refPrefix: string }
export async function updateOrgProfile(orgId: string, p: OrgProfilePatch): Promise<Result> {
  const { error } = await supabase().rpc('update_org_profile', { p_org: orgId, p_name: p.name, p_address: p.address, p_email: p.email, p_phone: p.phone, p_logo_initials: p.logoInitials, p_ref_prefix: p.refPrefix });
  return error ? fail(error) : { ok: true };
}

/* ── my own profile and personal settings ───────────────────────────── */

export interface MyProfile { name: string; email: string; phone: string | null; country: string | null; avatar: string | null; preferences: { lock_minutes?: number; lock_background?: string } }

export async function myProfile(): Promise<Result<MyProfile>> {
  const { data, error } = await supabase().rpc('my_profile');
  return error ? fail(error) : { ok: true, data: data as MyProfile };
}

/** Null leaves a field alone, an empty string clears it, and avatar 'remove' clears the photo. */
export async function saveMyProfile(p: { name?: string; phone?: string; country?: string; avatar?: string }): Promise<Result> {
  const { error } = await supabase().rpc('update_my_profile', { p_name: p.name ?? null, p_phone: p.phone ?? null, p_country: p.country ?? null, p_avatar: p.avatar ?? null });
  return error ? fail(error) : { ok: true };
}

export async function saveMyPreferences(prefs: { lock_minutes?: number; lock_background?: string }): Promise<Result> {
  const { error } = await supabase().rpc('update_my_preferences', { p_prefs: prefs });
  return error ? fail(error) : { ok: true };
}
/* ── temporary access grants ─────────────────────────────────────────── */

export interface AccessGrant { id: string; userId: string; permission: string; purpose: string; issuedBy: string; startsAt: string; expiresAt: string; singleUse: boolean; usedAt: string | null; revokedAt: string | null }
export interface PermissionInfo { key: string; description: string; sensitive: boolean }

/** Grants the caller may see: all in the organisation for someone who can issue access, otherwise only their own. */
export async function listAccessGrants(orgId: string): Promise<Result<AccessGrant[]>> {
  const { data, error } = await supabase().from('access_grants')
    .select('id,user_id,permission,purpose,issued_by,starts_at,expires_at,single_use,used_at,revoked_at').eq('org_id', orgId).order('created_at', { ascending: false }).limit(200);
  if (error) return fail(error);
  return { ok: true, data: ((data ?? []) as Row[]).map((r) => ({ id: r.id, userId: r.user_id, permission: r.permission, purpose: r.purpose, issuedBy: r.issued_by, startsAt: r.starts_at, expiresAt: r.expires_at, singleUse: !!r.single_use, usedAt: r.used_at ?? null, revokedAt: r.revoked_at ?? null })) };
}

export async function listPermissions(): Promise<Result<PermissionInfo[]>> {
  const { data, error } = await supabase().from('permissions').select('key,description,sensitive').order('key');
  return error ? fail(error) : { ok: true, data: (data ?? []) as PermissionInfo[] };
}

export async function issueAccessGrant(orgId: string, userId: string, permission: string, minutes: number, purpose: string, singleUse: boolean): Promise<Result<string>> {
  const { data, error } = await supabase().rpc('issue_access_grant', { p_org: orgId, p_user: userId, p_permission: permission, p_minutes: minutes, p_purpose: purpose, p_desk: null, p_single_use: singleUse });
  return error ? fail(error) : { ok: true, data: data as string };
}

export async function revokeAccessGrant(grantId: string): Promise<Result> {
  const { error } = await supabase().rpc('revoke_access_grant', { p_grant: grantId });
  return error ? fail(error) : { ok: true };
}

export const grantIsLive = (g: AccessGrant, at = Date.now()) => !g.revokedAt && Date.parse(g.startsAt) <= at && at < Date.parse(g.expiresAt) && !(g.singleUse && g.usedAt);

/* ── issued documents, letterhead and language (server register) ───────── */
export interface Letterhead { bank_lines: string[]; tax_label: string; tax_rate: number; tax_inclusive: boolean; tax_id: string | null; terms: string | null; notes: string | null; signer_name: string | null; signer_title: string | null; accent: string | null; template_id: string | null }
export interface IssuedRow { id: string; kind: string; number: string; template_id: string; language: string; issue_date: string; client_name: string; currency_code: string; total_minor: number; snapshot: Record<string, unknown>; status: 'issued' | 'void'; void_reason: string | null; pdf_sha256: string | null; issued_at: string }

export async function loadLetterhead(orgId: string): Promise<Result<Letterhead | null>> {
  const { data, error } = await supabase().from('org_letterhead').select('bank_lines,tax_label,tax_rate,tax_inclusive,tax_id,terms,notes,signer_name,signer_title,accent,template_id').eq('org_id', orgId).maybeSingle();
  return error ? fail(error) : { ok: true, data: (data as Letterhead | null) ?? null };
}
export async function saveLetterhead(orgId: string, d: Letterhead): Promise<Result> {
  const { error } = await supabase().rpc('save_letterhead', { p_org: orgId, p_data: d });
  return error ? fail(error) : { ok: true };
}
export async function listIssued(orgId: string, limit = 50): Promise<Result<IssuedRow[]>> {
  const { data, error } = await supabase().from('issued_documents').select('id,kind,number,template_id,language,issue_date,client_name,currency_code,total_minor,snapshot,status,void_reason,pdf_sha256,issued_at').eq('org_id', orgId).order('issued_at', { ascending: false }).limit(limit);
  return error ? fail(error) : { ok: true, data: (data ?? []) as IssuedRow[] };
}
export async function issueDocument(p: { orgId: string; kind: string; template: string; language: string; issueDate: string; client: string; currency: string; totalMinor: number; snapshot: unknown }): Promise<Result<{ id: string; number: string }>> {
  const { data, error } = await supabase().rpc('issue_document', { p_org: p.orgId, p_kind: p.kind, p_template: p.template, p_language: p.language, p_issue_date: p.issueDate, p_client_name: p.client, p_currency: p.currency, p_total_minor: p.totalMinor, p_snapshot: p.snapshot });
  const row = Array.isArray(data) ? data[0] : data;
  return error || !row ? fail(error ?? { message: 'The number could not be issued.' }) : { ok: true, data: { id: String(row.id), number: String(row.number) } };
}
export async function recordIssuedPdf(id: string, sha256: string, documentId?: string): Promise<Result> {
  const { error } = await supabase().rpc('record_issued_pdf', { p_id: id, p_sha256: sha256, p_document_id: documentId ?? null });
  return error ? fail(error) : { ok: true };
}
export async function voidIssued(id: string, reason: string): Promise<Result> {
  const { error } = await supabase().rpc('void_issued_document', { p_id: id, p_reason: reason });
  return error ? fail(error) : { ok: true };
}
export async function setOrgLanguage(orgId: string, language: string): Promise<Result> {
  const { error } = await supabase().rpc('set_org_language', { p_org: orgId, p_language: language });
  return error ? fail(error) : { ok: true };
}

/* ---------- Stage 11C: document branding, personal signature, electronic signature stamp, emailing ---------- */
export interface DocBranding { watermark_style: 'none' | 'logo' | 'monogram' | 'text' | 'tile'; watermark_text: string | null; watermark_opacity: number; footer_note: string | null; default_templates: Record<string, string> }
export async function loadDocBranding(orgId: string): Promise<Result<DocBranding | null>> {
  const { data, error } = await supabase().from('org_doc_branding').select('watermark_style,watermark_text,watermark_opacity,footer_note,default_templates').eq('org_id', orgId).maybeSingle();
  return error ? fail(error) : { ok: true, data: (data as DocBranding | null) ?? null };
}
export async function saveDocBranding(orgId: string, d: DocBranding): Promise<Result> {
  const { error } = await supabase().rpc('save_doc_branding', { p_org: orgId, p_data: d });
  return error ? fail(error) : { ok: true };
}
export async function loadMySignature(): Promise<Result<string | null>> {
  const { data, error } = await supabase().from('user_signatures').select('image').maybeSingle();
  return error ? fail(error) : { ok: true, data: (data as { image: string } | null)?.image ?? null };
}
export async function saveMySignature(image: string | null): Promise<Result> {
  const { error } = await supabase().rpc('save_my_signature', { p_image: image });
  return error ? fail(error) : { ok: true };
}
export async function recordEsignature(issuedId: string, fingerprint: string): Promise<Result<string>> {
  const { data, error } = await supabase().rpc('record_esignature', { p_id: issuedId, p_fingerprint: fingerprint });
  return error ? fail(error) : { ok: true, data: String(data) };
}
/** Sends an issued PDF to a client. The Edge Function asks the database whether the caller may, then sends through the organisation's mail setup. */
export async function emailIssuedDocument(p: { issuedId: string; to: string; subject: string; message: string; filename: string; pdfBase64: string }): Promise<Result> {
  const { data, error } = await supabase().functions.invoke('send-issued-document', { body: p });
  if (error) { let msg: string | undefined; try { msg = ((await (error as { context?: Response }).context?.json?.()) as { error?: string } | undefined)?.error; } catch { /* not JSON */ } return { ok: false, error: msg ?? friendly((error as { message?: string }).message) ?? 'The email service is not reachable.' }; }
  const d = data as { ok?: boolean; error?: string } | null;
  return d?.ok ? { ok: true } : { ok: false, error: d?.error ?? 'The email could not be sent.' };
}
