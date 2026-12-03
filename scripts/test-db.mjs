// Runs the Supabase migrations in an in-process Postgres (PGlite) and checks
// tenant isolation, permissions, escalation limits, grants and audit rules.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';

const db = new PGlite();
let pass = 0, fail = 0;
const ok = (c, name) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${name}`); };

await db.exec(readFileSync('supabase/tests/prelude.sql', 'utf8'));
for (const f of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));

const as = async (uid) => {
  await db.exec('reset role');
  if (uid) { await db.exec(`select set_config('request.jwt.claim.sub','${uid}',false)`); await db.exec('set role authenticated'); }
  else { await db.exec(`select set_config('request.jwt.claim.sub','',false)`); await db.exec('set role anon'); }
};
const q = async (sql, params) => (await db.query(sql, params)).rows;
const fails = async (sql, params) => { try { await db.query(sql, params); return null; } catch (e) { return e.message; } };

const mk = async (email, verified = true) => (await db.query(
  `insert into auth.users (email, email_confirmed_at, raw_user_meta_data) values ($1, ${verified ? 'now()' : 'null'}, '{}') returning id`, [email])).rows[0].id;

await db.exec('reset role');
const [ada, ben, cy, dee, eve] = [await mk('ada@alpha.org'), await mk('ben@alpha.org'), await mk('cy@beta.org'), await mk('dee@alpha.org'), await mk('eve@alpha.org', false)];

// --- organisations
await as(ada); const alpha = (await q(`select public.create_organisation('Alpha Foundation','ngo','Africa/Lagos') id`))[0].id;
await as(cy);  const beta  = (await q(`select public.create_organisation('Beta Trading','business') id`))[0].id;
ok(!!alpha && !!beta, 'organisations created by signed-in users');
await as(ada);
ok((await q(`select count(*)::int n from public.roles where org_id=$1`, [alpha]))[0].n === 10, 'ten role templates seeded');

// --- isolation
await as(ada);
ok((await q(`select id from public.organisations`)).length === 1, 'ada sees only her own organisation');
ok((await q(`select id from public.roles where org_id=$1`, [beta])).length === 0, 'ada cannot read beta roles');
await as(cy);
ok((await q(`select id from public.memberships where org_id=$1`, [alpha])).length === 0, 'cy cannot read alpha memberships');
ok((await q(`select * from public.audit_log`)).every(r => r.org_id === beta), 'cy only sees beta audit entries');
await as(null);
ok((await fails(`select * from public.organisations`)) !== null, 'anon cannot read organisations');
ok((await fails(`select public.create_organisation('X Org')`)) !== null, 'anon cannot create organisation');

// --- invitations and acceptance
await as(ada);
const inv = (await q(`select public.invite_staff($1,'ben@alpha.org','secretary',null,'PA to the Director') id`, [alpha]))[0].id;
ok(!!inv, 'owner invites staff');
ok((await fails(`select public.invite_staff($1,'ben@alpha.org','staff')`, [alpha])) !== null, 'duplicate pending invitation rejected');
await as(ben);
ok((await q(`select count(*)::int n from public.organisations`))[0].n === 0, 'invitee sees nothing before accepting');
ok((await q(`select public.accept_invitations() n`))[0].n === 1, 'invitee accepts after verified email');
ok((await q(`select count(*)::int n from public.organisations`))[0].n === 1, 'member now sees organisation');
await as(eve); await db.exec('reset role');
await q(`insert into public.invitations (org_id,email,role_id,invited_by) select $1,'eve@alpha.org',id,$2 from public.roles where org_id=$1 and key='staff'`, [alpha, ada]);
await as(eve);
ok((await fails(`select public.accept_invitations()`)) !== null, 'unverified email cannot accept an invitation');

// --- permissions and escalation
await as(ben);
ok((await fails(`select public.invite_staff($1,'dee@alpha.org','staff')`, [alpha])) !== null, 'secretary cannot invite (no users.manage)');
ok((await fails(`update public.memberships set role_id=(select id from public.roles where org_id=$1 and key='owner') where user_id=$2`, [alpha, ben])) !== null,
   'member cannot self-promote by direct update (no table privilege)');
await as(ada);
await q(`select public.change_member_role($1,$2,'admin')`, [alpha, ben]);
await as(ben);
ok((await fails(`select public.invite_staff($1,'dee@alpha.org','owner')`, [alpha])) !== null, 'admin cannot invite an owner (escalation blocked)');
ok((await fails(`select public.invite_staff($1,'dee@alpha.org','executive')`, [alpha])) !== null, 'admin cannot assign executive powers they lack');
ok((await q(`select public.invite_staff($1,'dee@alpha.org','staff') id`, [alpha])).length === 1, 'admin can invite ordinary staff');
ok((await fails(`select public.set_member_status($1,$2,'suspended')`, [alpha, ada])) !== null, 'admin cannot suspend the owner');
ok((await fails(`select public.change_member_role($1,$2,'staff')`, [alpha, ada])) !== null, 'admin cannot demote the owner');

// --- last owner
await as(ada);
ok((await fails(`update public.memberships set status='suspended' where user_id=$1`, [ada])) !== null, 'last active owner cannot be suspended');
ok((await fails(`delete from public.memberships where user_id=$1`, [ada])) !== null, 'direct delete of a membership is not permitted');

// --- custom role edits
await db.exec('reset role');
await q(`insert into public.roles (org_id,key,name) values ($1,'desk_clerk','Desk Clerk')`, [alpha]);
await as(ben);
const clerk = (await q(`select id from public.roles where org_id=$1 and key='desk_clerk'`, [alpha]))[0].id;
await q(`insert into public.role_permissions (role_id,permission) values ($1,'documents.view')`, [clerk]);
ok(true, 'admin can give a custom role a permission they hold');
ok((await fails(`insert into public.role_permissions (role_id,permission) values ($1,'documents.sign')`, [clerk])) !== null, 'admin cannot grant a permission they do not hold');
const sysRole = (await q(`select id from public.roles where org_id=$1 and key='staff'`, [alpha]))[0].id;
ok((await fails(`insert into public.role_permissions (role_id,permission) values ($1,'documents.edit')`, [sysRole])) !== null, 'system roles cannot be edited from the client');
const before = (await q(`select count(*)::int n from public.role_permissions where role_id=$1`, [sysRole]))[0].n;
await fails(`delete from public.role_permissions where role_id=$1`, [sysRole]);
ok((await q(`select count(*)::int n from public.role_permissions where role_id=$1`, [sysRole]))[0].n === before, 'system role permissions unchanged by delete attempt');

// --- temporary access grants
await as(ada);
await as(dee); await q(`select public.accept_invitations()`);
const canFin = async (u) => { await as(u); return (await q(`select private.has_permission($1,'finance.view') ok`, [alpha]))[0].ok; };
ok(!(await canFin(dee)), 'staff has no finance.view by default');
await as(ada);
const g = (await q(`select public.issue_access_grant($1,$2,'finance.view',30,'Quarterly review') id`, [alpha, dee]))[0].id;
ok(await canFin(dee), 'temporary grant gives finance.view');
await as(ada); await q(`select public.revoke_access_grant($1)`, [g]);
ok(!(await canFin(dee)), 'revoked grant removes access');
await as(ada);
ok((await fails(`select public.issue_access_grant($1,$2,'finance.view',60*24*8,'too long')`, [alpha, dee])) !== null, 'grant longer than 7 days refused');
const g2 = (await q(`select public.issue_access_grant($1,$2,'finance.view',5,'Short') id`, [alpha, dee]))[0].id;
await db.exec('reset role'); await q(`update public.access_grants set expires_at = now() - interval '1 minute', starts_at = now() - interval '10 minutes' where id=$1`, [g2]);
ok(!(await canFin(dee)), 'expired grant gives no access');
await as(ben);
ok((await fails(`select public.issue_access_grant($1,$2,'finance.view',5,'x')`, [alpha, dee])) !== null, 'admin cannot issue a grant for a permission their own role lacks');
await as(ada);
await q(`select public.issue_access_grant($1,$2,'finance.view',30,'Audit prep')`, [alpha, dee]);
await q(`select public.set_member_status($1,$2,'suspended','left on leave')`, [alpha, dee]);
await as(dee);
ok((await q(`select count(*)::int n from public.organisations`))[0].n === 0, 'suspended member loses organisation access');
ok(!(await q(`select private.has_permission($1,'finance.view') ok`, [alpha]))[0].ok, 'suspension kills temporary grants');

// --- audit
await as(ada);
const acts = (await q(`select action from public.audit_log where org_id=$1`, [alpha])).map(r => r.action);
ok(['organisation.created','staff.invited','staff.joined','access.granted','access.revoked','member.status.suspended'].every(a => acts.includes(a)), 'key actions appear in the audit log');
ok((await fails(`update public.audit_log set action='x'`)) !== null, 'audit log cannot be updated by clients');
await db.exec('reset role');
ok((await fails(`update public.audit_log set action='x'`)) !== null, 'audit log cannot be updated even by the owner role');
ok((await fails(`delete from public.audit_log`)) !== null, 'audit log cannot be deleted');
ok((await fails(`truncate public.audit_log`)) !== null, 'audit log cannot be truncated');
await as(ben);
ok((await q(`select count(*)::int n from public.audit_log`))[0].n > 0, 'admin with audit.view can read audit');
await as(cy);
ok((await q(`select count(*)::int n from public.audit_log where org_id=$1`, [alpha]))[0].n === 0, 'other organisation cannot read alpha audit');

// --- private schema not exposed
await as(ada);
ok((await fails(`select private.write_audit($1,'x','y','z')`, [alpha])) !== null, 'clients cannot call private.write_audit');

// --- Phase 6: organisation profile and invitee view
await as(eve);
ok((await fails(`select public.create_organisation('Unverified Org')`)) !== null, 'unverified email cannot create an organisation');
ok((await q(`select count(*)::int n from public.my_pending_invitations()`))[0].n === 0, 'unverified user sees no pending invitations');
await as(cy);
const gamma = (await q(`select public.create_organisation('Gamma Schools','education','Africa/Lagos','ng','Education','Secondary','51-200','en','ngn') id`))[0].id;
const gp = (await q(`select country, sector, size_band, currency from public.organisations where id=$1`, [gamma]))[0];
ok(gp.country === 'NG' && gp.sector === 'Education' && gp.size_band === '51-200' && gp.currency === 'NGN', 'organisation profile stored and normalised');
ok((await fails(`select public.create_organisation('Bad Size','other','UTC','NG',null,null,'huge')`)) !== null, 'invalid size band rejected');
ok((await fails(`select public.create_organisation('Bad Country','other','UTC','Nigeria')`)) !== null, 'invalid country code rejected');
await as(cy); await q(`select public.invite_staff($1,'dee@alpha.org','staff')`, [gamma]);
await as(dee);
const mine = await q(`select org_name, role_name from public.my_pending_invitations()`);
ok(mine.length === 1 && mine[0].org_name === 'Gamma Schools', 'invitee sees only their own pending invitation');
await as(ben);
ok((await q(`select count(*)::int n from public.my_pending_invitations()`))[0].n === 0, 'another user does not see it');
await as(null);
ok((await fails(`select * from public.my_pending_invitations()`)) !== null, 'anon cannot list invitations');
ok((await fails(`select public.accept_invitations()`)) !== null, 'anon cannot accept invitations');
ok((await fails(`select public.invite_staff($1,'x@y.org','staff')`, [alpha])) !== null, 'anon cannot invite');
await as(dee);
ok((await fails(`select public.invite_staff($1,'x@y.org','staff')`, [gamma])) !== null, 'pending invitee cannot invite into the organisation');
ok((await fails(`select public.set_member_status($1,$2,'removed')`, [alpha, ada])) !== null, 'suspended member cannot change other members');
await as(cy);
ok((await fails(`select public.invite_staff($1,'x@y.org','staff')`, [alpha])) !== null, 'cross-tenant: beta owner cannot invite into alpha');
ok((await fails(`select public.set_member_status($1,$2,'suspended')`, [alpha, ben])) !== null, 'cross-tenant: cannot suspend another organisation\'s member');
ok((await fails(`select public.change_member_role($1,$2,'staff')`, [alpha, ben])) !== null, 'cross-tenant: cannot change another organisation\'s role');
ok((await fails(`select public.issue_access_grant($1,$2,'finance.view',5,'x')`, [alpha, ben])) !== null, 'cross-tenant: cannot issue grants in another organisation');

// --- Stage 1A: invitation tokens
const tok = 'a'.repeat(40) + 'B1';
const hash = (await q(`select encode(sha256(convert_to($1,'utf8')),'hex') h`, [tok]))[0].h;
await as(cy);
const invG = (await q(`select public.invite_staff($1,'newhire@gamma.org','staff') id`, [gamma]))[0].id;
await q(`select public.set_invitation_token($1,$2)`, [invG, hash]);
await q(`select public.record_invitation_email($1,true,null)`, [invG]);
ok((await q(`select emailed_at is not null e from public.invitations where id=$1`, [invG]))[0].e === true, 'emailed_at recorded');
await as(null);
const pv = await q(`select * from public.invitation_preview($1)`, [tok]);
ok(pv.length === 1 && pv[0].org_name === 'Gamma Schools' && pv[0].email === 'newhire@gamma.org' && pv[0].expired === false, 'anon preview of a valid token shows only invitation context');
ok((await q(`select * from public.invitation_preview($1)`, ['z'.repeat(40)])).length === 0, 'unknown token returns nothing');
ok((await q(`select * from public.invitation_preview($1)`, ['short'])).length === 0, 'short token returns nothing');
ok((await q(`select * from public.invitation_preview($1)`, [hash])).length === 0, 'the stored hash is not a usable token');
ok((await fails(`select public.set_invitation_token($1,$2)`, [invG, hash])) !== null, 'anon cannot set a token');
ok((await fails(`select public.record_invitation_email($1,true,null)`, [invG])) !== null, 'anon cannot record email status');
await as(ben);
ok((await fails(`select public.set_invitation_token($1,$2)`, [invG, 'f'.repeat(64)])) !== null, 'cross-tenant: other organisation cannot set a token');
await as(dee);
ok((await fails(`select public.record_invitation_email($1,true,null)`, [invG])) !== null, 'non-admin cannot record email status');
await as(cy);
ok((await fails(`select public.set_invitation_token($1,'nothex')`, [invG])) !== null, 'malformed hash rejected');
await q(`select public.revoke_invitation($1)`, [invG]);
ok((await fails(`select public.set_invitation_token($1,$2)`, [invG, hash])) !== null, 'revoked invitation cannot get a token');
await as(null);
ok((await q(`select status from public.invitation_preview($1)`, [tok]))[0].status === 'revoked', 'preview reports revoked status');

// --- Stage 1B: plans, entitlements, billing identity, seats
await as(ada);
const subA = (await q(`select plan_key, status from public.subscriptions where org_id=$1`, [alpha]))[0];
ok(subA.plan_key === 'free' && subA.status === 'free', 'new organisation starts on Free');
ok((await q(`select billing_email from public.billing_profiles where org_id=$1`, [alpha]))[0].billing_email === 'ada@alpha.org', 'billing email seeded from the registering email');
ok((await q(`select count(*)::int n from public.plan_prices`))[0].n === 0, 'no prices are hardcoded');
ok((await fails(`insert into public.plan_prices (plan_key,billing_interval,currency,amount_minor) values ('free','monthly','USD',1)`)) !== null, 'monthly billing is not allowed');
ok((await fails(`update public.subscriptions set plan_key='enterprise' where org_id=$1`, [alpha])) !== null, 'members cannot change their own subscription');
ok((await fails(`update public.billing_profiles set billing_email='x@y.org' where org_id=$1`, [alpha])) !== null, 'billing profile is not writable directly');
ok((await fails(`select * from public.platform_settings`)) !== null, 'platform settings are not readable from the browser');
await as(ben);
ok((await q(`select * from public.subscriptions where org_id=$1`, [alpha])).length === 1, 'member can read the subscription');
ok((await q(`select * from public.billing_profiles where org_id=$1`, [alpha])).length === 0, 'member without billing.view cannot read the billing profile');
ok((await fails(`select public.start_trial($1)`, [alpha])) !== null, 'member without billing.manage cannot start a trial');
await as(cy);
ok((await q(`select * from public.subscriptions where org_id=$1`, [alpha])).length === 0, 'cross-tenant: cannot read another organisation\'s subscription');
ok((await fails(`select * from public.my_entitlements($1)`, [alpha])) !== null, 'cross-tenant: cannot read another organisation\'s entitlements');
await as(null);
ok((await fails(`select * from public.my_entitlements($1)`, [alpha])) !== null, 'anon cannot read entitlements');
ok((await fails(`select public.start_trial($1)`, [alpha])) !== null, 'anon cannot start a trial');

// seat limit on Free (provisional limit 10)
await db.exec('reset role');
const fay = await mk('fay@delta.org');
await as(fay); const delta = (await q(`select public.create_organisation('Delta Council','government') id`))[0].id;
const lim = (await q(`select limit_value from public.my_entitlements($1) where feature_key='users.seats'`, [delta]))[0].limit_value;
ok(Number(lim) === 10, 'Free plan seat limit is visible to members');
for (let i = 1; i <= 9; i++) await q(`select public.invite_staff($1,$2,'staff')`, [delta, `s${i}@delta.org`]);
ok((await q(`select used from public.my_entitlements($1) where feature_key='users.seats'`, [delta]))[0].used == 10, 'owner plus nine pending invitations use ten seats');
const full = await fails(`select public.invite_staff($1,'s10@delta.org','staff')`, [delta]);
ok(full !== null && /seat limit/.test(full), 'invitation beyond the seat limit is refused');
const pend = (await q(`select id from public.invitations where org_id=$1 and email='s9@delta.org'`, [delta]))[0].id;
await q(`select public.revoke_invitation($1)`, [pend]);
ok((await fails(`select public.invite_staff($1,'s10@delta.org','staff')`, [delta])) === null, 'revoking an invitation frees a seat');

// trial
await q(`select public.start_trial($1,'professional')`, [delta]);
ok((await q(`select status, plan_key from public.subscriptions where org_id=$1`, [delta]))[0].status === 'trialing', 'owner starts a trial');
ok((await fails(`select public.start_trial($1,'professional')`, [delta])) !== null, 'a trial can only be started once');
ok(Number((await q(`select limit_value from public.my_entitlements($1) where feature_key='users.seats'`, [delta]))[0].limit_value) === 50, 'trial raises the seat limit');
ok((await q(`select enabled from public.my_entitlements($1) where feature_key='workflow.advanced'`, [delta]))[0].enabled === true, 'trial unlocks professional features');
ok((await q(`select enabled from public.my_entitlements($1) where feature_key='automation.premium'`, [delta]))[0].enabled === false, 'trial does not unlock enterprise-only features');
await as(fay);
// expiry falls back to Free without deleting data
await db.exec('reset role');
await db.exec(`update public.subscriptions set trial_ends_at = now() - interval '1 day' where org_id='${delta}'`);
await as(fay);
ok(Number((await q(`select limit_value from public.my_entitlements($1) where feature_key='users.seats'`, [delta]))[0].limit_value) === 10, 'expired trial is treated as Free immediately');
ok((await q(`select count(*)::int n from public.invitations where org_id=$1 and status='pending'`, [delta]))[0].n >= 9, 'expiry deletes no data');
await db.exec('reset role');
ok((await q(`select private.expire_trials() n`))[0].n === 1, 'expire_trials downgrades expired trials');
ok((await q(`select status from public.subscriptions where org_id=$1`, [delta]))[0].status === 'free', 'status is Free after expiry');

// temporary grants
await db.exec(`insert into public.entitlement_grants (org_id, feature_key, enabled, limit_value, expires_at, reason) values ('${delta}','users.seats',true,25, now() + interval '1 day','pilot extension')`);
await as(fay);
ok(Number((await q(`select limit_value from public.my_entitlements($1) where feature_key='users.seats'`, [delta]))[0].limit_value) === 25, 'unexpired grant raises the limit');
await db.exec('reset role');
await db.exec(`update public.entitlement_grants set expires_at = now() - interval '1 minute' where org_id='${delta}'`);
await as(fay);
ok(Number((await q(`select limit_value from public.my_entitlements($1) where feature_key='users.seats'`, [delta]))[0].limit_value) === 10, 'expired grant has no effect');
ok((await fails(`insert into public.entitlement_grants (org_id, feature_key, expires_at, reason) values ($1,'api.token.create', now() + interval '1 day','self-grant')`, [delta])) !== null, 'owners cannot grant themselves entitlements');

// billing profile independent of login
await q(`select public.update_billing_profile($1,'Accounts@Delta.org','Accounts Office','Delta Council','TIN-1')`, [delta]);
const bp = (await q(`select billing_email, legal_name from public.billing_profiles where org_id=$1`, [delta]))[0];
ok(bp.billing_email === 'accounts@delta.org' && bp.legal_name === 'Delta Council', 'billing email is independent of the login email and normalised');
ok((await fails(`select public.update_billing_profile($1,'not-an-email')`, [delta])) !== null, 'invalid billing email rejected');
ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action like 'billing.%'`, [delta]))[0].n >= 2, 'billing actions are audited');
await as(null);
ok((await fails(`select public.update_billing_profile($1,'a@b.org')`, [delta])) !== null, 'anon cannot update billing profile');


console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
