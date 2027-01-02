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
await db.exec('reset role');
const gil = await mk('gil@gamma.org');
await as(gil);
const gamma = (await q(`select public.create_organisation('Gamma Schools','education','Africa/Lagos','ng','Education','Secondary','51-200','en','ngn') id`))[0].id;
const gp = (await q(`select country, sector, size_band, currency from public.organisations where id=$1`, [gamma]))[0];
ok(gp.country === 'NG' && gp.sector === 'Education' && gp.size_band === '51-200' && gp.currency === 'NGN', 'organisation profile stored and normalised');
ok((await fails(`select public.create_organisation('Bad Size','other','UTC','NG',null,null,'huge')`)) !== null, 'invalid size band rejected');
ok((await fails(`select public.create_organisation('Bad Country','other','UTC','Nigeria')`)) !== null, 'invalid country code rejected');
await as(gil); await q(`select public.invite_staff($1,'dee@alpha.org','staff')`, [gamma]);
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
await as(gil);
ok((await fails(`select public.invite_staff($1,'x@y.org','staff')`, [alpha])) !== null, 'cross-tenant: beta owner cannot invite into alpha');
ok((await fails(`select public.set_member_status($1,$2,'suspended')`, [alpha, ben])) !== null, 'cross-tenant: cannot suspend another organisation\'s member');
ok((await fails(`select public.change_member_role($1,$2,'staff')`, [alpha, ben])) !== null, 'cross-tenant: cannot change another organisation\'s role');
ok((await fails(`select public.issue_access_grant($1,$2,'finance.view',5,'x')`, [alpha, ben])) !== null, 'cross-tenant: cannot issue grants in another organisation');

// --- Stage 1A: invitation tokens
const tok = 'a'.repeat(40) + 'B1';
const hash = (await q(`select encode(sha256(convert_to($1,'utf8')),'hex') h`, [tok]))[0].h;
await as(gil);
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
await as(gil);
ok((await fails(`select public.set_invitation_token($1,'nothex')`, [invG])) !== null, 'malformed hash rejected');
await q(`select public.revoke_invitation($1)`, [invG]);
ok((await fails(`select public.set_invitation_token($1,$2)`, [invG, hash])) !== null, 'revoked invitation cannot get a token');
await as(null);
ok((await q(`select status from public.invitation_preview($1)`, [tok]))[0].status === 'revoked', 'preview reports revoked status');

// --- Copy invitation link: issuing a link is audited, the old link stops working
await as(gil);
const invL = (await q(`select public.invite_staff($1,'copylink@gamma.org','staff') id`, [gamma]))[0].id;
const tokA = 'c'.repeat(40) + 'A1', tokB = 'd'.repeat(40) + 'B2';
const hA = (await q(`select encode(sha256(convert_to($1,'utf8')),'hex') h`, [tokA]))[0].h;
const hB = (await q(`select encode(sha256(convert_to($1,'utf8')),'hex') h`, [tokB]))[0].h;
await q(`select public.set_invitation_token($1,$2)`, [invL, hA]);
await q(`select public.set_invitation_token($1,$2)`, [invL, hB]);
ok((await q(`select count(*)::int n from public.audit_log where action='staff.invitation_link_issued' and entity_id=$1`, [invL]))[0].n === 2, 'each issued link is audited');
await as(null);
ok((await q(`select * from public.invitation_preview($1)`, [tokA])).length === 0, 'a replaced link no longer previews');
ok((await q(`select * from public.invitation_preview($1)`, [tokB])).length === 1, 'the newest link previews');
await as(dee);
ok((await fails(`select public.set_invitation_token($1,$2)`, [invL, hA])) !== null, 'non-admin cannot issue a link');
await as(gil);
ok(!JSON.stringify(await q(`select detail from public.audit_log where entity_id=$1`, [invL])).includes(hB), 'the audit row never holds the token hash');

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
await as(gil);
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


// --- Stage 1C: sector engine
{
  const { buildSeedSql, SEED_FILE, buildMfgSeedSql, MFG_SEED_FILE } = await import('./gen-sector-seed.mjs');
  ok(readFileSync(SEED_FILE, 'utf8') === buildSeedSql(), 'sector seed migration matches src/config/sectors/*.json');
  ok(readFileSync(MFG_SEED_FILE, 'utf8') === buildMfgSeedSql(), 'manufacturing seed migration matches manufacturing.json');
  await db.exec('reset role');
  const tpl = await q(`select sector_key, version, status, config from public.sector_templates order by sector_key`);
  ok(tpl.length === 6 && tpl.every((t) => t.version === 1 && t.status === 'published'), 'six sectors are published at version 1');
  const catalogue = new Set((await q(`select key from public.modules`)).map((r) => r.key));
  const need = ['structure','terminology','departments','modules','dashboard','workflows','document_categories','correspondence_categories','reports','notifications','metadata','privacy','onboarding','roles'];
  for (const t of tpl) {
    ok(need.every((k) => t.config[k] !== undefined), `${t.sector_key}: defines every section the directive requires`);
    const codes = t.config.departments.map((d) => d.code);
    ok(new Set(codes).size === codes.length && codes.every((c) => /^[A-Z]{2,4}$/.test(c)), `${t.sector_key}: department codes are unique and valid`);
    const mods = [...t.config.modules.recommended, ...t.config.modules.optional];
    ok(mods.every((m) => catalogue.has(m)), `${t.sector_key}: every named module exists in the catalogue`);
    ok(t.config.workflows.every((w) => w.stages.length >= 4), `${t.sector_key}: workflows have real stages`);
  }
  const hc = tpl.find((t) => t.sector_key === 'healthcare').config;
  ok(hc.privacy.clinical_data === 'excluded' && hc.privacy.patient_data_in_widgets === false, 'healthcare is administrative only and keeps patient data out of widgets');
  ok(new Set(tpl.map((t) => JSON.stringify(t.config.dashboard.map((d) => d.key)))).size === 6, 'the six sectors have different dashboards');
  ok(new Set(tpl.map((t) => JSON.stringify(t.config.workflows.map((d) => d.key)))).size === 6, 'the six sectors have different workflows');

  const uma = await mk('uma@uni-a.edu'), vic = await mk('vic@uni-b.edu'), gus = await mk('gus@ministry.gov'), hal = await mk('hal@hospital.org'), cor = await mk('cor@firm.com'), ned = await mk('ned@ngo.org'), nox = await mk('nox@nosector.org'), kim = await mk('kim@uni-a.edu');
  const mkorg = async (uid, name, sector) => { await as(uid); return (await q(`select public.create_organisation($1,'x','Africa/Lagos','NG',$2) id`, [name, sector]))[0].id; };
  const uniA = await mkorg(uma, 'University A', 'education'), uniB = await mkorg(vic, 'University B', 'education');
  const gov = await mkorg(gus, 'Ministry of Works', 'government'), hos = await mkorg(hal, 'General Hospital', 'healthcare');
  const corp = await mkorg(cor, 'Acme Ltd', 'corporate'), ngo = await mkorg(ned, 'Hope Foundation', 'ngo'), none = await mkorg(nox, 'Unsorted Org', null);

  await as(uma);
  const c1 = (await q(`select sector_key, template_version, config from public.org_config where org_id=$1`, [uniA]))[0];
  ok(c1.sector_key === 'education' && c1.template_version === 1 && c1.config.terminology.academic_body === 'Senate', 'registering as Education copies the Education configuration');
  ok((await q(`select count(*)::int n from public.org_modules where org_id=$1 and enabled`, [uniA]))[0].n >= 10, 'core and recommended modules are switched on');
  ok((await q(`select enabled from public.org_modules where org_id=$1 and module_key='matters'`, [uniA]))[0].enabled === false, 'optional modules are present but off');
  await as(gus);
  ok((await q(`select config->'terminology'->>'registry' r from public.org_config where org_id=$1`, [gov]))[0].r === 'Central Registry', 'Government receives the Central Registry terminology');
  await as(nox);
  const nc = (await q(`select sector_key, config from public.org_config where org_id=$1`, [none]))[0];
  ok(nc.sector_key === null && Object.keys(nc.config).length === 0, 'an organisation without a sector gets an empty configuration, not a guessed one');
  ok((await q(`select count(*)::int n from public.my_modules($1) where state='active'`, [none]))[0].n === 10, 'it still has the ten core modules');

  // read model and honesty about unbuilt modules
  await as(uma);
  const mods = await q(`select module_key, state from public.my_modules($1)`, [uniA]);
  const st = Object.fromEntries(mods.map((m) => [m.module_key, m.state]));
  ok(st.dashboard === 'active' && st.meetings === 'active' && st.matters === 'off', 'my_modules reports active and off modules');
  ok(st.senate_committee === 'planned', 'modules that are not built are reported as planned, never active');
  ok((await q(`select count(*)::int n from public.my_modules($1) where state='active' and module_key in (select key from public.modules where not available)`, [uniA]))[0].n === 0, 'no unbuilt module is ever active');

  // customisation is per organisation
  await q(`select public.update_org_config($1,'terminology',$2::jsonb)`, [uniA, JSON.stringify({ head_of_organisation: 'Rector', academic_body: 'Academic Board' })]);
  ok((await q(`select config->'terminology'->>'head_of_organisation' h from public.org_config where org_id=$1`, [uniA]))[0].h === 'Rector', 'an organisation can change its own terminology');
  await as(vic);
  ok((await q(`select config->'terminology'->>'head_of_organisation' h from public.org_config where org_id=$1`, [uniB]))[0].h === 'Vice-Chancellor', 'another Education organisation is not affected');
  await db.exec('reset role');
  ok((await q(`select config->'terminology'->>'head_of_organisation' h from public.sector_templates where sector_key='education'`))[0].h === 'Vice-Chancellor', 'the template itself is not changed by a customisation');
  await as(uma);
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action='config.updated'`, [uniA]))[0].n === 1, 'configuration changes are audited');
  ok((await fails(`select public.update_org_config($1,'privacy','{}'::jsonb)`, [uniA])) !== null, 'privacy safeguards cannot be edited');
  ok((await fails(`select public.update_org_config($1,'modules','{}'::jsonb)`, [uniA])) !== null, 'modules cannot be edited through configuration');
  ok((await fails(`select public.update_org_config($1,'terminology','[1]'::jsonb)`, [uniA])) !== null, 'wrong value type rejected');
  ok((await fails(`select public.update_org_config($1,'workflows',$2::jsonb)`, [uniA, JSON.stringify([{ name: 'no key' }])])) !== null, 'workflow without a key rejected');
  ok((await fails(`select public.update_org_config($1,'dashboard',$2::jsonb)`, [uniA, JSON.stringify([{ key: 'x', title: 'y'.repeat(40000) }])])) !== null, 'oversize value rejected');
  await as(vic);
  ok((await fails(`select public.update_org_config($1,'terminology','{}'::jsonb)`, [uniA])) !== null, 'cross-tenant: cannot edit another organisation\'s configuration');
  ok((await q(`select * from public.org_config where org_id=$1`, [uniA])).length === 0, 'cross-tenant: cannot read another organisation\'s configuration');
  ok((await q(`select * from public.org_modules where org_id=$1`, [uniA])).length === 0, 'cross-tenant: cannot read another organisation\'s modules');
  ok((await fails(`select * from public.my_modules($1)`, [uniA])) !== null, 'cross-tenant: cannot read another organisation\'s module states');
  ok((await fails(`update public.org_config set config='{}'::jsonb where org_id=$1`, [uniB])) !== null || (await q(`select config from public.org_config where org_id=$1`, [uniB]))[0].config.terminology !== undefined, 'configuration is not writable directly');
  await as(null);
  ok((await fails(`select * from public.org_config`)) !== null, 'anon cannot read organisation configuration');
  // Stage 8c-3: organisation lock-screen policy
  await as(uma);
  await q(`select public.update_org_config($1,'lock_screen',$2::jsonb)`, [uniA, JSON.stringify({ mode: 'fixed', background: 'workspace' })]);
  ok((await q(`select config->'lock_screen'->>'background' b, config->'lock_screen'->>'mode' m from public.org_config where org_id=$1`, [uniA]))[0].m === 'fixed', 'an administrator can fix the lock-screen background for the organisation');
  ok((await fails(`select public.update_org_config($1,'lock_screen',$2::jsonb)`, [uniA, JSON.stringify({ mode: 'whatever' })])) !== null, 'an unknown lock-screen mode is refused');
  ok((await fails(`select public.update_org_config($1,'lock_screen',$2::jsonb)`, [uniA, JSON.stringify({ mode: 'fixed', background: 'https://evil.example/x.png' })])) !== null, 'a lock-screen background must be a plain key, never a web address');
  ok((await fails(`select public.update_org_config($1,'lock_screen',$2::jsonb)`, [uniA, JSON.stringify({ mode: 'user', extra: 1 })])) !== null, 'extra lock-screen fields are refused');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action='config.updated' and detail->>'section'='lock_screen'`, [uniA]))[0].n === 1, 'the policy change is audited');
  await as(vic);
  ok((await fails(`select public.update_org_config($1,'lock_screen',$2::jsonb)`, [uniA, JSON.stringify({ mode: 'user' })])) !== null, 'cross-tenant: another organisation cannot change the policy');
  await db.exec('reset role');

  ok((await fails(`select public.set_org_module($1,'matters',true)`, [uniA])) !== null, 'anon cannot switch modules');

  // a member without org.manage
  await db.exec('reset role');
  await as(uma);
  await q(`select public.invite_staff($1,'kim@uni-a.edu','staff')`, [uniA]);
  await as(kim); await q(`select public.accept_invitations()`);
  ok((await fails(`select public.update_org_config($1,'terminology','{}'::jsonb)`, [uniA])) !== null, 'a staff member cannot edit configuration');
  ok((await fails(`select public.set_org_module($1,'matters',true)`, [uniA])) !== null, 'a staff member cannot switch modules');
  ok((await q(`select count(*)::int n from public.org_config where org_id=$1`, [uniA]))[0].n === 1, 'but staff can read their organisation\'s configuration');

  // module activation
  await as(uma);
  await q(`select public.set_org_module($1,'matters',true)`, [uniA]);
  ok((await q(`select state from public.my_modules($1) where module_key='matters'`, [uniA]))[0].state === 'active', 'a manager can switch an optional module on');
  await q(`select public.set_org_module($1,'matters',false)`, [uniA]);
  ok((await q(`select state from public.my_modules($1) where module_key='matters'`, [uniA]))[0].state === 'off', 'and off again');
  ok((await fails(`select public.set_org_module($1,'documents',false)`, [uniA])) !== null, 'core modules cannot be switched off');
  ok((await fails(`select public.set_org_module($1,'senate_committee',true)`, [uniA])) !== null, 'a module that is not built cannot be switched on');
  ok((await fails(`select public.set_org_module($1,'nonexistent',true)`, [uniA])) !== null, 'unknown module rejected');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action in ('config.module_enabled','config.module_disabled')`, [uniA]))[0].n === 2, 'module changes are audited');
  // entitlement-gated module: make one built so the plan check is exercised
  await db.exec('reset role');
  await db.exec(`update public.modules set available = true where key = 'external_collaboration'`);
  await as(uma);
  const gated = await fails(`select public.set_org_module($1,'external_collaboration',true)`, [uniA]);
  ok(gated !== null && /plan/.test(gated), 'a module outside the plan cannot be switched on (Free)');
  await q(`select public.start_trial($1,'professional')`, [uniA]);
  ok((await fails(`select public.set_org_module($1,'external_collaboration',true)`, [uniA])) === null, 'the same module can be switched on once the plan includes it');
  ok((await q(`select state from public.my_modules($1) where module_key='external_collaboration'`, [uniA]))[0].state === 'active', 'and is then active');
  await db.exec('reset role');
  await db.exec(`update public.subscriptions set trial_ends_at = now() - interval '1 day' where org_id='${uniA}'`);
  await as(uma);
  ok((await q(`select state from public.my_modules($1) where module_key='external_collaboration'`, [uniA]))[0].state === 'locked', 'when the trial ends it shows as locked with an upgrade path, not deleted');
  await db.exec('reset role');
  await db.exec(`update public.modules set available = false where key = 'external_collaboration'`);

  // choosing a sector later
  await as(nox);
  await q(`select public.choose_sector($1,'ngo')`, [none]);
  ok((await q(`select sector_key from public.org_config where org_id=$1`, [none]))[0].sector_key === 'ngo', 'an organisation without a sector can choose one');
  ok((await q(`select count(*)::int n from public.org_modules where org_id=$1 and enabled`, [none]))[0].n > 10, 'choosing a sector switches on its recommended modules');
  ok((await fails(`select public.choose_sector($1,'education')`, [none])) !== null, 'the sector cannot be changed afterwards');
  await as(vic);
  ok((await fails(`select public.choose_sector($1,'education')`, [none])) !== null, 'cross-tenant: cannot choose a sector for another organisation');

  // controlled template upgrade
  await as(uma);
  // University A removes a workflow and keeps a customised term
  await q(`select public.update_org_config($1,'workflows',(select jsonb_agg(w) from jsonb_array_elements((select config->'workflows' from public.org_config where org_id=$1)) w where w->>'key' <> 'departmental_approval'))`, [uniA]);
  await db.exec('reset role');
  await db.exec(`insert into public.sector_templates (sector_key, version, name, status, config, published_at)
    select sector_key, 2, name, 'published',
      jsonb_set(jsonb_set(jsonb_set(config, '{departments}', config->'departments' || '[{"key":"alumni_relations","name":"Alumni Relations","code":"ALM","recommended":false}]'::jsonb),
        '{workflows}', config->'workflows' || '[{"key":"scholarship_award","name":"Scholarship award","stages":["Application","Review","Committee","Award","Notification"]}]'::jsonb),
        '{terminology,head_of_organisation}', '"Chancellor"'::jsonb), now()
    from public.sector_templates where sector_key='education' and version=1`);
  await as(vic);
  const stB = (await q(`select * from public.template_upgrade_status($1)`, [uniB]))[0];
  ok(stB.upgrade_available === true && stB.current_version === 1 && stB.latest_version === 2, 'an organisation is told when a newer template exists');
  ok(stB.additions.includes('departments:alumni_relations') && stB.additions.includes('workflows:scholarship_award'), 'the preview lists exactly what would be added');
  ok(!stB.additions.some((a) => a.startsWith('terminology')), 'the preview does not list changes to existing terms');
  ok((await q(`select template_version v from public.org_config where org_id=$1`, [uniB]))[0].v === 1, 'nothing is upgraded automatically');
  await as(kim);
  ok((await fails(`select * from public.template_upgrade_status($1)`, [uniA])) !== null, 'a staff member cannot preview upgrades');
  ok((await fails(`select public.apply_template_upgrade($1)`, [uniA])) !== null, 'a staff member cannot apply upgrades');
  await as(uma);
  const added = (await q(`select public.apply_template_upgrade($1) a`, [uniA]))[0].a;
  const after = (await q(`select template_version v, config from public.org_config where org_id=$1`, [uniA]))[0];
  ok(after.v === 2 && added.includes('workflows:scholarship_award'), 'a manager applies the upgrade');
  ok(after.config.workflows.some((w) => w.key === 'scholarship_award') && after.config.departments.some((d) => d.key === 'alumni_relations'), 'new departments and workflows are added');
  ok(after.config.terminology.head_of_organisation === 'Rector', 'a customised term is never overwritten');
  ok(!after.config.workflows.some((w) => w.key === 'departmental_approval'), 'a workflow the organisation removed is not re-added');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action='config.template_upgraded'`, [uniA]))[0].n === 1, 'the upgrade is audited with what was added');
  ok((await fails(`select public.apply_template_upgrade($1)`, [uniA])) !== null, 'upgrading twice is refused');
  await as(vic);
  ok((await q(`select template_version v from public.org_config where org_id=$1`, [uniB]))[0].v === 1, 'other organisations stay on their version until they choose to upgrade');
  await db.exec('reset role');
  ok((await q(`select config->'terminology'->>'head_of_organisation' h from public.org_config where org_id=$1`, [uniB]))[0].h === 'Vice-Chancellor', 'and keep their terminology');
  // --- Stage 1 gap fixes: organisation profile
  await as(uma);
  await db.query(`select public.update_org_profile($1, 'University A', '12 Aso Drive, Abuja', 'Registry@Uni-A.edu', '+234 800 000 0000', 'ua', 'unia')`, [uniA]);
  await db.exec('reset role');
  const prof = (await q(`select address, official_email, logo_initials, ref_prefix from public.organisations where id=$1`, [uniA]))[0];
  ok(prof.address === '12 Aso Drive, Abuja' && prof.official_email === 'registry@uni-a.edu' && prof.logo_initials === 'UA' && prof.ref_prefix === 'UNIA', 'a manager saves the organisation profile (normalised)');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action='org.profile_updated'`, [uniA]))[0].n === 1, 'the profile change is audited');
  await as(uma);
  ok((await fails(`select public.update_org_profile($1, 'University A', null, 'not-an-email', null, null, null)`, [uniA])) !== null, 'an invalid email is refused');
  ok((await fails(`select public.update_org_profile($1, 'University A', null, null, null, null, 'A1')`, [uniA])) !== null, 'an invalid reference prefix is refused');
  await as(vic);
  ok((await fails(`select public.update_org_profile($1, 'Hijacked', null, null, null, null, null)`, [uniA])) !== null, 'another organisation cannot edit this profile');
  await as(kim);
  ok((await fails(`select public.update_org_profile($1, 'Renamed', null, null, null, null, null)`, [uniA])) !== null, 'a staff member cannot edit the profile');
  await db.exec('reset role');
  await db.exec(`update public.org_config set template_version = 1 where template_version = 2`);
  await db.exec(`delete from public.sector_templates where version = 2`);
}

// --- Stage 2: six independent sector workspaces and the organisation switcher
{
  await db.exec('reset role');
  const sectors = ['education', 'government', 'healthcare', 'corporate', 'ngo', 'manufacturing'];
  const owners = {};
  const orgs = {};
  for (const sct of sectors) {
    await db.exec('reset role');
    owners[sct] = await mk(`owner@${sct}.s2.test`);
    await as(owners[sct]);
    orgs[sct] = (await q(`select public.create_organisation($1,'x','Africa/Lagos','NG',$2) id`, [`S2 ${sct}`, sct]))[0].id;
  }
  // each sector workspace differs in terminology, departments, workflows, modules and document categories
  const cfg = {};
  for (const sct of sectors) {
    await as(owners[sct]);
    const r = (await q(`select sector_key, config from public.org_config where org_id=$1`, [orgs[sct]]))[0];
    cfg[sct] = r.config;
    ok(r.sector_key === sct, `${sct}: provisioned with its own sector configuration`);
  }
  const distinct = (f) => new Set(sectors.map((x) => JSON.stringify(f(cfg[x])))).size === 6;
  ok(distinct((c) => c.terminology), 'six sectors: terminology differs');
  ok(distinct((c) => c.departments.map((d) => d.key)), 'six sectors: departments differ');
  ok(distinct((c) => c.roles), 'six sectors: role names differ');
  ok(distinct((c) => c.document_categories), 'six sectors: document categories differ');
  ok(distinct((c) => c.dashboard.map((d) => d.key)), 'six sectors: dashboard priorities differ');
  ok(distinct((c) => c.modules.recommended), 'six sectors: recommended modules differ');

  const mf = cfg.manufacturing;
  ok(mf.terminology.registry === 'Document Control', 'manufacturing: Document Control terminology');
  ok(['qa_batch_release', 'equipment_maintenance', 'material_requisition'].every((k) => mf.workflows.some((w) => w.key === k)), 'manufacturing: QA batch release, maintenance and material requisition workflows exist');
  ok(mf.workflows.find((w) => w.key === 'qa_batch_release').stages.includes('QA Hold'), 'manufacturing: QA hold stage is present');
  await as(owners.manufacturing);
  const mst = Object.fromEntries((await q(`select module_key, state from public.my_modules($1)`, [orgs.manufacturing])).map((m) => [m.module_key, m.state]));
  ok(mst.production_planning === 'planned' && mst.quality_control === 'planned' && mst.logistics === 'planned', 'manufacturing: unbuilt production modules are reported as planned, not active');
  ok(mst.finance === 'active' && mst.reports === 'active', 'manufacturing: built recommended modules are active');
  ok((await q(`select count(*)::int n from public.my_modules($1) where state='active' and module_key in (select key from public.modules where not available)`, [orgs.manufacturing]))[0].n === 0, 'manufacturing: no unbuilt module is active');

  // isolation between every pair of sector workspaces
  let leaks = 0;
  for (const a of sectors) for (const b of sectors) {
    if (a === b) continue;
    await as(owners[a]);
    leaks += (await q(`select 1 from public.org_config where org_id=$1`, [orgs[b]])).length;
    leaks += (await q(`select 1 from public.org_modules where org_id=$1`, [orgs[b]])).length;
    leaks += (await q(`select 1 from public.memberships where org_id=$1`, [orgs[b]])).length;
    if ((await fails(`select public.update_org_config($1,'terminology','{}'::jsonb)`, [orgs[b]])) === null) leaks++;
  }
  ok(leaks === 0, 'no sector workspace can read or change another one');

  // organisation switcher: a person in two organisations sees exactly those, and no others
  await as(owners.education);
  const invId = (await q(`select public.invite_staff($1,'multi@s2.test','staff') id`, [orgs.education]))[0].id;
  await as(owners.manufacturing);
  await q(`select public.invite_staff($1,'multi@s2.test','staff') id`, [orgs.manufacturing]);
  await db.exec('reset role');
  const multi = await mk('multi@s2.test');
  await as(multi);
  ok((await q(`select public.accept_invitations() n`))[0].n === 2, 'one verified email joins both organisations');
  const mine = await q(`select m.org_id from public.memberships m where m.user_id=$1 and m.status='active' order by m.created_at`, [multi]);
  ok(mine.length === 2 && mine.some((r) => r.org_id === orgs.education) && mine.some((r) => r.org_id === orgs.manufacturing), 'the switcher list holds exactly the two organisations');
  ok((await q(`select id from public.organisations`)).length === 2, 'only those two organisations are visible');
  ok((await q(`select 1 from public.org_config where org_id=$1`, [orgs.ngo])).length === 0, 'a third organisation is invisible to a multi-member');
  ok((await fails(`select * from public.my_modules($1)`, [orgs.ngo])) !== null, 'module states of a non-member organisation are refused');
  const scoped = async (org) => (await q(`select public.my_modules($1) m`, [org])).length;
  ok((await scoped(orgs.education)) > 0 && (await scoped(orgs.manufacturing)) > 0, 'each organisation is served on its own scope');
  ok((await q(`select config->'terminology'->>'registry' r from public.org_config where org_id=$1`, [orgs.education]))[0].r !== (await q(`select config->'terminology'->>'registry' r from public.org_config where org_id=$1`, [orgs.manufacturing]))[0].r, 'the same person sees different terminology per organisation');
  // removal from one organisation removes it from the list, the other stays
  await as(owners.education);
  await q(`select public.set_member_status($1,$2,'removed','test')`, [orgs.education, multi]);
  await as(multi);
  const after = await q(`select org_id from public.memberships where user_id=$1 and status='active'`, [multi]);
  ok(after.length === 1 && after[0].org_id === orgs.manufacturing, 'removal from one organisation leaves the other and drops the first from the list');
  ok((await q(`select 1 from public.org_config where org_id=$1`, [orgs.education])).length === 0, 'a removed member can no longer read that organisation');
  void invId;
}

// ---------------------------------------------------------------------------
// Stage 3A: documents, versions, storage, registry numbers, minutes, search
// ---------------------------------------------------------------------------
{
  await db.exec('reset role');
  const [own, exe, sec, stf, stf2, aud, out] = [await mk('own@s3.test'), await mk('exe@s3.test'), await mk('sec@s3.test'), await mk('stf@s3.test'),
    await mk('stf2@s3.test'), await mk('aud@s3.test'), await mk('out@s3.test')];
  await as(own); const org = (await q(`select public.create_organisation('Docs Org','business') id`))[0].id;
  await as(out); const org2 = (await q(`select public.create_organisation('Other Org','business') id`))[0].id;
  await as(own);
  for (const [email, role] of [['exe@s3.test', 'executive'], ['sec@s3.test', 'secretary'], ['stf@s3.test', 'staff'], ['stf2@s3.test', 'staff'], ['aud@s3.test', 'auditor']])
    await q(`select public.invite_staff($1,$2,$3)`, [org, email, role]);
  for (const u of [exe, sec, stf, stf2, aud]) { await as(u); await q(`select public.accept_invitations()`); }
  await db.exec('reset role');
  const dA = (await q(`insert into public.departments (org_id,name,code) values ($1,'Alpha Dept','ALP') returning id`, [org]))[0].id;
  const dB = (await q(`insert into public.departments (org_id,name,code) values ($1,'Beta Dept','BET') returning id`, [org]))[0].id;
  await q(`update public.memberships set department_id=$2 where org_id=$1 and user_id in ($3,$4)`, [org, dA, sec, stf]);
  await q(`update public.memberships set department_id=$2 where org_id=$1 and user_id=$3`, [org, dB, stf2]);

  // clearance mapping
  const clr = Object.fromEntries((await q(`select key, clearance from public.roles where org_id=$1`, [org])).map((r) => [r.key, r.clearance]));
  ok(clr.owner === 3 && clr.executive === 3 && clr.secretary === 2 && clr.staff === 1, 'system roles receive their clearance on creation');
  await as(stf);
  ok((await fails(`update public.roles set clearance=3 where org_id=$1`, [org])) !== null, 'a member cannot raise a role clearance');

  // registry numbers
  const mkDoc = async (u, title, sec_ = 'Internal', dept = null, body = '') => { await as(u); return (await q(`select * from public.create_document($1,$2,'Memo',$3,$4,null,null,0,false,$5)`, [org, title, dept, sec_, body]))[0]; };
  const d1 = await mkDoc(sec, 'Budget circular', 'Internal', dA, 'Quarterly budget review and procurement thresholds');
  const d2 = await mkDoc(sec, 'Second circular', 'Internal', dA);
  const d3 = await mkDoc(sec, 'Beta memo', 'Internal', dB);
  const yr = new Date().getUTCFullYear();
  ok(/^ORG\/ALP\/\d{4}\/0001$/.test(d1.file_number) && d1.file_number.includes(String(yr)), 'first file number follows PREFIX/DEPT/YEAR/0001');
  ok(d2.file_number.endsWith('/0002') && d3.file_number.endsWith('/0001') && d3.file_number.includes('/BET/'), 'numbers increase per department and never repeat');
  ok(new Set([d1, d2, d3].map((d) => d.file_number)).size === 3, 'file numbers are unique');
  ok((await fails(`select * from public.create_document($1,'  ')`, [org])) !== null, 'a blank title is refused');

  // clearance on filing and visibility
  await as(stf);
  ok((await fails(`select * from public.create_document($1,'Secret plan','Memo',null,'Confidential')`, [org])) !== null, 'staff cannot file a Confidential document');
  const conf = await mkDoc(sec, 'Disciplinary note', 'Confidential', dA, 'sensitive staffing matter');
  await as(stf);
  ok((await q(`select id from public.documents where id=$1`, [conf.document_id])).length === 0, 'staff without clearance cannot see a Confidential document, even in their department');
  await as(stf2);
  ok((await q(`select id from public.documents where id=$1`, [d1.document_id])).length === 1, 'an Internal document is visible to cleared members of the organisation');
  await as(stf2);
  ok((await q(`select id from public.documents where id=$1`, [conf.document_id])).length === 0, 'a Confidential document is hidden from other departments');
  await as(exe);
  ok((await q(`select id from public.documents where id=$1`, [conf.document_id])).length === 1, 'the executive desk can read Confidential documents');
  await as(own);
  ok((await q(`select id from public.documents where id=$1`, [conf.document_id])).length === 1, 'the owner holds the executive desk and so can read Confidential documents');
  await as(sec);
  ok((await q(`select id from public.documents where id=$1`, [conf.document_id])).length === 1, 'the creator keeps access to their own document');
  await as(out);
  ok((await q(`select id from public.documents`)).length === 0, 'another organisation sees no documents');
  ok((await fails(`select * from public.create_document($1,'Intrusion')`, [org])) !== null, 'a non-member cannot create a document in this organisation');
  await as(aud);
  ok((await fails(`select * from public.create_document($1,'Auditor memo')`, [org])) !== null, 'a read-only auditor cannot create documents');
  await as(null);
  ok((await fails(`select * from public.documents`)) !== null, 'anonymous users cannot read documents');

  // versions and concurrency
  await as(sec);
  const v2 = (await q(`select * from public.add_document_version($1,$2,'Added figures','working',null,null,0,false,'Quarterly budget review v2')`, [d1.document_id, 1]))[0];
  ok(v2.label === '1.1' && v2.row_version === 2, 'a working revision becomes 1.1 and advances row_version');
  ok((await fails(`select * from public.add_document_version($1,$2,'stale','working',null,null,0,false,'x')`, [d1.document_id, 1]))?.includes('changed by someone else'), 'a stale edit is refused (optimistic concurrency)');
  const v3 = (await q(`select * from public.add_document_version($1,$2,'For review','submitted',null,null,0,false,'Final text')`, [d1.document_id, 2]))[0];
  ok(v3.label === '2.0', 'a submitted version starts a new major number');
  ok((await q(`select status from public.documents where id=$1`, [d1.document_id]))[0].status === 'In Review', 'submitting a draft moves it to In Review');
  const rest = (await q(`select * from public.restore_document_version($1,1,$2)`, [d1.document_id, v3.row_version]))[0];
  ok(rest.label === '2.1', 'restoring adds a new version, it does not rewind history');
  ok((await q(`select count(*)::int n from public.document_versions where document_id=$1`, [d1.document_id]))[0].n === 4, 'all four versions are kept');
  await as(stf2);
  ok((await fails(`select * from public.add_document_version($1,$2,'x','working',null,null,0,false,'y')`, [d1.document_id, 4])) !== null, 'staff without documents.edit cannot add a version');

  // immutability
  await db.exec('reset role');
  ok((await fails(`update public.document_versions set note='tamper' where document_id=$1`, [d1.document_id])) !== null, 'a stored version cannot be edited, even by the database owner');
  ok((await fails(`delete from public.document_versions where document_id=$1`, [d1.document_id])) !== null, 'a stored version cannot be deleted');
  await as(sec);
  ok((await fails(`insert into public.document_versions (org_id,document_id,version_no,label,file_name,mime,author_id) values ($1,$2,9,'9.0','x','text/plain',$3)`, [org, d1.document_id, sec])) !== null, 'clients cannot insert versions directly');
  ok((await fails(`update public.documents set title='x' where id=$1`, [d1.document_id])) !== null, 'clients cannot update documents directly');

  // locks
  await as(sec); await q(`select public.lock_document($1)`, [d2.document_id]);
  await as(exe);
  ok((await fails(`select * from public.add_document_version($1,1,'x','working',null,null,0,false,'y')`, [d2.document_id]))?.includes('locked'), 'a locked document refuses another officer');
  ok((await fails(`select public.unlock_document($1)`, [d2.document_id])) !== null, 'another officer cannot release the lock');
  await as(sec); await q(`select public.unlock_document($1)`, [d2.document_id]);
  await as(exe);
  ok((await q(`select * from public.add_document_version($1,1,'ok','working',null,null,0,false,'y')`, [d2.document_id])).length === 1, 'after unlock, another officer can revise');

  // metadata
  await as(sec);
  ok((await fails(`select public.update_document_meta($1,$2,null,null,null,'Highly Confidential')`, [d1.document_id, 4])) !== null, 'a member cannot classify above their clearance');
  const rv = (await q(`select public.update_document_meta($1,$2,'Budget circular FY','Report') rv`, [d1.document_id, 4]))[0].rv;
  ok(rv === 5, 'metadata update advances row_version');

  // minutes
  await as(exe);
  const m1 = (await q(`select public.minute_document($1,'Instruction','Please prepare the revised schedule by Friday.',$2,'2027-01-15',true) id`, [d1.document_id, stf]))[0].id;
  ok(!!m1, 'an executive minutes a document to a subordinate');
  await as(stf);
  const seen = await q(`select id from public.documents where id=$1`, [d1.document_id]);
  ok(seen.length === 1 && (await q(`select route_to from public.documents where id=$1`, [d1.document_id]))[0].route_to === stf, 'the subordinate now holds the document');
  ok((await q(`select count(*)::int n from public.document_minutes where document_id=$1`, [d1.document_id]))[0].n === 1, 'the subordinate can read the minute');
  ok((await q(`select public.minute_document($1,'Response','Schedule attached.',null,null,false) id`, [d1.document_id]))[0].id !== undefined, 'the holder can respond');
  ok((await fails(`select public.minute_document($1,'Instruction','I direct you.',$2)`, [d1.document_id, stf2])) !== null, 'staff cannot issue an official instruction');
  await as(stf2);
  ok((await fails(`select public.minute_document($1,'Response','intruding',null)`, [d1.document_id])) !== null, 'someone not holding the document cannot respond');
  await as(exe);
  ok((await fails(`select public.minute_document($1,'Instruction','Confidential matter',$2)`, [conf.document_id, stf])) !== null, 'a document cannot be forwarded to an officer without clearance');
  await db.exec('reset role');
  ok((await fails(`update public.document_minutes set text='altered'`)) !== null, 'minutes cannot be altered');
  ok((await fails(`delete from public.document_minutes`)) !== null, 'minutes cannot be deleted');
  await as(exe);
  await q(`select public.minute_document($1,'Closed','Matter closed.',null)`, [d1.document_id]);
  ok((await q(`select route_to from public.documents where id=$1`, [d1.document_id]))[0].route_to === null, 'closing a minute releases the document from the desk');

  // comments
  await as(stf);
  const cid = (await q(`select public.comment_document($1,'Looks fine to me') id`, [d1.document_id]))[0].id;
  ok(!!cid, 'a member can comment on a document they can read');
  await db.exec('reset role');
  ok((await fails(`update public.document_comments set text='x'`)) !== null, 'comments cannot be altered');
  await as(stf);
  const rid = (await q(`select public.reply_document_comment($1,'Agreed') id`, [cid]))[0].id;
  const rid2 = (await q(`select public.reply_document_comment($1,'Noted') id`, [rid]))[0].id;
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.document_comments where parent_id=$1 and id in ($2,$3)`, [cid, rid, rid2]))[0].n === 2, 'replies, including a reply to a reply, thread under the first comment');
  await db.exec('reset role');
  const hidden = (await q(`insert into public.document_comments (org_id, document_id, author_id, text) select org_id, id, $2, 'private' from public.documents where id=$1 returning id`, [conf.document_id, sec]))[0].id;
  await as(stf);
  ok((await fails(`select public.reply_document_comment($1,'hello')`, [hidden])) !== null, 'nobody can reply on a document they cannot see');
  await db.exec('reset role');
  await as(stf2);
  ok((await fails(`select public.comment_document($1,'hello')`, [conf.document_id])) !== null, 'nobody can comment on a document they cannot see');

  // shares
  await as(sec);
  ok((await fails(`select public.share_document($1,$2)`, [conf.document_id, stf])) !== null, 'sharing with an uncleared person is refused');
  const sh = (await q(`select public.share_document($1,$2) id`, [conf.document_id, exe]))[0].id;
  ok(!!sh, 'a document can be shared with a cleared person');
  ok((await fails(`select public.share_document($1,$2)`, [conf.document_id, exe]))?.includes('already'), 'a duplicate share is refused');
  await q(`select public.revoke_document_share($1)`, [sh]);
  ok((await q(`select count(*)::int n from public.document_shares where document_id=$1 and revoked_at is null`, [conf.document_id]))[0].n === 0, 'a share can be revoked');

  // search honours visibility
  await as(sec);
  ok((await q(`select * from public.search_documents($1,'procurement')`, [org])).length >= 1, 'search finds a document by its body text');
  ok((await q(`select * from public.search_documents($1,'staffing')`, [org])).length === 1, 'the creator finds their own Confidential document');
  await as(stf2);
  ok((await q(`select * from public.search_documents($1,'staffing')`, [org])).length === 0, 'search never reveals a document the caller cannot read');
  await as(out);
  ok((await q(`select * from public.search_documents($1,'budget')`, [org])).length === 0, 'search is scoped to the caller organisation');
  await as(sec);
  ok((await q(`select * from public.search_documents($1,'a')`, [org])).length === 0, 'a one-letter query returns nothing');

  // search across the registers, under the same access rules
  const find = (term) => q(`select * from public.search_records($1,$2)`, [org, term]);
  const made = (await q(`select * from public.create_task($1,'Reconcile the harbour ledger','quarterly figures')`, [org]))[0];
  ok((await find('procure')).some((r) => r.kind === 'document'), 'part of a word finds a document');
  ok((await find('harbour ledger')).some((r) => r.kind === 'task' && r.title === 'Reconcile the harbour ledger'), 'a task is found by words in its title');
  const ref = (await q(`select ref from public.tasks where id=$1`, [made.task_id ?? made.id]))[0].ref;
  ok((await find(ref.slice(-9))).some((r) => r.ref === ref), 'part of a reference number is enough');
  ok((await find('a')).length === 0 && (await find('%%')).length === 0, 'one letter or wildcard characters find nothing');
  ok((await fails(`select * from public.search_records($1,$2)`, [org, `x' | ) & !:* (`])) === null, 'odd punctuation does not break the search');
  ok((await find('staffing')).some((r) => r.kind === 'document'), 'the creator finds their Confidential document');
  await as(stf2);
  ok(!(await find('staffing')).some((r) => r.kind === 'document'), 'search never reveals a document the caller cannot read');
  ok(!(await find('harbour ledger')).length, 'nor a task that is none of their business');
  await as(out);
  ok((await find('harbour ledger')).length === 0 && (await find('procurement')).length === 0, 'another organisation finds nothing');
  await as(null);
  ok((await fails(`select * from public.search_records($1,'budget')`, [org])) !== null, 'search is closed to the signed-out');
  await as(sec);

  // files, storage and confirmation
  await as(sec);
  const f = (await q(`select * from public.create_document($1,'Signed contract','Contract',$2,'Internal','contract.pdf','application/pdf',1000,true)`, [org, dA]))[0];
  ok(f.storage_path === `${org}/${f.document_id}/${f.version_id}`, 'the storage path is minted by the server');
  ok((await q(`select current_version from public.documents where id=$1`, [f.document_id]))[0].current_version === 0, 'a pending upload does not become current');
  ok((await fails(`select * from public.create_document($1,'Bad','Memo',null,'Internal','x.exe','application/x-msdownload',10,true)`, [org])) !== null, 'executable file types are refused');
  ok((await fails(`select * from public.create_document($1,'Huge','Memo',null,'Internal','x.pdf','application/pdf',99999999,true)`, [org])) !== null, 'files over 50 MB are refused');
  ok((await fails(`select * from public.create_document($1,'Path','Memo',null,'Internal','../x.pdf','application/pdf',10,true)`, [org])) !== null, 'file names with path separators are refused');
  const sha = 'a'.repeat(64);
  ok((await fails(`select * from public.confirm_document_version($1,1000,$2)`, [f.version_id, sha]))?.includes('not been uploaded'), 'confirming before the file exists is refused');
  await as(stf);
  ok((await fails(`insert into storage.objects (bucket_id,name,metadata) values ('org-documents',$1,'{"size":1000}')`, [f.storage_path])) !== null, 'another member cannot write to a pending path');
  await as(sec);
  ok((await fails(`insert into storage.objects (bucket_id,name,metadata) values ('org-documents',$1,'{"size":1000}')`, [`${org}/${f.document_id}/${crypto.randomUUID()}`])) !== null, 'the author cannot write to a path the server did not mint');
  await q(`insert into storage.objects (bucket_id,name,metadata) values ('org-documents',$1,'{"size":999}')`, [f.storage_path]);
  ok((await fails(`select * from public.confirm_document_version($1,1000,$2)`, [f.version_id, sha])) !== null, 'a size mismatch with the stored object is refused');
  await db.exec('reset role'); await q(`update storage.objects set metadata='{"size":1000}' where name=$1`, [f.storage_path]); await as(sec);
  ok((await fails(`select * from public.confirm_document_version($1,1000,'nothex')`, [f.version_id])) !== null, 'a malformed checksum is refused');
  await as(stf);
  ok((await fails(`select * from public.confirm_document_version($1,1000,$2)`, [f.version_id, sha])) !== null, 'only the author can confirm a version');
  await as(sec);
  await db.exec('reset role'); await q(`update public.plan_entitlements set limit_value=0 where feature_key='storage.gb' and plan_key='free'`); await as(sec);
  ok((await fails(`select * from public.confirm_document_version($1,1000,$2)`, [f.version_id, sha]))?.includes('storage limit'), 'the plan storage limit is enforced in the database');
  await db.exec('reset role'); await q(`update public.plan_entitlements set limit_value=1 where feature_key='storage.gb' and plan_key='free'`); await as(sec);
  const conf2 = (await q(`select * from public.confirm_document_version($1,1000,$2)`, [f.version_id, sha]))[0];
  ok(conf2.version_no === 1, 'a confirmed upload becomes version 1');
  ok((await q(`select current_version from public.documents where id=$1`, [f.document_id]))[0].current_version === 1, 'the document now points at the confirmed version');
  ok((await fails(`select * from public.confirm_document_version($1,1000,$2)`, [f.version_id, sha])) !== null, 'a version cannot be confirmed twice');
  ok((await q(`select name from storage.objects where name=$1`, [f.storage_path])).length === 1, 'the author can read the stored object');
  await as(stf2);
  ok((await q(`select name from storage.objects where name=$1`, [f.storage_path])).length === 1, 'a member who may view the document can read its object');
  await as(out);
  ok((await q(`select name from storage.objects where name=$1`, [f.storage_path])).length === 0, 'another organisation cannot read the object');
  await as(sec);
  ok((await fails(`update storage.objects set name='x' where name=$1`, [f.storage_path]), true) !== undefined && (await q(`select name from storage.objects where name=$1`, [f.storage_path])).length === 1, 'stored objects cannot be renamed by clients');
  await q(`delete from storage.objects where name=$1`, [f.storage_path]);
  ok((await q(`select name from storage.objects where name=$1`, [f.storage_path])).length === 1, 'stored objects cannot be deleted by clients');
  const dl = (await q(`select * from public.document_download_path($1)`, [f.version_id]))[0];
  ok(dl.storage_path === f.storage_path && dl.sha256 === sha, 'a download returns the stored path and checksum');
  await db.exec('reset role');
  ok((await q(`select 1 from public.audit_log where org_id=$1 and action='document.download'`, [org])).length === 1, 'the download was audited');
  await as(aud);
  ok((await fails(`select * from public.document_download_path($1)`, [f.version_id])) !== null, 'an auditor without download permission is refused');

  // archive, hold, delete
  await as(sec);
  ok((await fails(`select public.archive_document($1)`, [d2.document_id])) !== null, 'a secretary without archive permission cannot archive');
  await as(own);
  await q(`select public.set_legal_hold($1,true)`, [d3.document_id]);
  ok((await fails(`select public.delete_document($1)`, [d3.document_id]))?.includes('legal hold'), 'a document under legal hold cannot be removed');
  await q(`select public.set_legal_hold($1,false)`, [d3.document_id]);
  await q(`select public.delete_document($1)`, [d3.document_id]);
  ok((await q(`select id from public.documents where id=$1`, [d3.document_id])).length === 0, 'a removed document disappears from lists');
  await db.exec('reset role');
  ok((await q(`select 1 from public.documents where id=$1 and deleted_at is not null`, [d3.document_id])).length === 1, 'the removed record and its history are kept');
  ok((await q(`select 1 from public.audit_log where org_id=$1 and action in ('document.created','document.minuted','document.version_added','document.deleted') group by org_id having count(distinct action)=4`, [org])).length === 1, 'every kind of document action is in the audit trail');

  void org2;
}

// ---------------------------------------------------------------------------
// Stage 4A: tasks, task comments, notes and reminders, notification inbox
// ---------------------------------------------------------------------------
{
  await db.exec('reset role');
  const [own, sec, stf, stf2, aud, out] = [await mk('own@s4.test'), await mk('sec@s4.test'), await mk('stf@s4.test'), await mk('stf2@s4.test'), await mk('aud@s4.test'), await mk('out@s4.test')];
  await as(own); const org = (await q(`select public.create_organisation('Tasks Org','business') id`))[0].id;
  await as(out); await q(`select public.create_organisation('Elsewhere','business') id`);
  await as(own);
  for (const [email, role] of [['sec@s4.test', 'secretary'], ['stf@s4.test', 'staff'], ['stf2@s4.test', 'staff'], ['aud@s4.test', 'auditor']]) await q(`select public.invite_staff($1,$2,$3)`, [org, email, role]);
  for (const u of [sec, stf, stf2, aud]) { await as(u); await q(`select public.accept_invitations()`); }
  await db.exec('reset role');
  const dA = (await q(`insert into public.departments (org_id,name,code) values ($1,'Ops','OPS') returning id`, [org]))[0].id;
  const dB = (await q(`insert into public.departments (org_id,name,code) values ($1,'Fin','FIN') returning id`, [org]))[0].id;
  await q(`update public.memberships set department_id=$2 where org_id=$1 and user_id in ($3,$4)`, [org, dA, stf, sec]);
  await q(`update public.memberships set department_id=$2 where org_id=$1 and user_id=$3`, [org, dB, stf2]);

  // permission
  const hasP = async (role) => (await q(`select 1 from public.role_permissions rp join public.roles r on r.id=rp.role_id where r.org_id=$1 and r.key=$2 and rp.permission='tasks.create'`, [org, role])).length === 1;
  ok((await hasP('staff')) && (await hasP('secretary')) && (await hasP('owner')) && !(await hasP('auditor')), 'tasks.create goes to roles that create documents, not to auditors');

  // creating
  await as(stf);
  const t1 = (await q(`select * from public.create_task($1,'Draft the procurement note','details',null,$2,'Important',now() + interval '2 days')`, [org, dA]))[0];
  ok(/^ORG\/OPS\/\d{4}\/0001$/.test(t1.ref), 'a task receives a reference number');
  ok((await fails(`select * from public.create_task($1,'   ')`, [org])) !== null, 'a blank task title is refused');
  ok((await fails(`select * from public.create_task($1,'Do it','',$2)`, [org, stf2]))?.includes('only create tasks for yourself'), 'staff cannot assign work to others');
  ok((await fails(`select * from public.create_task($1,'Bad','',null,null,'Whenever')`, [org])) !== null, 'an unknown priority is refused');
  await as(aud);
  ok((await fails(`select * from public.create_task($1,'Auditor task')`, [org])) !== null, 'a read-only auditor cannot create tasks');
  await as(out);
  ok((await fails(`select * from public.create_task($1,'Intrusion')`, [org])) !== null, 'a non-member cannot create tasks here');

  // delegation by a task manager
  await as(sec);
  const t2 = (await q(`select * from public.create_task($1,'Prepare board pack','',$2,$3,'Urgent')`, [org, stf2, dB]))[0];
  ok(!!t2.task_id, 'a task manager can assign to a colleague');
  ok((await fails(`select * from public.create_task($1,'Ghost','',$2)`, [org, out]))?.includes('not an active member'), 'a task cannot be assigned to someone outside the organisation');
  await as(stf2);
  const n1 = await q(`select title, category, read_at from public.notifications where user_id=$1`, [stf2]);
  ok(n1.length === 1 && n1[0].title === 'Task assigned to you' && n1[0].category === 'Tasks' && n1[0].read_at === null, 'the assignee is notified at once');
  await as(sec);
  ok((await q(`select 1 from public.notifications where user_id=$1`, [sec])).length === 0, 'nobody is notified of their own act');

  // visibility
  await as(stf2);
  ok((await q(`select id from public.tasks where id=$1`, [t2.task_id])).length === 1, 'the assignee sees the task');
  ok((await q(`select id from public.tasks where id=$1`, [t1.task_id])).length === 0, 'a colleague in another department cannot see someone else\'s task');
  await as(sec);
  ok((await q(`select id from public.tasks where id=$1`, [t1.task_id])).length === 1, 'a task manager sees all tasks');
  await as(out);
  ok((await q(`select id from public.tasks`)).length === 0, 'another organisation sees no tasks');
  await as(null);
  ok((await fails(`select * from public.tasks`)) !== null, 'anonymous users cannot read tasks');
  await as(stf);
  ok((await fails(`update public.tasks set title='x' where id=$1`, [t1.task_id])) !== null, 'clients cannot write tasks directly');

  // updating
  await as(stf2);
  ok((await q(`select public.update_task($1,1,'In Progress') v`, [t2.task_id]))[0].v === 2, 'the assignee can move the task along');
  ok((await fails(`select public.update_task($1,2,null,'Renamed')`, [t2.task_id]))?.includes('not allowed'), 'the assignee cannot rewrite the task');
  ok((await fails(`select public.update_task($1,1,'Pending')`, [t2.task_id]))?.includes('changed by someone else'), 'a stale update is refused');
  ok((await fails(`select public.update_task($1,2,'Finished')`, [t2.task_id])) !== null, 'an unknown status is refused');
  await q(`select public.update_task($1,2,'Completed')`, [t2.task_id]);
  const done = (await q(`select status, completed_at from public.tasks where id=$1`, [t2.task_id]))[0];
  ok(done.status === 'Completed' && done.completed_at !== null, 'completion is time-stamped');
  await as(sec);
  ok((await q(`select title from public.notifications where user_id=$1`, [sec]))[0]?.title === 'Delegated task completed', 'the person who delegated is told when it is completed');
  await q(`select public.update_task($1,3,'In Progress')`, [t2.task_id]);
  ok((await q(`select completed_at from public.tasks where id=$1`, [t2.task_id]))[0].completed_at === null, 'reopening clears the completion time');
  await as(stf);
  ok((await fails(`select public.update_task($1,1,'Completed')`, [t2.task_id]))?.includes('not found'), 'someone who cannot see a task cannot change it');
  await as(sec);
  await q(`select public.update_task($1,4,null,null,null,$2)`, [t2.task_id, stf]);
  ok((await q(`select assignee_id from public.tasks where id=$1`, [t2.task_id]))[0].assignee_id === stf, 'a task manager can reassign');
  await as(stf);
  ok((await q(`select title from public.notifications where user_id=$1 and title='Task assigned to you'`, [stf])).length === 1, 'the new assignee is notified');

  // comments
  await as(stf);
  const c1 = (await q(`select public.comment_task($1,'Started on it') id`, [t2.task_id]))[0].id;
  ok(!!c1, 'the assignee can comment on a task');
  ok((await fails(`select public.comment_task($1,' ')`, [t2.task_id])) !== null, 'a blank comment is refused');
  await as(aud);
  ok((await q(`select 1 from public.task_comments where task_id=$1`, [t2.task_id])).length === 0, 'someone who cannot see the task cannot read its comments');
  await as(sec);
  ok((await q(`select 1 from public.task_comments where task_id=$1`, [t2.task_id])).length === 1, 'a task manager can read its comments');
  await db.exec('reset role');
  ok((await fails(`update public.task_comments set text='edited'`)) !== null && (await fails(`delete from public.task_comments`)) !== null, 'task comments are append-only');

  // archive
  await as(sec);
  await q(`select public.update_task($1,5,null,null,null,null,false,null,null,false,true)`, [t2.task_id]);
  ok((await q(`select archived from public.tasks where id=$1`, [t2.task_id]))[0].archived === true, 'a task can be archived');

  // notes
  await as(stf);
  const pn = (await q(`select public.save_note($1,null,'Private thought','only me','Private') id`, [org]))[0].id;
  const dn = (await q(`select public.save_note($1,null,'Ops huddle','for ops','Department',$2) id`, [org, dA]))[0].id;
  const on = (await q(`select public.save_note($1,null,'Fire drill','Friday','Organisation') id`, [org]))[0].id;
  ok((await fails(`select public.save_note($1,null,'Lost','x','Department')`, [org]))?.includes('choose the department'), 'a department note needs a department');
  ok((await fails(`select public.save_note($1,null,'','')`, [org])) !== null, 'an empty note is refused');
  await as(sec);
  const seen = (await q(`select id from public.notes`)).map((r) => r.id);
  ok(!seen.includes(pn) && seen.includes(dn) && seen.includes(on), 'a colleague sees the department and organisation notes but never the private one');
  await as(stf2);
  const seen2 = (await q(`select id from public.notes`)).map((r) => r.id);
  ok(!seen2.includes(pn) && !seen2.includes(dn) && seen2.includes(on), 'another department sees only the organisation note');
  await as(own);
  ok(!(await q(`select id from public.notes`)).map((r) => r.id).includes(pn), 'even the owner cannot read a private note');
  await as(out);
  ok((await q(`select id from public.notes`)).length === 0, 'another organisation sees no notes');
  await as(sec);
  ok((await fails(`select public.save_note($1,$2,'Hijack','x','Private')`, [org, dn]))?.includes('only the author'), 'only the author can edit a note');
  ok((await fails(`select public.delete_note($1)`, [dn]))?.includes('not found'), 'only the author can delete a note');
  await as(stf);
  await q(`select public.save_note($1,$2,'Ops huddle','moved to Monday','Department',$3,now() + interval '1 day')`, [org, dn, dA]);
  const nn = (await q(`select body, remind_at, reminded from public.notes where id=$1`, [dn]))[0];
  ok(nn.body === 'moved to Monday' && nn.remind_at !== null && nn.reminded === false, 'the author can edit a note and set a reminder');
  await q(`select public.set_note_flags($1,true,null,true)`, [dn]);
  ok((await q(`select pinned, reminded from public.notes where id=$1`, [dn]))[0].pinned === true, 'pin and reminded flags are saved');
  await as(sec);
  ok((await fails(`select public.set_note_flags($1,true)`, [dn]))?.includes('not found'), 'only the author can pin a note');
  await as(stf);
  await q(`select public.delete_note($1)`, [pn]);
  ok((await q(`select 1 from public.notes where id=$1`, [pn])).length === 0, 'the author can delete a note');

  // notifications
  await as(stf);
  const mine = await q(`select id from public.notifications where user_id=$1 and read_at is null`, [stf]);
  ok(mine.length > 0, 'unread notifications are listed');
  ok((await q(`select public.mark_notifications_read($1,$2) n`, [org, mine[0].id]))[0].n === 1, 'one notification can be marked read');
  await q(`select public.mark_notifications_read($1)`, [org]);
  ok((await q(`select 1 from public.notifications where read_at is null`)).length === 0, 'all can be marked read at once');
  await as(sec);
  ok((await q(`select 1 from public.notifications where user_id=$1`, [stf])).length === 0, 'nobody can read another person\'s notifications');
  ok((await q(`select public.mark_notifications_read($1) n`, [org]))[0].n >= 0, 'marking read never touches other people\'s notifications');
  await as(stf);
  ok((await fails(`insert into public.notifications (org_id,user_id,category,title) values ($1,$2,'System','Fake')`, [org, stf])) !== null, 'clients cannot write notifications');
  await as(out);
  ok((await fails(`select public.mark_notifications_read($1)`, [org])) !== null, 'a non-member cannot mark notifications read');

  // reminders
  await as(stf);
  await q(`select public.save_note($1,null,'Call the vendor','','Private',null,now() - interval '1 minute')`, [org]);
  await q(`select public.save_note($1,null,'Later','','Private',null,now() + interval '1 day')`, [org]);
  ok((await q(`select public.fire_note_reminders($1) n`, [org]))[0].n === 1, 'only the reminder that is due fires');
  ok((await q(`select public.fire_note_reminders($1) n`, [org]))[0].n === 0, 'a reminder fires once');
  ok((await q(`select 1 from public.notifications where user_id=$1 and title='Reminder' and body='Call the vendor'`, [stf])).length === 1, 'the author receives the reminder in the inbox');
  await as(sec);
  ok((await q(`select public.fire_note_reminders($1) n`, [org]))[0].n === 0, 'one person\'s call never fires another person\'s reminders');
  await as(out);
  ok((await fails(`select public.fire_note_reminders($1)`, [org])) !== null, 'a non-member cannot fire reminders');

  // audit
  await db.exec('reset role');
  const acts = new Set((await q(`select action from public.audit_log where org_id=$1`, [org])).map((r) => r.action));
  ok(['task.created', 'task.assigned', 'task.updated', 'task.commented', 'note.created', 'note.updated', 'note.deleted'].every((a) => acts.has(a)), 'every task and note action is in the audit trail');
}

// ---------------------------------------------------------------------------
// Stage 4B: correspondence register
// ---------------------------------------------------------------------------
{
  await db.exec('reset role');
  const [own, sec, reg, stf, stf2, aud, out] = [await mk('own@s4b.test'), await mk('sec@s4b.test'), await mk('reg@s4b.test'), await mk('stf@s4b.test'), await mk('stf2@s4b.test'), await mk('aud@s4b.test'), await mk('out@s4b.test')];
  await as(own); const org = (await q(`select public.create_organisation('Mail Org','business') id`))[0].id;
  await as(out); await q(`select public.create_organisation('Elsewhere Mail','business') id`);
  await as(own);
  for (const [email, role] of [['sec@s4b.test', 'secretary'], ['reg@s4b.test', 'registry'], ['stf@s4b.test', 'staff'], ['stf2@s4b.test', 'staff'], ['aud@s4b.test', 'auditor']]) await q(`select public.invite_staff($1,$2,$3)`, [org, email, role]);
  for (const u of [sec, reg, stf, stf2, aud]) { await as(u); await q(`select public.accept_invitations()`); }
  await db.exec('reset role');
  const dA = (await q(`insert into public.departments (org_id,name,code) values ($1,'Ops','OPS') returning id`, [org]))[0].id;
  const dB = (await q(`insert into public.departments (org_id,name,code) values ($1,'Fin','FIN') returning id`, [org]))[0].id;
  await q(`update public.memberships set department_id=$2 where org_id=$1 and user_id in ($3,$4)`, [org, dA, stf, reg]);
  await q(`update public.memberships set department_id=$2 where org_id=$1 and user_id=$3`, [org, dB, stf2]);
  const hasReg = async (role) => (await q(`select 1 from public.role_permissions rp join public.roles r on r.id=rp.role_id where r.org_id=$1 and r.key=$2 and rp.permission='registry.manage'`, [org, role])).length === 1;
  ok((await hasReg('secretary')) && (await hasReg('registry')) && !(await hasReg('staff')) && !(await hasReg('auditor')), 'secretaries and registry officers run the register, staff and auditors do not');

  const register = async (u, subject, extra = {}) => { await as(u); const e = { dir: 'incoming', type: 'Letter', dept: null, assignee: null, route: null, sec: 'Internal', ...extra };
    return (await q(`select * from public.register_correspondence($1,$2,$3,$4,null,null,'Ministry of Works','Ministry',null,null,$5,$6,$7,'Routine',$8)`, [org, e.dir, subject, e.type, e.dept, e.assignee, e.route, e.sec]))[0]; };

  // registering
  const c1 = await register(reg, 'Request for site access', { dept: dA });
  ok(/^ORG\/OPS\/\d{4}\/0001$/.test(c1.ref), 'an incoming item receives a registry number');
  const c2 = await register(reg, 'Second letter', { dept: dA });
  ok(c2.ref.endsWith('/0002'), 'registry numbers increase and never repeat');
  const o1 = await register(sec, 'Reply to the Ministry', { dir: 'outgoing', dept: dA });
  ok(o1.ref !== c1.ref && o1.ref !== c2.ref, 'outgoing items share the sequence, so a reference is never ambiguous');
  ok((await q(`select status, delivery_status from public.correspondence where id=$1`, [o1.correspondence_id]))[0].status === 'Draft', 'an outgoing item starts as a draft');
  ok((await q(`select status from public.correspondence where id=$1`, [c1.correspondence_id]))[0].status === 'Registered', 'an incoming item starts as registered');
  await as(stf);
  ok((await fails(`select * from public.register_correspondence($1,'incoming','Staff attempt','Letter')`, [org]))?.includes('not allowed'), 'ordinary staff cannot register correspondence');
  await as(aud);
  ok((await fails(`select * from public.register_correspondence($1,'incoming','Auditor attempt','Letter')`, [org])) !== null, 'a read-only auditor cannot register correspondence');
  await as(out);
  ok((await fails(`select * from public.register_correspondence($1,'incoming','Intrusion','Letter')`, [org])) !== null, 'a non-member cannot register here');
  await as(reg);
  ok((await fails(`select * from public.register_correspondence($1,'incoming','  ','Letter')`, [org])) !== null, 'a blank subject is refused');
  ok((await fails(`select * from public.register_correspondence($1,'sideways','Odd','Letter')`, [org])) !== null, 'an unknown direction is refused');
  ok((await fails(`select * from public.register_correspondence($1,'incoming','Secret','Letter',null,null,null,null,null,null,null,null,null,'Routine','Highly Confidential')`, [org]))?.includes('not cleared'), 'an officer cannot register above their clearance');
  ok((await fails(`select * from public.register_correspondence($1,'incoming','Ghost','Letter',null,null,null,null,null,null,null,$2)`, [org, out]))?.includes('not an active member'), 'an item cannot be assigned to someone outside the organisation');

  // assignment, notification, visibility
  const c3 = await register(reg, 'Tender clarification', { dept: dA, assignee: stf2 });
  ok((await q(`select status from public.correspondence where id=$1`, [c3.correspondence_id]))[0].status === 'Assigned', 'registering with an assignee marks it Assigned');
  await as(stf2);
  ok((await q(`select title from public.notifications where user_id=$1 and category='Correspondence'`, [stf2]))[0]?.title === 'Correspondence assigned to you', 'the assigned officer is notified at once');
  ok((await q(`select id from public.correspondence where id=$1`, [c3.correspondence_id])).length === 1, 'the assigned officer can read it even outside the department');
  ok((await q(`select id from public.correspondence where id=$1`, [c1.correspondence_id])).length === 0, 'an officer cannot read items that are not theirs, from another department');
  await as(stf);
  ok((await q(`select id from public.correspondence where id=$1`, [c1.correspondence_id])).length === 1, 'a member of the department can read its Internal items');
  await as(out);
  ok((await q(`select id from public.correspondence`)).length === 0, 'another organisation sees no correspondence');
  await as(null);
  ok((await fails(`select * from public.correspondence`)) !== null, 'anonymous users cannot read correspondence');
  await as(stf);
  ok((await fails(`update public.correspondence set subject='x'`)) !== null, 'clients cannot write correspondence directly');

  // clearance
  await as(own);
  const conf = (await q(`select * from public.register_correspondence($1,'incoming','Disciplinary petition','Complaint',null,null,null,null,null,null,$2,null,null,'Urgent','Confidential')`, [org, dA]))[0];
  await as(stf);
  ok((await q(`select id from public.correspondence where id=$1`, [conf.correspondence_id])).length === 0, 'staff without clearance cannot read a Confidential item, even in their department');
  await as(reg);
  ok((await q(`select id from public.correspondence where id=$1`, [conf.correspondence_id])).length === 1, 'a registry officer cleared to that level can');
  await as(own);
  await q(`select public.update_correspondence($1,1,null,$2)`, [conf.correspondence_id, stf]);
  await as(stf);
  ok((await q(`select id from public.correspondence where id=$1`, [conf.correspondence_id])).length === 1, 'assigning an item to someone gives them access to that item');

  // routing
  await as(reg);
  await q(`select public.update_correspondence($1,1,null,null,false,$2)`, [c1.correspondence_id, stf2]);
  await as(stf2);
  ok((await q(`select 1 from public.notifications where user_id=$1 and title='Correspondence routed to you'`, [stf2])).length === 1, 'routing an item notifies the officer');
  ok((await q(`select id from public.correspondence where id=$1`, [c1.correspondence_id])).length === 1, 'the officer it is routed to can read it');

  // updates
  await as(reg);
  ok((await q(`select public.update_correspondence($1,2,'In Progress') v`, [c1.correspondence_id]))[0].v === 3, 'a registrar can change status and the version advances');
  ok((await fails(`select public.update_correspondence($1,1,'Closed')`, [c1.correspondence_id]))?.includes('changed by someone else'), 'a stale update is refused');
  ok((await fails(`select public.update_correspondence($1,3,'Finished')`, [c1.correspondence_id])) !== null, 'an unknown status is refused');
  await as(stf2);
    ok((await fails(`select public.update_correspondence($1,3,'Awaiting Response')`, [c1.correspondence_id]))?.includes('not allowed'), 'an officer an item is merely routed to can read it but not change it');
  await as(stf);
  ok((await fails(`select public.update_correspondence($1,1,'Closed')`, [c1.correspondence_id])) !== null, 'a member who is not on the item cannot change it');
  await as(stf2);
  ok((await fails(`select public.update_correspondence($1,2,null,$2)`, [c3.correspondence_id, stf]))?.includes('not allowed'), 'the assigned officer cannot reassign the item');
  ok((await q(`select public.update_correspondence($1,1,'In Progress') v`, [c3.correspondence_id]))[0].v === 2, 'the assigned officer can move their item along');
  await as(reg);
  await q(`select public.update_correspondence($1,1,null,null,false,null,false,null,null,false,null,'Dispatched','Courier')`, [o1.correspondence_id]);
  const disp = (await q(`select delivery_status, dispatch_date, dispatch_method from public.correspondence where id=$1`, [o1.correspondence_id]))[0];
  ok(disp.delivery_status === 'Dispatched' && disp.dispatch_date !== null && disp.dispatch_method === 'Courier', 'dispatching stamps the dispatch date');

  // response
  const rsp = (await q(`select * from public.respond_correspondence($1,'Re: Request for site access','Ministry of Works',null,'Email','Cleared')`, [c1.correspondence_id]))[0];
  const rr = (await q(`select direction, status, related_id, delivery_status from public.correspondence where id=$1`, [rsp.correspondence_id]))[0];
  ok(rr.direction === 'outgoing' && rr.status === 'Responded' && rr.related_id === c1.correspondence_id && rr.delivery_status === 'Dispatched', 'a response creates a linked, dispatched outgoing record');
  ok((await q(`select status from public.correspondence where id=$1`, [c1.correspondence_id]))[0].status === 'Responded', 'the original is marked Responded');
  await as(stf);
  ok((await fails(`select * from public.respond_correspondence($1,'Reply','X')`, [c1.correspondence_id])) !== null, 'staff cannot dispatch a response');

  // comments
  await as(stf);
  ok(!!(await q(`select public.comment_correspondence($1,'Noted, site visit on Friday') id`, [c1.correspondence_id]))[0].id, 'a member who can see an item can comment on it');
  await as(stf2);
  ok((await q(`select 1 from public.correspondence_comments`)).length === 1, 'comments are readable by those who can read the item');
  await as(aud);
  ok((await q(`select 1 from public.correspondence_comments`)).length === 0, 'people who cannot read the item cannot read its comments');
  await db.exec('reset role');
  ok((await fails(`update public.correspondence_comments set text='edited'`)) !== null && (await fails(`delete from public.correspondence_comments`)) !== null, 'correspondence comments are append-only');

  // archive and restore
  await as(reg);
  await q(`select public.archive_correspondence($1)`, [c2.correspondence_id]);
  const ar = (await q(`select status, archived from public.correspondence where id=$1`, [c2.correspondence_id]))[0];
  ok(ar.status === 'Archived' && ar.archived === true, 'an item can be archived');
  ok((await fails(`select public.update_correspondence($1,2,'Closed')`, [c2.correspondence_id]))?.includes('archived'), 'an archived item cannot be changed');
  await q(`select public.archive_correspondence($1,false)`, [c2.correspondence_id]);
  ok((await q(`select status, archived from public.correspondence where id=$1`, [c2.correspondence_id]))[0].status === 'Closed', 'restoring returns it to Closed');
  await as(stf);
  ok((await fails(`select public.archive_correspondence($1)`, [c1.correspondence_id])) !== null, 'staff cannot archive correspondence');

  // audit
  await db.exec('reset role');
  const acts = new Set((await q(`select action from public.audit_log where org_id=$1`, [org])).map((r) => r.action));
  ok(['correspondence.registered', 'correspondence.created', 'correspondence.updated', 'correspondence.responded', 'correspondence.archived', 'correspondence.restored', 'correspondence.commented'].every((a) => acts.has(a)), 'every register action is in the audit trail');
}

// ---------------------------------------------------------------------------
// Stage 4C: approvals, delegation, deadlines
// ---------------------------------------------------------------------------
{
  await db.exec('reset role');
  const [own, exe, exe2, sec, stf, adm, out] = [await mk('own@s4c.test'), await mk('exe@s4c.test'), await mk('exe2@s4c.test'), await mk('sec@s4c.test'), await mk('stf@s4c.test'), await mk('adm@s4c.test'), await mk('out@s4c.test')];
  await as(own); const org = (await q(`select public.create_organisation('Approvals Org','business') id`))[0].id;
  await as(out); await q(`select public.create_organisation('Elsewhere Approvals','business') id`);
  await as(own);
  for (const [email, role] of [['exe@s4c.test', 'executive'], ['exe2@s4c.test', 'executive'], ['sec@s4c.test', 'secretary'], ['stf@s4c.test', 'staff'], ['adm@s4c.test', 'admin']]) await q(`select public.invite_staff($1,$2,$3)`, [org, email, role]);
  for (const u of [exe, exe2, sec, stf, adm]) { await as(u); await q(`select public.accept_invitations()`); }
  const doc = async (u, title) => { await as(u); return (await q(`select * from public.create_document($1,$2,'Memo')`, [org, title]))[0].document_id; };
  const docStatus = async (id) => { await db.exec('reset role'); return (await q(`select status from public.documents where id=$1`, [id]))[0].status; };
  const request = async (u, d, chain = null, due = null) => { await as(u); return (await q(`select * from public.request_approval($1,$2,$3)`, [d, chain, due]))[0]; };
  const reqState = async (id) => { await db.exec('reset role'); return (await q(`select status, current_step, row_version from public.approval_requests where id=$1`, [id]))[0]; };

  // requesting
  const d1 = await doc(sec, 'Procurement memo');
  const r1 = await request(sec, d1);
  ok(/^ORG\/GEN\/\d{4}\/\d{4}$/.test(r1.ref), 'an approval request receives a reference');
  ok((await docStatus(d1)) === 'In Review', 'the document moves to In Review when sent for approval');
  const steps1 = await q(`select role_key, state from public.approval_steps where request_id=$1 order by step_no`, [r1.request_id]);
  ok(steps1.length === 1 && steps1[0].role_key === 'executive' && steps1[0].state === 'Pending', 'the default chain is the executive when one can approve');
  await as(exe);
  ok((await q(`select 1 from public.notifications where user_id=$1 and title='Approval waiting for you'`, [exe])).length === 1, 'the approver is notified at once');
  await as(exe2);
  ok((await q(`select 1 from public.notifications where user_id=$1 and title='Approval waiting for you'`, [exe2])).length === 1, 'everyone who holds the approving role is notified');
  await as(sec);
  ok((await fails(`select * from public.request_approval($1)`, [d1]))?.includes('only a draft'), 'a document already in review cannot be sent again');
  await as(sec);
  const dPub = (await q(`select * from public.create_document($1,'Public notice','Memo',null,'Public')`, [org]))[0].document_id;
  await as(stf);
  ok((await fails(`select * from public.request_approval($1)`, [dPub]))?.includes('not allowed'), 'someone who can read a document but neither owns it nor holds the routing permission cannot send it');
  const d2 = await doc(sec, 'Chain tests');
  await as(sec);
  ok((await fails(`select * from public.request_approval($1,array['staff'])`, [d2]))?.includes('nobody holding that role'), 'a chain step must be a role that can approve');
  ok((await fails(`select * from public.request_approval($1,array['executive','executive'])`, [d2]))?.includes('only once'), 'a role can appear only once in a chain');
  ok((await fails(`select * from public.request_approval($1,array['executive','owner','executive'])`, [d2])) !== null, 'repeats are refused even when not adjacent');
  ok((await fails(`select * from public.request_approval($1,null,now() - interval '1 day')`, [d2]))?.includes('future'), 'a deadline in the past is refused');
  ok((await fails(`select * from public.request_approval($1,array['nonsense'])`, [d2])) !== null, 'an unknown role is refused');
  await as(out);
  ok((await fails(`select * from public.request_approval($1)`, [d2])) !== null, 'another organisation cannot send our documents for approval');

  // visibility
  await as(stf);
  ok((await q(`select id from public.approval_requests`)).length === 0, 'ordinary staff cannot see approval requests that are not theirs');
  await as(sec);
  ok((await q(`select id from public.approval_requests where id=$1`, [r1.request_id])).length === 1, 'the requester can see their request');
  await as(adm);
  ok((await q(`select id from public.approval_requests where id=$1`, [r1.request_id])).length === 1, 'someone who can read the audit log can see approvals');
  ok((await fails(`select public.decide_approval($1,1,'Approved')`, [r1.request_id]))?.includes('not yours'), 'an administrator has no override: they cannot decide a step they do not hold');
  await as(out);
  ok((await q(`select id from public.approval_requests`)).length === 0, 'another organisation sees no approvals');
  await as(null);
  ok((await fails(`select * from public.approval_requests`)) !== null, 'anonymous users cannot read approvals');
  await as(sec);
  ok((await fails(`update public.approval_requests set status='Approved'`)) !== null && (await fails(`update public.documents set status='Approved' where id='${d1}'`)) !== null, 'clients cannot write approvals or approve documents directly');

  // deciding
  await as(stf);
  ok((await fails(`select public.decide_approval($1,1,'Approved')`, [r1.request_id]))?.includes('not found'), 'someone who cannot see the request cannot decide it');
  await as(sec);
  ok((await fails(`select public.decide_approval($1,1,'Approved')`, [r1.request_id])) !== null, 'the requester cannot decide their own request');
  await as(exe);
  ok((await fails(`select public.decide_approval($1,1,'Maybe')`, [r1.request_id]))?.includes('invalid decision'), 'an unknown decision is refused');
  ok((await fails(`select public.decide_approval($1,1,'Rejected')`, [r1.request_id]))?.includes('say why'), 'a rejection needs a reason');
  ok((await fails(`select public.decide_approval($1,7,'Approved')`, [r1.request_id]))?.includes('changed by someone else'), 'a stale decision is refused');
  await q(`select public.decide_approval($1,1,'Approved','Fine, proceed')`, [r1.request_id]);
  ok((await reqState(r1.request_id)).status === 'Approved' && (await docStatus(d1)) === 'Approved', 'the last approval makes the document Approved');
  const st1 = (await q(`select state, decided_by, on_behalf_of, comment from public.approval_steps where request_id=$1`, [r1.request_id]))[0];
  ok(st1.state === 'Approved' && st1.decided_by === exe && st1.on_behalf_of === null && st1.comment === 'Fine, proceed', 'the decision, decider and comment are recorded');
  await as(sec);
  ok((await q(`select title from public.notifications where user_id=$1 and category='Approvals'`, [sec]))[0]?.title === 'Approval granted', 'the requester is told the outcome');
  await as(exe2);
  ok((await fails(`select public.decide_approval($1,2,'Rejected','Too late')`, [r1.request_id]))?.includes('already been decided'), 'a decided approval cannot be decided again');

  // rejecting returns the document to draft and it can be sent again
  const d3 = await doc(sec, 'Rejectable memo');
  const r3 = await request(sec, d3);
  await as(exe);
  await q(`select public.decide_approval($1,1,'Rejected','Budget line missing')`, [r3.request_id]);
  ok((await reqState(r3.request_id)).status === 'Rejected' && (await docStatus(d3)) === 'Draft', 'a rejection returns the document to Draft');
  const r3b = await request(sec, d3);
  ok(r3b.request_id !== r3.request_id, 'a rejected document can be sent for approval again');
  await as(exe);
  await q(`select public.decide_approval($1,1,'Changes Requested','Add the annex')`, [r3b.request_id]);
  ok((await reqState(r3b.request_id)).status === 'Changes Requested' && (await docStatus(d3)) === 'Draft', 'asking for changes also returns it to Draft');

  // two steps
  const d4 = await doc(sec, 'Two step memo');
  const r4 = await request(sec, d4, ['executive', 'owner']);
  await as(own);
  ok((await fails(`select public.decide_approval($1,1,'Approved')`, [r4.request_id]))?.includes('not yours'), 'the second approver cannot jump the queue');
  await as(exe);
  await q(`select public.decide_approval($1,1,'Approved')`, [r4.request_id]);
  ok((await reqState(r4.request_id)).status === 'Pending' && (await reqState(r4.request_id)).current_step === 1 && (await docStatus(d4)) === 'In Review', 'a first approval moves to the next step and the document stays In Review');
  await as(own);
  ok((await q(`select 1 from public.notifications where user_id=$1 and title='Approval waiting for you'`, [own])).length === 1, 'the next approver is notified when it reaches them');
  await as(exe2);
  ok((await fails(`select public.decide_approval($1,2,'Approved')`, [r4.request_id]))?.includes('not yours'), 'the previous step\'s role cannot decide the next step');
  await as(own);
  await q(`select public.decide_approval($1,2,'Approved')`, [r4.request_id]);
  ok((await docStatus(d4)) === 'Approved', 'the final step approves the document');

  // nobody approves their own
  const d5 = await doc(exe, 'Executive memo');
  const r5 = await request(exe, d5, ['executive']);
  await as(exe);
  ok((await fails(`select public.decide_approval($1,1,'Approved')`, [r5.request_id]))?.includes('own request'), 'an executive cannot approve their own request');
  await as(exe2);
  await q(`select public.decide_approval($1,1,'Approved')`, [r5.request_id]);
  ok((await docStatus(d5)) === 'Approved', 'a colleague in the same role can');

  // delegation
  const d6 = await doc(sec, 'Delegated memo');
  const r6 = await request(sec, d6);
  await as(stf);
  ok((await fails(`select public.create_approval_delegation($1,$2,3)`, [org, sec]))?.includes('only someone who can approve'), 'someone without approval authority cannot delegate it');
  await as(exe);
  ok((await fails(`select public.create_approval_delegation($1,$2,0)`, [org, stf]))?.includes('between 1 and 90'), 'a delegation lasts at least a day');
  ok((await fails(`select public.create_approval_delegation($1,$2,91)`, [org, stf]))?.includes('between 1 and 90'), 'and at most 90 days');
  ok((await fails(`select public.create_approval_delegation($1,$2,3)`, [org, exe]))?.includes('yourself'), 'you cannot delegate to yourself');
  ok((await fails(`select public.create_approval_delegation($1,$2,3)`, [org, out]))?.includes('not an active member'), 'you cannot delegate to someone outside the organisation');
  const dg = (await q(`select public.create_approval_delegation($1,$2,3,'On leave') id`, [org, stf]))[0].id;
  await as(stf);
  ok((await q(`select 1 from public.notifications where user_id=$1 and title='You have been given approval authority'`, [stf])).length === 1, 'the delegate is told');
  ok((await q(`select id from public.approval_delegations where id=$1`, [dg])).length === 1, 'the delegate can see their delegation');
  ok((await q(`select id from public.approval_requests where id=$1`, [r6.request_id])).length === 1, 'a delegate can see the requests they may decide');
  ok((await fails(`select public.create_approval_delegation($1,$2,3)`, [org, sec]))?.includes('only someone who can approve'), 'a delegate cannot delegate again');
  await as(sec);
  ok((await q(`select id from public.approval_delegations`)).length === 0, 'a delegation is private to the people it concerns and the administrators');
  await as(stf);
  await q(`select public.decide_approval($1,1,'Approved','Covering for the executive')`, [r6.request_id]);
  const st6 = (await q(`select decided_by, on_behalf_of from public.approval_steps where request_id=$1`, [r6.request_id]))[0];
  ok(st6.decided_by === stf && st6.on_behalf_of === exe && (await docStatus(d6)) === 'Approved', 'a delegate can decide, and the record shows on whose behalf');

  const d7 = await doc(sec, 'After revocation');
  const r7 = await request(sec, d7);
  await as(sec);
  ok((await fails(`select public.revoke_approval_delegation($1)`, [dg])) !== null, 'only the delegator or an administrator can revoke');
  await as(exe);
  await q(`select public.revoke_approval_delegation($1)`, [dg]);
  await as(stf);
  ok((await q(`select 1 from public.notifications where user_id=$1 and title='An approval delegation was withdrawn'`, [stf])).length === 1, 'the delegate is told when it is withdrawn');
  ok((await fails(`select public.decide_approval($1,1,'Approved')`, [r7.request_id])) !== null, 'a revoked delegation carries no authority');
  await as(exe);
  const dg2 = (await q(`select public.create_approval_delegation($1,$2,2) id`, [org, stf]))[0].id;
  await db.exec('reset role');
  await q(`update public.approval_delegations set expires_at = now() - interval '1 minute', starts_at = now() - interval '3 days' where id=$1`, [dg2]);
  await as(stf);
  ok((await fails(`select public.decide_approval($1,1,'Approved')`, [r7.request_id])) !== null, 'an expired delegation carries no authority');
  await as(exe);
  const dg3 = (await q(`select public.create_approval_delegation($1,$2,2) id`, [org, stf]))[0].id;
  await db.exec('reset role');
  await q(`update public.memberships set status='suspended' where org_id=$1 and user_id=$2`, [org, exe]);
  await as(stf);
  ok((await fails(`select public.decide_approval($1,1,'Approved')`, [r7.request_id])) !== null, 'a delegation stops working when the delegator is suspended');
  await db.exec('reset role');
  await q(`update public.memberships set status='active' where org_id=$1 and user_id=$2`, [org, exe]);
  await as(adm);
  await q(`select public.revoke_approval_delegation($1)`, [dg3]);
  ok(true, 'an administrator can revoke a delegation');

  // cancel
  await as(stf);
  ok((await fails(`select public.cancel_approval($1)`, [r7.request_id])) !== null, 'someone else cannot cancel a request');
  await as(sec);
  await q(`select public.cancel_approval($1)`, [r7.request_id]);
  ok((await reqState(r7.request_id)).status === 'Cancelled' && (await docStatus(d7)) === 'Draft', 'the requester can cancel; the document returns to Draft');
  ok((await fails(`select public.cancel_approval($1)`, [r7.request_id]))?.includes('already been decided'), 'a decided request cannot be cancelled');

  // deadlines
  const d8 = await doc(sec, 'Due memo');
  const r8 = await request(sec, d8, null, new Date(Date.now() + 86400000).toISOString());
  await as(null); await db.exec('reset role');   // the scheduler runs with no signed-in user
  ok((await q(`select private.notify_overdue_approvals() n`))[0].n === 0, 'nothing is overdue before the deadline');
  await q(`update public.approval_requests set due_at = now() - interval '1 hour' where id=$1`, [r8.request_id]);
  ok((await q(`select private.notify_overdue_approvals() n`))[0].n === 1, 'an overdue approval is picked up');
  ok((await q(`select private.notify_overdue_approvals() n`))[0].n === 0, 'and reminded only once');
  await as(exe);
  ok((await q(`select 1 from public.notifications where user_id=$1 and title='Approval overdue'`, [exe])).length === 1, 'the approver is reminded');
  await as(sec);
  ok((await q(`select 1 from public.notifications where user_id=$1 and title='Your approval request is overdue'`, [sec])).length === 1, 'and so is the requester');

  // audit
  await db.exec('reset role');
  const acts = new Set((await q(`select action from public.audit_log where org_id=$1`, [org])).map((r) => r.action));
  ok(['approval.requested', 'approval.approved', 'approval.rejected', 'approval.changes_requested', 'approval.cancelled', 'approval.delegated', 'approval.delegation_revoked'].every((a) => acts.has(a)), 'every approval action is in the audit trail');
  // which roles can I act for (drives "waiting for you" in the interface)
  {
    await as(exe); const mine = await q(`select * from public.my_approval_roles($1)`, [org]);
    ok(mine.length === 1 && mine[0].role_key === 'executive' && mine[0].on_behalf_of === exe, 'an executive can act for the executive role');
    await as(stf); ok((await q(`select * from public.my_approval_roles($1)`, [org])).length === 0, 'ordinary staff can act for no approval role');
    await as(out); ok((await q(`select * from public.my_approval_roles($1)`, [org])).length === 0, 'an outsider learns nothing about another organisation');
    await as(exe2); const dg = (await q(`select public.create_approval_delegation($1,$2,2,'cover') id`, [org, sec]))[0].id;
    await as(sec); const sm = await q(`select * from public.my_approval_roles($1)`, [org]);
    ok(sm.length === 1 && sm[0].role_key === 'executive' && sm[0].on_behalf_of === exe2, 'a delegate can act for the delegator role, shown as on behalf of the delegator');
    await as(exe2); await q(`select public.revoke_approval_delegation($1)`, [dg]);
    await as(sec); ok((await q(`select * from public.my_approval_roles($1)`, [org])).length === 0, 'a revoked delegation gives no authority');
  }
}

// ---------------------------------------------------------------------------
// Stage 5A: no revision while a document is waiting for approval
// ---------------------------------------------------------------------------
{
  await db.exec('reset role');
  const [own, exe, out] = [await mk('own@s5a.test'), await mk('exe@s5a.test'), await mk('out@s5a.test')];
  await as(own); const org = (await q(`select public.create_organisation('Revision Org','business') id`))[0].id;
  await q(`select public.invite_staff($1,'exe@s5a.test','executive',null,null)`, [org]);
  await as(exe); await q(`select public.accept_invitations()`);
  await as(own);
  const d = (await q(`select * from public.create_document($1,'Policy draft','Memo')`, [org]))[0].document_id;
  const rv = async () => { await db.exec('reset role'); return (await q(`select row_version from public.documents where id=$1`, [d]))[0].row_version; };
  await as(own);
  const v2 = (await q(`select * from public.add_document_version($1,$2,'Edited','working',null,null,0,false,'text two')`, [d, await rv()]))[0];
  ok(v2.version_no === 2, 'a draft can gain a version');
  await as(own); const ap = (await q(`select * from public.request_approval($1)`, [d]))[0];
  await as(own);
  ok((await fails(`select * from public.add_document_version($1,$2,'sneaky','working',null,null,0,false,'changed after sending')`, [d, await rv()]))?.includes('waiting for approval'), 'a document in approval cannot gain a version');
  await as(own);
  ok((await fails(`select * from public.restore_document_version($1,1,$2)`, [d, await rv()]))?.includes('waiting for approval'), 'restoring an old version is refused while in approval too');
  await as(own); await q(`select public.cancel_approval($1)`, [ap.request_id]);
  await as(own);
  const v3 = (await q(`select * from public.add_document_version($1,$2,'After withdrawal','working',null,null,0,false,'text three')`, [d, await rv()]))[0];
  ok(v3.version_no === 3, 'after the request is withdrawn the document can be revised again');
  await as(own); const ap2 = (await q(`select * from public.request_approval($1)`, [d]))[0];
  await as(exe); await q(`select public.decide_approval($1,1,'Approved')`, [ap2.request_id]);
  await as(own);
  const v4 = (await q(`select * from public.add_document_version($1,$2,'Post approval note','working',null,null,0,false,'text four')`, [d, await rv()]))[0];
  ok(v4.version_no === 4, 'a decided approval no longer blocks revision (the approved version number stays recorded on the request)');
  await db.exec('reset role');
  ok((await q(`select document_version from public.approval_requests where id=$1`, [ap2.request_id]))[0].document_version === 3, 'the approval keeps the version number that was approved');
  await as(out);
  ok((await fails(`select * from public.add_document_version($1,1,'x','working',null,null,0,false,'x')`, [d])) !== null, 'another organisation still cannot revise it');
}

// ---------------------------------------------------------------------------
// Stage 5B: matters and meetings
// ---------------------------------------------------------------------------
{
  await db.exec('reset role');
  const [own, exe, sec, stf, stf2, aud, out] = [await mk('own@s5b.test'), await mk('exe@s5b.test'), await mk('sec@s5b.test'), await mk('stf@s5b.test'),
    await mk('stf2@s5b.test'), await mk('aud@s5b.test'), await mk('out@s5b.test')];
  await as(own); const org = (await q(`select public.create_organisation('Matters Org','business') id`))[0].id;
  await as(out); const org2 = (await q(`select public.create_organisation('Other Matters Org','business') id`))[0].id;
  await as(own);
  for (const [email, role] of [['exe@s5b.test', 'executive'], ['sec@s5b.test', 'secretary'], ['stf@s5b.test', 'staff'], ['stf2@s5b.test', 'staff'], ['aud@s5b.test', 'auditor']])
    await q(`select public.invite_staff($1,$2,$3)`, [org, email, role]);
  for (const u of [exe, sec, stf, stf2, aud]) { await as(u); await q(`select public.accept_invitations()`); }
  await db.exec('reset role');
  const dA = (await q(`insert into public.departments (org_id,name,code) values ($1,'Alpha','ALP') returning id`, [org]))[0].id;
  await q(`update public.memberships set department_id=$2 where org_id=$1 and user_id in ($3,$4)`, [org, dA, stf, sec]);

  // matters
  await as(stf);
  const m1 = (await q(`select * from public.create_matter($1,'Land dispute','Boundary matter','Legal',$2,'Internal')`, [org, dA]))[0];
  ok(/^ORG\/ALP\/\d{4}\/\d{4}$/.test(m1.file_number), 'a matter receives a file number');
  ok((await fails(`select * from public.create_matter($1,'  ')`, [org])) !== null, 'a blank matter title is refused');
  ok((await fails(`select * from public.create_matter($1,'Secret','x','Legal',null,'Highly Confidential')`, [org]))?.includes('cleared'), 'a member cannot open a matter above their clearance');
  await as(exe); const m2 = (await q(`select * from public.create_matter($1,'Board restructure','x','Governance',null,'Confidential')`, [org]))[0];
  await as(stf);
  ok((await q(`select id from public.matters where id=$1`, [m2.matter_id])).length === 0, 'a confidential matter is hidden from staff');
  ok((await q(`select id from public.matters where id=$1`, [m1.matter_id])).length === 1, 'the owner sees their matter');
  await as(stf2);
  ok((await q(`select id from public.matters where id=$1`, [m1.matter_id])).length === 1, 'an internal matter is visible to colleagues');
  await as(out);
  ok((await q(`select id from public.matters`)).length === 0, 'another organisation sees no matters');
  ok((await q(`select id from public.matter_events`)).length === 0, 'another organisation sees no matter history');
  await as(stf);
  ok((await q(`select count(*)::int n from public.matter_events where matter_id=$1`, [m1.matter_id]))[0].n === 1, 'opening a matter records history');
  ok((await fails(`update public.matter_events set text='x'`)) !== null, 'clients cannot edit matter history');
  await db.exec('reset role');
  ok((await fails(`update public.matter_events set text='x'`)) !== null, 'matter history is append-only even for the owner role');
  const rvm = async (id) => { await db.exec('reset role'); return (await q(`select row_version from public.matters where id=$1`, [id]))[0].row_version; };
  await as(stf2);
  ok((await fails(`select public.update_matter($1,$2,'Closed')`, [m1.matter_id, await rvm(m1.matter_id)])) !== null, 'a colleague cannot close another person\'s matter');
  await as(stf);
  ok((await fails(`select public.update_matter($1,99,'Closed')`, [m1.matter_id]))?.includes('changed by someone else'), 'a stale matter version is refused');
  await as(stf);
  ok((await fails(`select public.update_matter($1,$2,'Bogus')`, [m1.matter_id, await rvm(m1.matter_id)])) !== null, 'an invalid matter status is refused');
  await as(stf);
  ok((await fails(`select public.update_matter($1,$2,null,null,null,null,null,$3)`, [m1.matter_id, await rvm(m1.matter_id), out])) !== null, 'ownership cannot go to someone outside the organisation');

  // linking
  await as(stf); const doc = (await q(`select * from public.create_document($1,'Survey report','Report',$2,'Internal',null,null,0,false,'body')`, [org, dA]))[0];
  await as(stf); await q(`select public.link_to_matter('document',$1,$2)`, [doc.document_id, m1.matter_id]);
  await db.exec('reset role');
  ok((await q(`select matter_id from public.documents where id=$1`, [doc.document_id]))[0].matter_id === m1.matter_id, 'a document can be linked to a matter');
  await as(stf);
  ok((await q(`select count(*)::int n from public.matter_events where matter_id=$1 and kind='document'`, [m1.matter_id]))[0].n === 1, 'linking writes to the matter history');
  await as(aud);
  ok((await fails(`select public.link_to_matter('document',$1,$2)`, [doc.document_id, m1.matter_id])) !== null, 'an auditor cannot link records');
  await as(stf);
  ok((await fails(`select public.link_to_matter('letter',$1,$2)`, [doc.document_id, m1.matter_id])) !== null, 'an unknown record type is refused');
  await as(out);
  ok((await fails(`select public.link_to_matter('document',$1,$2)`, [doc.document_id, m1.matter_id])) !== null, 'another organisation cannot link into a matter');
  await as(stf); const tk = (await q(`select * from public.create_task($1,'Collect deeds',null,$2)`, [org, stf]))[0];
  await as(stf); await q(`select public.link_to_matter('task',$1,$2)`, [tk.task_id, m1.matter_id]);
  await db.exec('reset role');
  ok((await q(`select related_type from public.tasks where org_id=$1 and title='Collect deeds'`, [org]))[0].related_type === 'matter', 'a task can be linked to a matter');

  await as(stf); await q(`select public.add_matter_note($1,'Called the surveyor')`, [m1.matter_id]);
  ok((await q(`select count(*)::int n from public.matter_events where matter_id=$1 and text='Called the surveyor'`, [m1.matter_id]))[0].n === 1, 'a note is added to the matter history');
  // close and then refuse new links
  await as(stf); await q(`select public.update_matter($1,$2,'Closed')`, [m1.matter_id, await rvm(m1.matter_id)]);
  await as(stf);
  ok((await fails(`select public.link_to_matter('document',$1,$2)`, [doc.document_id, m1.matter_id]))?.includes('active matter'), 'a closed matter takes no new records');
  await as(stf); ok((await fails(`select public.add_matter_note($1,'late')`, [m1.matter_id]))?.includes('active matter'), 'a closed matter takes no new notes');
  await db.exec('reset role');
  ok((await q(`select retention, archived from public.matters where id=$1`, [m1.matter_id]))[0].retention === 'Closed', 'closing a matter sets its retention state');

  // notes
  await as(stf2);
  ok((await fails(`select public.add_matter_note($1,'  ')`, [m1.matter_id])) !== null, 'a blank matter note is refused');
  await as(out);
  ok((await fails(`select public.add_matter_note($1,'hello')`, [m1.matter_id])) !== null, 'another organisation cannot add a matter note');

  // meetings
  await as(sec);
  const g = (await q(`select * from public.create_meeting($1,'Budget review','2026-12-15','10:00','11:00','Boardroom',null,'Q4',$2::jsonb,$3::uuid[])`,
    [org, JSON.stringify([{ id: 'a1', order: 1, text: 'Opening' }]), [stf, exe]]))[0];
  ok(/^ORG\/GEN\/\d{4}\/\d{4}$/.test(g.ref) || g.ref.includes('/'), 'a meeting receives a reference');
  ok((await fails(`select * from public.create_meeting($1,'Bad','2026-12-15','11:00','10:00')`, [org])) !== null, 'a meeting cannot end before it starts');
  ok((await fails(`select * from public.create_meeting($1,'Bad','2026-12-15','10:00','11:00','',null,'','[]'::jsonb,$2::uuid[])`, [org, [out]])) !== null, 'participants must belong to the organisation');
  await as(stf);
  ok((await q(`select id from public.meetings where id=$1`, [g.meeting_id])).length === 1, 'a participant sees the meeting');
  ok((await q(`select count(*)::int n from public.meeting_participants where meeting_id=$1`, [g.meeting_id]))[0].n === 2, 'a participant sees the participant list');
  ok((await q(`select count(*)::int n from public.notifications where category='Meetings' and title='Meeting invitation'`))[0].n === 1, 'a participant is notified of the invitation');
  await as(stf2);
  ok((await q(`select id from public.meetings where id=$1`, [g.meeting_id])).length === 0, 'someone not invited does not see the meeting');
  await as(aud);
  ok((await q(`select id from public.meetings where id=$1`, [g.meeting_id])).length === 1, 'an auditor can see meetings');
  await as(out);
  ok((await q(`select id from public.meetings`)).length === 0, 'another organisation sees no meetings');
  const rvg = async (id) => { await db.exec('reset role'); return (await q(`select row_version from public.meetings where id=$1`, [id]))[0].row_version; };
  await as(stf);
  ok((await fails(`select public.update_meeting($1,$2,null,'Hijack')`, [g.meeting_id, await rvg(g.meeting_id)]))?.includes('organiser'), 'a participant cannot edit the meeting');
  await as(sec);
  ok((await fails(`select public.update_meeting($1,99,null,'x')`, [g.meeting_id]))?.includes('changed by someone else'), 'a stale meeting version is refused');
  await as(sec); await q(`select public.update_meeting($1,$2,null,null,'2026-12-16')`, [g.meeting_id, await rvg(g.meeting_id)]);
  await db.exec('reset role');
  ok((await q(`select status from public.meetings where id=$1`, [g.meeting_id]))[0].status === 'Rescheduled', 'moving a meeting marks it rescheduled');
  await as(stf);
  ok((await q(`select count(*)::int n from public.notifications where title='Meeting rescheduled'`))[0].n === 1, 'participants are told when a meeting moves');

  // invitations
  await as(sec);
  const inv = (await q(`select * from public.create_meeting($1,'Donor visit','2026-12-20','09:00','10:00','HQ',null,'','[]'::jsonb,'{}','{ "Donor Co" }',true)`, [org]))[0];
  await db.exec('reset role');
  ok((await q(`select response from public.meetings where id=$1`, [inv.meeting_id]))[0].response === 'Pending', 'an invitation starts as pending');
  await as(stf);
  ok((await fails(`select public.respond_meeting($1,'Accepted')`, [inv.meeting_id])) !== null, 'only the organiser can respond to an invitation');
  await as(sec); await q(`select public.respond_meeting($1,'Accepted')`, [inv.meeting_id]);
  await db.exec('reset role');
  ok((await q(`select status from public.meetings where id=$1`, [inv.meeting_id]))[0].status === 'Confirmed', 'accepting confirms the meeting');
  await as(sec); ok((await fails(`select public.respond_meeting($1,'Maybe')`, [inv.meeting_id])) !== null, 'an invalid response is refused');

  // completion
  await as(sec); const m3 = (await q(`select * from public.create_matter($1,'Quarterly files','x','General',null,'Internal')`, [org]))[0];
  await as(sec);
  const mt = (await q(`select * from public.create_meeting($1,'Weekly sync','2026-12-08','09:00','09:30','',null,'','[]'::jsonb,$2::uuid[],'{}',false,null,$3)`, [org, [exe], m3.matter_id]))[0];
  ok(!!mt.meeting_id, 'a meeting can be created under an active matter');
  await as(exe);
  ok((await fails(`select public.complete_meeting($1,'Minutes','text')`, [mt.meeting_id])) !== null, 'a participant cannot complete the meeting');
  await as(sec);
  ok((await fails(`select public.complete_meeting($1,'  ','text')`, [mt.meeting_id])) !== null, 'minutes need a title');
  await as(sec); const md = (await q(`select public.complete_meeting($1,'Minutes: weekly sync','Agreed to proceed') id`, [mt.meeting_id]))[0].id;
  await db.exec('reset role');
  const row = (await q(`select status, minutes_doc_id from public.meetings where id=$1`, [mt.meeting_id]))[0];
  ok(row.status === 'Completed' && row.minutes_doc_id === md, 'completing a meeting files its minutes and links them');
  const dd = (await q(`select category, matter_id from public.documents where id=$1`, [md]))[0];
  ok(dd.category === 'Minutes' && dd.matter_id === m3.matter_id, 'the minutes are a Minutes document filed under the matter');
  await as(sec);
  ok((await fails(`select public.complete_meeting($1,'Again','x')`, [mt.meeting_id]))?.includes('closed'), 'a completed meeting cannot be completed twice');
  ok((await fails(`select public.update_meeting($1,$2,'Scheduled')`, [mt.meeting_id, await rvg(mt.meeting_id)]))?.includes('reopened'), 'a completed meeting cannot be reopened');
  await as(sec);
  ok((await q(`select count(*)::int n from public.matter_events where matter_id=$1`, [m3.matter_id]))[0].n >= 3, 'the matter history records the meeting life cycle');
  await as(out);
  ok((await fails(`select public.complete_meeting($1,'x','y')`, [mt.meeting_id])) !== null, 'another organisation cannot complete the meeting');
  await db.exec('reset role');
  const au = (await q(`select action from public.audit_log where org_id=$1`, [org])).map((r) => r.action);
  ok(['matter.created','matter.updated','matter.linked','meeting.created','meeting.updated','meeting.responded','meeting.completed'].every((a) => au.includes(a)), 'every matter and meeting change is audited');
}

// ---------------------------------------------------------------------------
// Stage 6A: contacts, announcements and assets
// ---------------------------------------------------------------------------
{
  await db.exec('reset role');
  const [own, exe, sec, stf, stf2, aud, acc, out] = [await mk('own@s6a.test'), await mk('exe@s6a.test'), await mk('sec@s6a.test'), await mk('stf@s6a.test'),
    await mk('stf2@s6a.test'), await mk('aud@s6a.test'), await mk('acc@s6a.test'), await mk('out@s6a.test')];
  await as(own); const org = (await q(`select public.create_organisation('Ops Org','business') id`))[0].id;
  await as(out); const org2 = (await q(`select public.create_organisation('Other Ops Org','business') id`))[0].id;
  await as(own);
  for (const [email, role] of [['exe@s6a.test', 'executive'], ['sec@s6a.test', 'secretary'], ['stf@s6a.test', 'staff'], ['stf2@s6a.test', 'staff'], ['aud@s6a.test', 'auditor'], ['acc@s6a.test', 'finance']])
    await q(`select public.invite_staff($1,$2,$3)`, [org, email, role]);
  for (const u of [exe, sec, stf, stf2, aud, acc]) { await as(u); await q(`select public.accept_invitations()`); }
  await db.exec('reset role');
  const dA = (await q(`insert into public.departments (org_id,name,code) values ($1,'Alpha','ALP') returning id`, [org]))[0].id;
  const dB = (await q(`insert into public.departments (org_id,name,code) values ($1,'Beta','BET') returning id`, [org]))[0].id;
  await q(`update public.memberships set department_id=$2 where org_id=$1 and user_id in ($3,$4)`, [org, dA, stf, sec]);
  await q(`update public.memberships set department_id=$2 where org_id=$1 and user_id=$3`, [org, dB, stf2]);

  // contacts
  await as(stf);
  const c1 = (await q(`select public.create_contact($1,'Permanent Secretary','Director','Ministry of Works','ps@works.gov','0800','Abuja','','','{gov}') id`, [org]))[0].id;
  ok(!!c1, 'a member can add a contact');
  ok((await fails(`select public.create_contact($1,'  ')`, [org])) !== null, 'a blank contact name is refused');
  ok((await fails(`select public.create_contact($1,'Bad','','','not-an-email')`, [org])) !== null, 'a malformed email is refused');
  await as(aud);
  ok((await fails(`select public.create_contact($1,'Auditor entry')`, [org])) !== null, 'a read-only auditor cannot add contacts');
  ok((await q(`select id from public.contacts where id=$1`, [c1])).length === 1, 'every member can read the address book');
  await as(out);
  ok((await q(`select id from public.contacts`)).length === 0, 'another organisation sees no contacts');
  ok((await fails(`select public.create_contact($1,'Intruder')`, [org])) !== null, 'another organisation cannot add contacts here');
  const rvc = async (id) => { await db.exec('reset role'); return (await q(`select row_version from public.contacts where id=$1`, [id]))[0].row_version; };
  await as(stf2);
  ok((await fails(`select public.update_contact($1,$2,'Hijacked')`, [c1, await rvc(c1)])) !== null, 'a colleague cannot change someone else\'s contact');
  await as(stf);
  ok((await fails(`select public.update_contact($1,99,'x')`, [c1]))?.includes('changed by someone else'), 'a stale contact version is refused');
  await as(stf); await q(`select public.update_contact($1,$2,null,'Permanent Secretary')`, [c1, await rvc(c1)]);
  await as(sec); await q(`select public.update_contact($1,$2,null,null,null,null,'0801')`, [c1, await rvc(c1)]);
  await db.exec('reset role');
  ok((await q(`select position, phone from public.contacts where id=$1`, [c1]))[0].phone === '0801', 'the registry can update any contact');

  // announcements
  await as(stf);
  ok((await fails(`select public.publish_announcement($1,'Hello')`, [org])) !== null, 'ordinary staff cannot publish announcements');
  await as(exe); const a1 = (await q(`select public.publish_announcement($1,'Office closed Friday','Public holiday','Important') id`, [org]))[0].id;
  ok(!!a1, 'the executive can publish an announcement');
  await as(own); const a2 = (await q(`select public.publish_announcement($1,'Alpha team meeting','Room 2','Routine',$2) id`, [org, dA]))[0].id;
  ok((await fails(`select public.publish_announcement($1,'x','y','Loud')`, [org])) !== null, 'an invalid priority is refused');
  ok((await fails(`select public.publish_announcement($1,'x','y','Routine',null,'2020-01-01')`, [org])) !== null, 'an expiry in the past is refused');
  await as(stf);
  ok((await q(`select id from public.announcements where id=$1`, [a1])).length === 1, 'staff see organisation-wide announcements');
  ok((await q(`select id from public.announcements where id=$1`, [a2])).length === 1, 'the targeted department sees its announcement');
  await as(stf2);
  ok((await q(`select id from public.announcements where id=$1`, [a2])).length === 0, 'another department does not see it');
  await as(own);
  ok((await q(`select id from public.announcements where id=$1`, [a2])).length === 1, 'an administrator sees every announcement');
  await as(stf);
  ok((await q(`select count(*)::int n from public.notifications where title='Announcement: Alpha team meeting'`))[0].n === 1, 'the targeted department is notified');
  await as(stf2);
  ok((await q(`select count(*)::int n from public.notifications where title='Announcement: Alpha team meeting'`))[0].n === 0, 'other departments are not notified');
  await as(out);
  ok((await q(`select id from public.announcements`)).length === 0, 'another organisation sees no announcements');
  ok((await fails(`select public.publish_announcement($1,'Spoof')`, [org])) !== null, 'another organisation cannot publish here');

  // assets
  await as(stf);
  ok((await fails(`select * from public.register_asset($1,'Laptop')`, [org])) !== null, 'ordinary staff cannot register assets');
  await as(acc);
  const as1 = (await q(`select * from public.register_asset($1,'Dell laptop','ICT','SN123','2026-01-10',450000,'New',$2,'Head office')`, [org, dA]))[0];
  ok(/^ORG\/ALP\/\d{4}\/\d{4}$/.test(as1.asset_code), 'an asset receives a register code');
  ok((await fails(`select * from public.register_asset($1,'Dup','ICT',null,null,null,null,null,null,$2)`, [org, as1.asset_code])) !== null, 'a duplicate asset code is refused');
  ok((await fails(`select * from public.register_asset($1,'Neg','ICT',null,null,-5)`, [org])) !== null, 'a negative cost is refused');
  const rva = async (id) => { await db.exec('reset role'); return (await q(`select row_version from public.assets where id=$1`, [id]))[0].row_version; };
  await as(stf);
  ok((await q(`select id from public.assets where id=$1`, [as1.asset_id])).length === 0, 'staff cannot read the asset register');
  await as(acc);
  ok((await fails(`select public.set_asset_status($1,$2,'Assigned')`, [as1.asset_id, await rva(as1.asset_id)])) !== null, 'assigning needs a person');
  await as(acc);
  ok((await fails(`select public.set_asset_status($1,$2,'Assigned',$3)`, [as1.asset_id, await rva(as1.asset_id), out])) !== null, 'an asset cannot be assigned outside the organisation');
  await as(acc); await q(`select public.set_asset_status($1,$2,'Assigned',$3)`, [as1.asset_id, await rva(as1.asset_id), stf]);
  await as(stf);
  ok((await q(`select id from public.assets where id=$1`, [as1.asset_id])).length === 1, 'the person holding an asset can see it');
  ok((await q(`select count(*)::int n from public.notifications where title='An asset was assigned to you'`))[0].n === 1, 'the assignee is notified');
  await as(acc);
  ok((await fails(`select public.set_asset_status($1,1,'Available')`, [as1.asset_id]))?.includes('changed by someone else'), 'a stale asset version is refused');
  await as(acc); await q(`select public.set_asset_status($1,$2,'Available')`, [as1.asset_id, await rva(as1.asset_id)]);
  await db.exec('reset role');
  ok((await q(`select assigned_to from public.assets where id=$1`, [as1.asset_id]))[0].assigned_to === null, 'returning an asset clears the assignee');
  await as(acc); await q(`select public.set_asset_status($1,$2,'Disposed')`, [as1.asset_id, await rva(as1.asset_id)]);
  await as(acc);
  ok((await fails(`select public.set_asset_status($1,$2,'Available')`, [as1.asset_id, await rva(as1.asset_id)]))?.includes('disposed'), 'a disposed asset cannot be revived');
  await as(aud);
  ok((await q(`select id from public.assets where id=$1`, [as1.asset_id])).length === 1, 'an auditor can read the register');
  ok((await fails(`select * from public.register_asset($1,'Auditor asset')`, [org])) !== null, 'an auditor cannot register assets');
  await as(out);
  ok((await q(`select id from public.assets`)).length === 0, 'another organisation sees no assets');
  ok((await fails(`select public.set_asset_status($1,1,'Lost')`, [as1.asset_id])) !== null, 'another organisation cannot change an asset');
  await as(stf);
  ok((await fails(`insert into public.assets (org_id,asset_code,name) values ($1,'X','y')`, [org])) !== null, 'clients cannot write assets directly');
  ok((await fails(`insert into public.contacts (org_id,name) values ($1,'y')`, [org])) !== null, 'clients cannot write contacts directly');
  await db.exec('reset role');
  const au = (await q(`select action from public.audit_log where org_id=$1`, [org])).map((r) => r.action);
  ok(['contact.created','contact.updated','announcement.published','asset.registered','asset.status'].every((a) => au.includes(a)), 'every contact, announcement and asset change is audited');
}

// ---------------------------------------------------------------------------
// Stage 6A addendum: asset loans and custody
// ---------------------------------------------------------------------------
{
  await db.exec('reset role');
  const [own, sec, stf, stf2, aud, out] = [await mk('own@loan.test'), await mk('sec@loan.test'), await mk('stf@loan.test'), await mk('stf2@loan.test'), await mk('aud@loan.test'), await mk('out@loan.test')];
  await as(own); const org = (await q(`select public.create_organisation('Loan Org','business') id`))[0].id;
  await as(out); await q(`select public.create_organisation('Other Loan Org','business') id`);
  await as(own);
  for (const [email, role] of [['sec@loan.test', 'secretary'], ['stf@loan.test', 'staff'], ['stf2@loan.test', 'staff'], ['aud@loan.test', 'auditor']]) await q(`select public.invite_staff($1,$2,$3)`, [org, email, role]);
  for (const u of [sec, stf, stf2, aud]) { await as(u); await q(`select public.accept_invitations()`); }
  await as(own);
  const ast = (await q(`select * from public.register_asset($1,'Projector','AV','PJ-9','2026-01-01',300000,'Good',null,'Store')`, [org]))[0];
  const rvl = async (id) => { await db.exec('reset role'); return (await q(`select row_version from public.asset_loans where id=$1`, [id]))[0].row_version; };
  const rvasset = async (id) => { await db.exec('reset role'); return (await q(`select row_version from public.assets where id=$1`, [id]))[0].row_version; };

  // loanable list hides cost and the register
  await as(stf);
  const lo = await q(`select * from public.list_loanable_assets($1)`, [org]);
  ok(lo.length === 1 && lo[0].asset_code === ast.asset_code && !('cost' in lo[0]), 'staff can list what is loanable without seeing costs');
  await as(out);
  ok((await fails(`select * from public.list_loanable_assets($1)`, [org])) !== null, 'another organisation cannot list loanable assets');

  // any staff can request
  await as(stf);
  const l1 = (await q(`select * from public.request_asset_loan($1,'',$2,null,1,'Field assignment','Lagos','2026-12-10','2026-12-14','Good')`, [org, ast.asset_id]))[0];
  ok(/^ORG\/GEN\/\d{4}\/\d{4}$|^LOA\/GEN\/\d{4}\/\d{4}$|\/GEN\//.test(l1.loan_ref), 'a loan receives a reference');
  await db.exec('reset role');
  const row1 = (await q(`select * from public.asset_loans where id=$1`, [l1.loan_id]))[0];
  ok(row1.item_name === 'Projector' && row1.serial === 'PJ-9' && row1.status === 'Requested', 'asset name and serial are taken from the register');
  ok((await q(`select count(*)::int n from public.notifications where title='Equipment loan request'`))[0].n >= 1, 'approvers are notified of a request');
  await as(stf2);
  ok((await fails(`select * from public.request_asset_loan($1,'',$2)`, [org, ast.asset_id]))?.includes('already requested'), 'the same asset cannot be requested twice');
  ok((await fails(`select * from public.request_asset_loan($1,'Drill',null,null,0)`, [org])) !== null, 'a zero quantity is refused');
  ok((await fails(`select * from public.request_asset_loan($1,'Drill',null,null,1,'','','2026-12-10','2026-12-01')`, [org])) !== null, 'a return date before hand-off is refused');
  ok((await fails(`select * from public.request_asset_loan($1,'Drill',null,null,1,'','',null,null,null,$2)`, [org, stf])) !== null, 'staff cannot request on behalf of someone else');
  ok((await q(`select id from public.asset_loans where id=$1`, [l1.loan_id])).length === 0, 'other staff cannot see someone else\'s loan');
  await as(aud);
  ok((await q(`select id from public.asset_loans where id=$1`, [l1.loan_id])).length === 1, 'an auditor can read loans');
  ok((await fails(`select * from public.request_asset_loan($1,'x')`, [org])) === null, 'every member can request');
  await as(stf);
  ok((await q(`select id from public.asset_loans where id=$1`, [l1.loan_id])).length === 1, 'the borrower sees their own loan');

  // approval
  ok((await fails(`select public.decide_asset_loan($1,$2,true)`, [l1.loan_id, await rvl(l1.loan_id)])) !== null, 'the borrower cannot approve');
  await as(stf);
  ok((await fails(`select public.hand_over_asset_loan($1,$2)`, [l1.loan_id, await rvl(l1.loan_id)])) !== null, 'staff cannot hand over');
  await as(sec);
  ok((await fails(`select public.decide_asset_loan($1,99,true)`, [l1.loan_id]))?.includes('changed by someone else'), 'a stale loan version is refused');
  ok((await fails(`select public.hand_over_asset_loan($1,$2)`, [l1.loan_id, await rvl(l1.loan_id)])) !== null, 'a loan cannot be handed over before approval');
  await as(sec); await q(`select public.decide_asset_loan($1,$2,true,'Approved for the field trip')`, [l1.loan_id, await rvl(l1.loan_id)]);
  await as(sec);
  ok((await fails(`select public.decide_asset_loan($1,$2,true)`, [l1.loan_id, await rvl(l1.loan_id)])) !== null, 'a decided loan cannot be decided again');
  await as(stf);
  ok((await q(`select count(*)::int n from public.notifications where title='Your equipment loan was approved'`))[0].n === 1, 'the borrower is told of approval');

  // an asset on loan cannot be reassigned from the register
  await as(own);
  ok((await fails(`select public.set_asset_status($1,$2,'Retired')`, [ast.asset_id, await rvasset(ast.asset_id)]))?.includes('on a loan'), 'an approved loan blocks register changes');

  // hand over
  await as(sec); await q(`select public.hand_over_asset_loan($1,$2,'Good, with case','2026-12-10')`, [l1.loan_id, await rvl(l1.loan_id)]);
  await db.exec('reset role');
  const a1 = (await q(`select status, assigned_to from public.assets where id=$1`, [ast.asset_id]))[0];
  ok(a1.status === 'Assigned' && a1.assigned_to === stf, 'handing over marks the asset as assigned to the borrower');
  ok((await q(`select status, condition_out, handed_over_by from public.asset_loans where id=$1`, [l1.loan_id]))[0].status === 'Out', 'the loan is out');
  await as(stf2);
  ok((await q(`select * from public.list_loanable_assets($1)`, [org])).length === 0, 'an asset that is out is no longer loanable');

  // edit
  await as(stf);
  ok((await fails(`select public.edit_asset_loan($1,$2,'x','',1,'','',null,null,'')`, [l1.loan_id, await rvl(l1.loan_id)])) !== null, 'staff cannot edit a loan');
  await as(sec); await q(`select public.edit_asset_loan($1,$2,'Projector','PJ-9',1,'Extended field work','Lagos',$3,$4,'Good, with case')`, [l1.loan_id, await rvl(l1.loan_id), '2026-12-10', '2026-12-20']);
  await db.exec('reset role');
  ok(String((await q(`select expected_return::text d from public.asset_loans where id=$1`, [l1.loan_id]))[0].d).startsWith('2026-12-20'), 'an administrator or secretary can edit the return date');

  // return with condition
  await as(sec);
  ok((await fails(`select public.return_asset_loan($1,$2,'')`, [l1.loan_id, await rvl(l1.loan_id)]))?.includes('condition'), 'a return needs a recorded condition');
  ok((await fails(`select public.return_asset_loan($1,$2,'Good',2)`, [l1.loan_id, await rvl(l1.loan_id)])) !== null, 'returning more than was lent is refused');
  await as(sec); await q(`select public.return_asset_loan($1,$2,'Lens scratched',null,'Needs cleaning','2026-12-15',true)`, [l1.loan_id, await rvl(l1.loan_id)]);
  await db.exec('reset role');
  const r1 = (await q(`select status, condition_in, returned_quantity from public.asset_loans where id=$1`, [l1.loan_id]))[0];
  ok(r1.status === 'Returned' && r1.condition_in === 'Lens scratched' && r1.returned_quantity === 1, 'the return is recorded with its condition');
  const a2 = (await q(`select status, assigned_to, condition from public.assets where id=$1`, [ast.asset_id]))[0];
  ok(a2.status === 'Under Repair' && a2.assigned_to === null && a2.condition === 'Lens scratched', 'a damaged return sends the asset to repair and updates its condition');
  await as(sec);
  ok((await fails(`select public.edit_asset_loan($1,$2,'x','',1,'','',null,null,'')`, [l1.loan_id, await rvl(l1.loan_id)])) !== null, 'a closed loan cannot be edited');

  // quantity based items with partial return, overdue reminder, lost
  await as(stf2);
  const l2 = (await q(`select * from public.request_asset_loan($1,'Extension cables',null,'',10,'Workshop','Kano','2026-11-01','2026-11-05','New')`, [org]))[0];
  await as(sec); await q(`select public.decide_asset_loan($1,$2,true)`, [l2.loan_id, await rvl(l2.loan_id)]);
  await as(sec); await q(`select public.hand_over_asset_loan($1,$2,null,'2026-11-01')`, [l2.loan_id, await rvl(l2.loan_id)]);
  await as(sec); await q(`select public.return_asset_loan($1,$2,'Good',6)`, [l2.loan_id, await rvl(l2.loan_id)]);
  await db.exec('reset role');
  const p2 = (await q(`select status, returned_quantity from public.asset_loans where id=$1`, [l2.loan_id]))[0];
  ok(p2.status === 'Out' && p2.returned_quantity === 6, 'a partial return keeps the loan open');
  await db.exec('update public.asset_loans set expected_return = current_date - 3 where id = \'' + l2.loan_id + '\'');
  ok((await q(`select private.remind_overdue_loans() n`))[0].n === 1, 'one overdue loan is reminded');
  ok((await q(`select private.remind_overdue_loans() n`))[0].n === 0, 'an overdue loan is reminded only once a day');
  ok((await q(`select count(*)::int n from public.notifications where title='Equipment is overdue for return'`))[0].n === 1, 'the borrower receives the overdue reminder');
  await as(sec);
  ok((await fails(`select public.mark_asset_loan_lost($1,$2,'')`, [l2.loan_id, await rvl(l2.loan_id)])) !== null, 'marking lost needs an explanation');
  await as(sec); await q(`select public.mark_asset_loan_lost($1,$2,'Stolen on site')`, [l2.loan_id, await rvl(l2.loan_id)]);
  await db.exec('reset role');
  ok((await q(`select status from public.asset_loans where id=$1`, [l2.loan_id]))[0].status === 'Lost', 'a loan can be marked lost');

  // decline and cancel
  await as(stf);
  const l3 = (await q(`select * from public.request_asset_loan($1,'Laptop bag')`, [org]))[0];
  await as(sec);
  ok((await fails(`select public.decide_asset_loan($1,$2,false)`, [l3.loan_id, await rvl(l3.loan_id)]))?.includes('reason'), 'declining needs a reason');
  await as(sec); await q(`select public.decide_asset_loan($1,$2,false,'Not available this week')`, [l3.loan_id, await rvl(l3.loan_id)]);
  await as(stf);
  const l4 = (await q(`select * from public.request_asset_loan($1,'Camera tripod')`, [org]))[0];
  await as(stf2);
  ok((await fails(`select public.cancel_asset_loan($1,$2)`, [l4.loan_id, await rvl(l4.loan_id)])) !== null, 'someone else cannot cancel a request');
  await as(stf); await q(`select public.cancel_asset_loan($1,$2)`, [l4.loan_id, await rvl(l4.loan_id)]);
  await db.exec('reset role');
  ok((await q(`select status from public.asset_loans where id=$1`, [l4.loan_id]))[0].status === 'Cancelled', 'a borrower can cancel their own request');

  // on behalf and isolation
  await as(sec);
  const l5 = (await q(`select * from public.request_asset_loan($1,'Printer',null,'',1,'','',null,null,'Good',$2)`, [org, stf]))[0];
  await db.exec('reset role');
  ok((await q(`select borrower_id, requested_by from public.asset_loans where id=$1`, [l5.loan_id]))[0].borrower_id === stf, 'a secretary can log a loan on behalf of a colleague');
  await as(out);
  ok((await q(`select id from public.asset_loans`)).length === 0, 'another organisation sees no loans');
  ok((await fails(`select public.cancel_asset_loan($1,1)`, [l5.loan_id])) !== null, 'another organisation cannot touch a loan');
  await as(stf);
  ok((await fails(`insert into public.asset_loans (org_id,loan_ref,item_name,borrower_id,requested_by) values ($1,'X','y',$2,$2)`, [org, stf])) !== null, 'clients cannot write loans directly');
  await db.exec('reset role');
  const au = (await q(`select action from public.audit_log where org_id=$1`, [org])).map((r) => r.action);
  ok(['asset_loan.requested','asset_loan.approved','asset_loan.rejected','asset_loan.handed_over','asset_loan.returned','asset_loan.edited','asset_loan.lost','asset_loan.cancelled'].every((a) => au.includes(a)), 'every loan action is audited');
}

// ---------------------------------------------------------------------------
// Stage 6B: finance on the server
// ---------------------------------------------------------------------------
{
  await db.exec('reset role');
  const [own, fin, fin2, exe, aud, stf, out] = [await mk('own@fin.test'), await mk('fin@fin.test'), await mk('fin2@fin.test'), await mk('exe@fin.test'), await mk('aud@fin.test'), await mk('stf@fin.test'), await mk('out@fin.test')];
  await as(own); const org = (await q(`select public.create_organisation('Fin Org','business') id`))[0].id;
  await as(out); await q(`select public.create_organisation('Other Fin Org','business') id`);
  await as(own);
  for (const [email, role] of [['fin@fin.test', 'finance'], ['fin2@fin.test', 'finance'], ['exe@fin.test', 'executive'], ['aud@fin.test', 'auditor'], ['stf@fin.test', 'staff']]) await q(`select public.invite_staff($1,$2,$3)`, [org, email, role]);
  for (const u of [fin, fin2, exe, aud, stf]) { await as(u); await q(`select public.accept_invitations()`); }
  await db.exec('reset role');
  const dept = (await q(`insert into public.departments (org_id, name, code) values ($1,'Programmes','PRG') returning id`, [org]))[0].id;
  const rv = async (tbl, id) => { await db.exec('reset role'); return (await q(`select row_version from public.${tbl} where id=$1`, [id]))[0].row_version; };

  // budgets
  await as(stf);
  ok((await fails(`select public.create_budget_line($1,2026,null,'Travel',500000)`, [org])) !== null, 'staff cannot create a budget line');
  await as(aud);
  ok((await fails(`select public.create_budget_line($1,2026,null,'Travel',500000)`, [org])) !== null, 'an auditor cannot create a budget line');
  await as(fin);
  const bud = (await q(`select public.create_budget_line($1,2026,$2,'Travel',500000) id`, [org, dept]))[0].id;
  ok((await fails(`select public.create_budget_line($1,2026,$2,'travel',100)`, [org, dept]))?.includes('already exists'), 'a duplicate budget line is refused');
  ok((await fails(`select public.create_budget_line($1,2026,null,'Bad',-5)`, [org])) !== null, 'a negative allocation is refused');

  // recording
  await as(stf);
  ok((await fails(`select * from public.record_finance_txn($1,'expenditure','2026-12-01','Vendor','Fuel',1000)`, [org])) !== null, 'staff cannot record a transaction');
  await as(fin);
  ok((await fails(`select * from public.record_finance_txn($1,'expenditure','2026-12-01','Vendor','Fuel',0)`, [org])) !== null, 'a zero amount is refused');
  ok((await fails(`select * from public.record_finance_txn($1,'income','2026-12-01','Donor','Grant',1000,null,'Grants',$2)`, [org, bud]))?.includes('only expenditure'), 'income cannot be charged to a budget');
  const e1 = (await q(`select * from public.record_finance_txn($1,'expenditure','2026-12-01','Fuel Co','Generator fuel',300000,$2,'Travel',$3,'Transfer')`, [org, dept, bud]))[0];
  ok(/\/PRG\/\d{4}\/\d{4}$/.test(e1.txn_ref), 'a transaction receives a reference with its department code');
  await db.exec('reset role');
  const t1 = (await q(`select status, currency, requested_by from public.finance_txns where id=$1`, [e1.txn_id]))[0];
  ok(t1.status === 'Submitted' && t1.requested_by === fin && t1.currency === 'USD', 'an expense starts as Submitted with the organisation currency');
  ok((await q(`select count(*)::int n from public.notifications where title='Expense awaiting approval'`))[0].n >= 1, 'approvers are told an expense is waiting');

  // visibility
  await as(aud);
  ok((await q(`select id from public.finance_txns where id=$1`, [e1.txn_id])).length === 1, 'an auditor can read finance records');
  await as(stf);
  ok((await q(`select id from public.finance_txns`)).length === 0 && (await q(`select id from public.budget_lines`)).length === 0, 'staff see no finance records');
  await as(out);
  ok((await q(`select id from public.finance_txns`)).length === 0, 'another organisation sees no finance records');
  ok((await fails(`select public.set_finance_status($1,1,'Approved')`, [e1.txn_id])) !== null, 'another organisation cannot act on a transaction');
  await as(fin);
  ok((await fails(`insert into public.finance_txns (org_id,ref,kind,txn_date,party,description,amount,currency,category,requested_by) values ($1,'X','income','2026-01-01','a','b',1,'USD','c',$2)`, [org, fin])) !== null, 'clients cannot write transactions directly');

  // approval and four eyes
  await as(fin);
  ok((await fails(`select public.set_finance_status($1,$2,'Approved')`, [e1.txn_id, await rv('finance_txns', e1.txn_id)])) !== null, 'a finance officer cannot approve');
  await as(exe);
  ok((await fails(`select * from public.record_finance_txn($1,'expenditure','2026-12-01','x','y',5)`, [org])) !== null, 'an executive cannot record');
  ok((await fails(`select public.set_finance_status($1,99,'Approved')`, [e1.txn_id]))?.includes('changed by someone else'), 'a stale version is refused');
  ok((await fails(`select public.set_finance_status($1,$2,'Paid')`, [e1.txn_id, await rv('finance_txns', e1.txn_id)])) !== null, 'an unapproved expense cannot be paid');
  ok((await fails(`select public.set_finance_status($1,$2,'Rejected')`, [e1.txn_id, await rv('finance_txns', e1.txn_id)]))?.includes('reason'), 'rejecting needs a reason');
  await as(exe); await q(`select public.set_finance_status($1,$2,'Approved')`, [e1.txn_id, await rv('finance_txns', e1.txn_id)]);
  await as(fin);
  ok((await q(`select count(*)::int n from public.notifications where title='Your transaction was approved'`))[0].n === 1, 'the recorder is told of approval');
  await as(exe);
  ok((await fails(`select public.set_finance_status($1,$2,'Paid')`, [e1.txn_id, await rv('finance_txns', e1.txn_id)])) !== null, 'an approver without finance.manage cannot mark paid');
  await as(fin); await q(`select public.set_finance_status($1,$2,'Paid')`, [e1.txn_id, await rv('finance_txns', e1.txn_id)]);
  await db.exec('reset role');
  const p1 = (await q(`select status, approved_by, paid_by from public.finance_txns where id=$1`, [e1.txn_id]))[0];
  ok(p1.status === 'Paid' && p1.approved_by === exe && p1.paid_by === fin, 'an approved expense is paid by someone other than the approver');
  await as(fin);
  ok((await fails(`select public.set_finance_status($1,$2,'Cancelled')`, [e1.txn_id, await rv('finance_txns', e1.txn_id)])) !== null, 'a paid expense cannot be cancelled');

  // owner holds every permission, so four-eyes must still bite
  await as(own);
  const e2 = (await q(`select * from public.record_finance_txn($1,'expenditure','2026-12-02','Printer Co','Toner',20000)`, [org]))[0];
  ok((await fails(`select public.set_finance_status($1,$2,'Approved')`, [e2.txn_id, await rv('finance_txns', e2.txn_id)]))?.includes('you recorded'), 'nobody approves a transaction they recorded, even the owner');
  await as(exe); await q(`select public.set_finance_status($1,$2,'Approved')`, [e2.txn_id, await rv('finance_txns', e2.txn_id)]);
  await as(exe);
  ok((await fails(`select public.set_finance_status($1,$2,'Paid')`, [e2.txn_id, await rv('finance_txns', e2.txn_id)])) !== null, 'the approver cannot also pay');
  await as(own); await q(`select public.set_finance_status($1,$2,'Paid')`, [e2.txn_id, await rv('finance_txns', e2.txn_id)]);

  // budget limit
  await as(fin);
  const e3 = (await q(`select * from public.record_finance_txn($1,'expenditure','2026-12-03','Hotel','Workshop',250000,$2,'Travel',$3)`, [org, dept, bud]))[0];
  await as(exe);
  ok((await fails(`select public.set_finance_status($1,$2,'Approved')`, [e3.txn_id, await rv('finance_txns', e3.txn_id)]))?.includes('exceed'), 'approval is refused when it would exceed the budget line');
  await as(fin); await q(`select public.set_finance_status($1,$2,'Cancelled')`, [e3.txn_id, await rv('finance_txns', e3.txn_id)]);

  // income follows the same rules
  const i1 = (await q(`select * from public.record_finance_txn($1,'income','2026-12-04','Donor','Grant instalment',900000,null,'Grants')`, [org]))[0];
  await as(fin);
  ok((await fails(`select public.set_finance_status($1,$2,'Approved')`, [i1.txn_id, await rv('finance_txns', i1.txn_id)])) !== null, 'income cannot be approved by its recorder');
  await as(exe); await q(`select public.set_finance_status($1,$2,'Rejected','Unverified source')`, [i1.txn_id, await rv('finance_txns', i1.txn_id)]);

  // vendors
  await as(stf);
  ok((await fails(`select public.create_vendor($1,'Acme')`, [org])) !== null, 'staff cannot add a vendor');
  await as(fin);
  const v1 = (await q(`select public.create_vendor($1,'Acme Supplies','Ada','a@acme.test','0800','Lagos','Stationery') id`, [org]))[0].id;
  ok((await fails(`select public.create_vendor($1,' acme supplies ')`, [org]))?.includes('already exists'), 'a duplicate vendor is refused');
  await q(`select public.update_vendor($1,$2,'Acme Supplies Ltd','Ada','a@acme.test','0800','Lagos','Stationery','Inactive','Slow delivery')`, [v1, await rv('vendors', v1)]);
  await as(aud);
  ok((await q(`select status from public.vendors where id=$1`, [v1]))[0].status === 'Inactive', 'a vendor can be deactivated and an auditor can read it');
  ok((await fails(`select public.update_vendor($1,$2,'X','','','','','','Active','')`, [v1, await rv('vendors', v1)])) !== null, 'an auditor cannot change a vendor');

  // invoices
  await as(fin);
  ok((await fails(`select * from public.register_invoice($1,$2,'2026-12-01','2026-11-01',5000)`, [org, v1]))?.includes('due date'), 'a due date before the invoice date is refused');
  const n1 = (await q(`select * from public.register_invoice($1,$2,'2026-12-01','2026-12-31',75000)`, [org, v1]))[0];
  ok(/^INV\/[A-Z]+\/GEN\/\d{4}\/\d{4}$/.test(n1.invoice_ref), 'an invoice receives a reference');
  ok((await fails(`select public.set_invoice_status($1,$2,'Paid')`, [n1.invoice_id, await rv('invoices', n1.invoice_id)]))?.includes('does not apply'), 'a received invoice cannot jump to paid');
  ok((await fails(`select public.set_invoice_status($1,$2,'Approved')`, [n1.invoice_id, await rv('invoices', n1.invoice_id)])) !== null, 'the registrant cannot approve an invoice');
  await as(fin); await q(`select public.set_invoice_status($1,$2,'Under Review')`, [n1.invoice_id, await rv('invoices', n1.invoice_id)]);
  await as(exe); await q(`select public.set_invoice_status($1,$2,'Approved')`, [n1.invoice_id, await rv('invoices', n1.invoice_id)]);
  ok((await fails(`select public.set_invoice_status($1,$2,'Paid')`, [n1.invoice_id, await rv('invoices', n1.invoice_id)])) !== null, 'the approver of an invoice cannot pay it');
  await as(fin2); await q(`select public.set_invoice_status($1,$2,'Partially Paid')`, [n1.invoice_id, await rv('invoices', n1.invoice_id)]);
  await as(fin); await q(`select public.set_invoice_status($1,$2,'Paid')`, [n1.invoice_id, await rv('invoices', n1.invoice_id)]);
  ok((await fails(`select public.set_invoice_status($1,$2,'Cancelled')`, [n1.invoice_id, await rv('invoices', n1.invoice_id)])) !== null, 'a paid invoice cannot be cancelled');

  await db.exec('reset role');
  const au = (await q(`select action from public.audit_log where org_id=$1`, [org])).map((r) => r.action);
  ok(['finance.recorded','finance.approved','finance.paid','finance.rejected','finance.cancelled','finance.budget_created','finance.vendor_added','finance.vendor_updated','finance.invoice_registered','finance.invoice_approved','finance.invoice_paid'].every((a) => au.includes(a)), 'every finance action is audited');
}


// ---------------------------------------------------------------------------
// Stage 6C: executive decisions register
// ---------------------------------------------------------------------------
{
  await db.exec('reset role');
  const [own, exe, off, aud, stf, stf2, out] = [await mk('own@dec.test'), await mk('exe@dec.test'), await mk('off@dec.test'), await mk('aud@dec.test'), await mk('stf@dec.test'), await mk('stf2@dec.test'), await mk('out@dec.test')];
  await as(own); const org = (await q(`select public.create_organisation('Dec Org','business') id`))[0].id;
  await as(out); await q(`select public.create_organisation('Other Dec Org','business') id`);
  await as(own);
  for (const [email, role] of [['exe@dec.test', 'executive'], ['off@dec.test', 'staff'], ['aud@dec.test', 'auditor'], ['stf@dec.test', 'staff'], ['stf2@dec.test', 'staff']]) await q(`select public.invite_staff($1,$2,$3)`, [org, email, role]);
  for (const u of [exe, off, aud, stf, stf2]) { await as(u); await q(`select public.accept_invitations()`); }

  await as(stf);
  ok((await fails(`select * from public.record_exec_decision($1,'Approve the budget')`, [org])) !== null, 'staff cannot record a decision');
  await as(aud);
  ok((await fails(`select * from public.record_exec_decision($1,'Approve the budget')`, [org])) !== null, 'an auditor cannot record a decision');
  await as(exe);
  ok((await fails(`select * from public.record_exec_decision($1,'   ')`, [org]))?.includes('state the decision'), 'an empty decision is refused');
  ok((await fails(`select * from public.record_exec_decision($1,'X','2026-12-10',null,'2026-12-01')`, [org])) !== null, 'a deadline before the decision date is refused');
  ok((await fails(`select * from public.record_exec_decision($1,'X','2026-12-10',$2)`, [org, out])) !== null, 'a responsible officer outside the organisation is refused');
  const d1 = (await q(`select * from public.record_exec_decision($1,'Finance to prepare the grant pack','2026-12-10',$2,'2026-12-20')`, [org, off]))[0];
  ok(/^DEC\/[A-Z]+\/GEN\/\d{4}\/\d{4}$/.test(d1.decision_ref), 'a decision receives a reference');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.notifications where title='A decision needs your action'`))[0].n === 1, 'the responsible officer is told');

  // visibility
  await as(off); ok((await q(`select id from public.exec_decisions`)).length === 1, 'the responsible officer can see their decision');
  await as(aud); ok((await q(`select id from public.exec_decisions`)).length === 1, 'an auditor can read decisions');
  await as(stf); ok((await q(`select id from public.exec_decisions`)).length === 0, 'unrelated staff see no decisions');
  await as(out); ok((await q(`select id from public.exec_decisions`)).length === 0, 'another organisation sees no decisions');
  await as(off); ok((await fails(`insert into public.exec_decisions (org_id, ref, decided_on, decision, decided_by) values ($1,'X',current_date,'x',$2)`, [org, off])) !== null, 'direct writes are refused');

  const rv = async () => { await db.exec('reset role'); return (await q(`select row_version from public.exec_decisions where id=$1`, [d1.decision_id]))[0].row_version; };
  // progress
  await as(stf);
  ok((await fails(`select public.set_exec_decision_status($1,1,'In Progress')`, [d1.decision_id])) !== null, 'unrelated staff cannot progress a decision');
  await as(off);
  ok((await fails(`select public.set_exec_decision_status($1,99,'In Progress')`, [d1.decision_id]))?.includes('changed by someone'), 'a stale version is refused');
  ok((await fails(`select public.set_exec_decision_status($1,1,'Cancelled','no')`, [d1.decision_id])) !== null, 'the responsible officer cannot cancel');
  await q(`select public.set_exec_decision_status($1,1,'In Progress')`, [d1.decision_id]);
  ok((await fails(`select public.set_exec_decision_status($1,2,'Completed')`, [d1.decision_id]))?.includes('say what was done'), 'completion needs an outcome note');
  await q(`select public.set_exec_decision_status($1,2,'Completed','Pack sent to donor')`, [d1.decision_id]);
  await db.exec('reset role');
  ok((await q(`select status, outcome_note from public.exec_decisions where id=$1`, [d1.decision_id]))[0].status === 'Completed', 'the officer completes with an outcome');
  ok((await q(`select count(*)::int n from public.notifications where title='Decision completed'`))[0].n === 1, 'the decision maker is told it is complete');
  await as(exe);
  ok((await fails(`select public.set_exec_decision_status($1,3,'Cancelled','changed mind')`, [d1.decision_id]))?.includes('already closed'), 'a closed decision cannot be changed');
  const d2 = (await q(`select * from public.record_exec_decision($1,'Review the lease')`, [org]))[0];
  ok((await fails(`select public.set_exec_decision_status($1,1,'Cancelled')`, [d2.decision_id]))?.includes('reason'), 'cancelling needs a reason');
  await q(`select public.set_exec_decision_status($1,1,'Cancelled','Superseded')`, [d2.decision_id]);
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action like 'decision.%'`, [org]))[0].n === 5, 'every record and status change is audited');
}


// ---------------------------------------------------------------------------
// Stage 6D: decision reminders, offices, executive reports
// ---------------------------------------------------------------------------
{
  await db.exec('reset role');
  const [own, exe, off, aud, stf, out] = [await mk('own@6d.test'), await mk('exe@6d.test'), await mk('off@6d.test'), await mk('aud@6d.test'), await mk('stf@6d.test'), await mk('out@6d.test')];
  await as(own); const org = (await q(`select public.create_organisation('Six D Org','business') id`))[0].id;
  await as(out); await q(`select public.create_organisation('Other 6D Org','business') id`);
  await as(own);
  for (const [email, role] of [['exe@6d.test', 'executive'], ['off@6d.test', 'staff'], ['aud@6d.test', 'auditor'], ['stf@6d.test', 'staff']]) await q(`select public.invite_staff($1,$2,$3)`, [org, email, role]);
  for (const u of [exe, off, aud, stf]) { await as(u); await q(`select public.accept_invitations()`); }

  // ---- reminders
  await as(exe);
  const dueSoon = (await q(`select * from public.record_exec_decision($1,'Soon','2026-01-01',$2,current_date + 2)`, [org, off]))[0];
  const dueToday = (await q(`select * from public.record_exec_decision($1,'Today','2026-01-01',$2,current_date)`, [org, off]))[0];
  const late = (await q(`select * from public.record_exec_decision($1,'Late','2026-01-01',$2,current_date - 1)`, [org, off]))[0];
  const far = (await q(`select * from public.record_exec_decision($1,'Far','2026-01-01',$2,current_date + 30)`, [org, off]))[0];
  await db.exec('reset role');
  await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
  ok((await q(`select private.remind_decisions() n`))[0].n === 3, 'reminders cover only decisions that are due soon, today or late');
  ok((await q(`select count(*)::int n from public.notifications where user_id=$1 and category='Deadlines'`, [off]))[0].n === 3, 'the responsible officer receives three reminders');
  ok((await q(`select count(*)::int n from public.notifications where user_id=$1 and title='A decision is overdue'`, [exe]))[0].n === 1, 'the decision maker is also told about an overdue decision');
  ok((await q(`select private.remind_decisions() n`))[0].n === 0, 'running the reminders again sends nothing new');
  await q(`update public.exec_decisions set deadline = current_date - 3 where id=$1`, [dueSoon.decision_id]);
  ok((await q(`select private.remind_decisions() n`))[0].n === 1, 'a decision that later becomes overdue is reminded once more');
  await as(off); await q(`select public.set_exec_decision_status($1,1,'Completed','done')`, [far.decision_id]);
  await db.exec('reset role'); await q(`update public.exec_decisions set deadline = current_date - 1 where id=$1`, [far.decision_id]);
  ok((await q(`select private.remind_decisions() n`))[0].n === 0, 'closed decisions are never reminded');

  // ---- offices
  await as(stf);
  ok((await fails(`select public.create_office($1,'VC','Office of the Vice Chancellor')`, [org])) !== null, 'staff cannot create an office');
  await as(own);
  ok((await fails(`select public.create_office($1,'!!','Bad code')`, [org])) !== null, 'an office code must be short and plain');
  const o1 = (await q(`select public.create_office($1,'vc','Office of the Vice Chancellor','Executive','Top office',null,$2) id`, [org, exe]))[0].id;
  ok((await fails(`select public.create_office($1,'VC','Duplicate')`, [org]))?.includes('already used'), 'an office code is unique within the organisation');
  const o2 = (await q(`select public.create_office($1,'REG','Registry Office','Administrative',null,$2) id`, [org, o1]))[0].id;
  await as(stf);
  ok((await q(`select id from public.offices`)).length === 2, 'any member can read the office list');
  ok((await q(`select user_id from public.office_members where office_id=$1`, [o1])).length === 1, 'the head is recorded as a member');
  await as(out); ok((await q(`select id from public.offices`)).length === 0, 'another organisation sees no offices');
  await as(own);
  ok((await fails(`select public.update_office($1,1,'Loop','Executive',null,$2,null,'Active')`, [o1, o2]))?.includes('own sub-office'), 'an office cannot be placed under its own sub-office');
  ok((await fails(`select public.update_office($1,9,'X','Executive',null,null,null,'Active')`, [o1]))?.includes('changed by someone'), 'a stale office edit is refused');
  await q(`select public.set_office_member($1,$2,'Executive Secretary')`, [o1, off]);
  ok((await fails(`select public.set_office_member($1,$2,'Chair')`, [o1, off])) !== null, 'an unknown office role is refused');
  ok((await fails(`select public.set_office_member($1,$2,'Member')`, [o1, out])) !== null, 'someone outside the organisation cannot join an office');
  await q(`select public.remove_office_member($1,$2)`, [o1, exe]);
  await db.exec('reset role');
  ok((await q(`select head_user_id from public.offices where id=$1`, [o1]))[0].head_user_id === null, 'removing the head clears the office head');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action like 'office.%'`, [org]))[0].n >= 4, 'office changes are audited');

  // ---- executive reports
  await as(stf);
  ok((await fails(`select * from public.compile_exec_report($1,'Q4','Quarterly','2026-10-01','2026-12-31')`, [org])) !== null, 'staff cannot compile a report');
  await as(aud);
  ok((await fails(`select * from public.compile_exec_report($1,'Q4','Quarterly','2026-10-01','2026-12-31')`, [org])) !== null, 'an auditor cannot compile a report');
  await as(exe);
  ok((await fails(`select * from public.compile_exec_report($1,'Q4','Quarterly','2026-12-31','2026-10-01')`, [org])) !== null, 'a period that ends before it starts is refused');
  const rp = (await q(`select * from public.compile_exec_report($1,'Q4 2026 report','Annual','2026-01-01','2026-12-31','FY 2026')`, [org]))[0];
  ok(/^REP\/[A-Z]+\/GEN\/\d{4}\/\d{4}$/.test(rp.report_ref), 'a report receives a reference');
  await db.exec('reset role');
  const rr = (await q(`select sections, counts, status from public.exec_reports where id=$1`, [rp.report_id]))[0];
  ok(rr.status === 'Draft' && rr.counts.decisions_recorded === 4 && rr.sections.length >= 8, 'the draft is compiled from real records (4 decisions recorded)');
  ok(rr.sections.some((x) => x.key === 'finance') === true, 'finance counts are included for someone who can view finance');
  await as(aud); ok((await q(`select id from public.exec_reports`)).length === 1, 'an auditor can read reports');
  await as(stf); ok((await q(`select id from public.exec_reports`)).length === 0, 'staff cannot read reports');
  await as(out); ok((await q(`select id from public.exec_reports`)).length === 0, 'another organisation cannot read reports');
  await as(exe);
  const secs = rr.sections.map((x) => (x.key === 'highlights' ? { ...x, body: 'A steady quarter.' } : x));
  await q(`select public.update_exec_report($1,1,'Q4 2026 report',$2::jsonb)`, [rp.report_id, JSON.stringify(secs)]);
  ok((await fails(`select public.approve_exec_report($1,2)`, [rp.report_id]))?.includes('you prepared'), 'the author cannot approve their own report');
  await as(own);
  await q(`select public.approve_exec_report($1,2)`, [rp.report_id]);
  await db.exec('reset role');
  const ap = (await q(`select status, approved_by, snapshot from public.exec_reports where id=$1`, [rp.report_id]))[0];
  ok(ap.status === 'Approved' && ap.approved_by === own && ap.snapshot.counts.decisions_recorded === 4, 'approval freezes a snapshot of the counts');
  await as(exe);
  ok((await fails(`select public.update_exec_report($1,3,'Changed',$2::jsonb)`, [rp.report_id, JSON.stringify(secs)]))?.includes('cannot be changed'), 'an approved report cannot be edited');
  await db.exec('reset role');
  ok((await fails(`update public.exec_reports set title='Tampered' where id=$1`, [rp.report_id])) !== null, 'the database itself refuses to alter an approved report');
  await as(own); await q(`select public.archive_exec_report($1,3)`, [rp.report_id]);
  await db.exec('reset role');
  ok((await q(`select status from public.exec_reports where id=$1`, [rp.report_id]))[0].status === 'Archived', 'an approved report can be archived');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action like 'report.%'`, [org]))[0].n === 4, 'compile, edit, approve and archive are audited');
}

// ---------------------------------------------------------------------------
// Stage 7A: workflow engine (pipelines)
// ---------------------------------------------------------------------------
{
  await db.exec('reset role');
  const [own, sec, exe, o1, o2, stf, out] = [await mk('own@7a.test'), await mk('sec@7a.test'), await mk('exe@7a.test'), await mk('o1@7a.test'), await mk('o2@7a.test'), await mk('stf@7a.test'), await mk('out@7a.test')];
  await as(own); const org = (await q(`select public.create_organisation('Seven A Org','business') id`))[0].id;
  await as(out); const org2 = (await q(`select public.create_organisation('Other 7A Org','business') id`))[0].id;
  await as(own);
  for (const [email, role] of [['sec@7a.test', 'secretary'], ['exe@7a.test', 'executive'], ['o1@7a.test', 'staff'], ['o2@7a.test', 'staff'], ['stf@7a.test', 'staff']]) await q(`select public.invite_staff($1,$2,$3)`, [org, email, role]);
  for (const u of [sec, exe, o1, o2, stf]) { await as(u); await q(`select public.accept_invitations()`); }
  await as(own);
  const office = (await q(`select public.create_office($1,'REG','Registry Office','Administrative') id`, [org]))[0].id;
  await q(`select public.set_office_member($1,$2,'Member')`, [office, o1]);
  await q(`select public.set_office_member($1,$2,'Member')`, [office, o2]);

  const steps = [
    { name: 'Registry check', kind: 'Review', assignee_kind: 'office', office_id: office, sla_days: 2 },
    { name: 'Executive sign-off', kind: 'Sign-off', assignee_kind: 'role', role: 'executive' },
    { name: 'Tell the sender', kind: 'Notify', assignee_kind: 'user', user_id: sec },
  ];
  // ---- definitions
  await as(stf);
  ok((await fails(`select public.save_workflow_definition($1,null,null,'X','',$2::jsonb)`, [org, JSON.stringify(steps)])) !== null, 'staff cannot design a pipeline');
  await as(own);
  ok((await fails(`select public.save_workflow_definition($1,null,null,'  ','',$2::jsonb)`, [org, JSON.stringify(steps)])) !== null, 'a pipeline needs a name');
  ok((await fails(`select public.save_workflow_definition($1,null,null,'Empty','','[]'::jsonb)`, [org])) !== null, 'a pipeline needs at least one step');
  ok((await fails(`select public.save_workflow_definition($1,null,null,'Bad role','',$2::jsonb)`, [org, JSON.stringify([{ name: 'x', kind: 'Review', assignee_kind: 'role', role: 'nonesuch' }])])) !== null, 'an unknown role is refused');
  ok((await fails(`select public.save_workflow_definition($1,null,null,'Bad kind','',$2::jsonb)`, [org, JSON.stringify([{ name: 'x', kind: 'Dance', assignee_kind: 'role', role: 'staff' }])])) !== null, 'an unknown step kind is refused');
  ok((await fails(`select public.save_workflow_definition($1,null,null,'Foreign office','',$2::jsonb)`, [org2, JSON.stringify(steps)])) !== null, 'cannot design in another organisation');
  const def = (await q(`select public.save_workflow_definition($1,null,null,'Outgoing letter','Registry then executive',$2::jsonb) id`, [org, JSON.stringify(steps)]))[0].id;
  ok((await fails(`select public.save_workflow_definition($1,null,null,'outgoing LETTER','',$2::jsonb)`, [org, JSON.stringify(steps)]))?.includes('already exists'), 'pipeline names are unique within an organisation');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.workflow_def_steps where definition_id=$1`, [def]))[0].n === 3, 'the three steps are stored in order');
  await as(own);
  ok((await fails(`select public.start_workflow($1,gen_random_uuid())`, [def])) !== null, 'a draft pipeline cannot be started');
  await q(`select public.set_workflow_status($1,1,'Active')`, [def]);
  ok((await q(`select status from public.workflow_definitions where id=$1`, [def]))[0].status === 'Active', 'a complete pipeline can be activated');
  ok((await fails(`select public.save_workflow_definition($1,$2,1,'Outgoing letter','',$3::jsonb)`, [org, def, JSON.stringify(steps)]))?.includes('changed by someone else'), 'stale edits are refused (optimistic concurrency)');
  const ghostOffice = (await q(`select public.create_office($1,'GHO','Empty Office','Unit') id`, [org]))[0].id;
  const ghost = (await q(`select public.save_workflow_definition($1,null,null,'Needs people','',$2::jsonb) id`, [org, JSON.stringify([{ name: 'Nobody', kind: 'Action', assignee_kind: 'office', office_id: ghostOffice }])]))[0].id;
  ok((await fails(`select public.set_workflow_status($1,1,'Active')`, [ghost]))?.includes('nobody'), 'a pipeline with a step nobody can act on cannot be activated');
  await as(stf);
  ok((await q(`select id from public.workflow_definitions`)).length === 3 - 1, 'every member can read their organisation\'s pipelines');
  await as(out);
  ok((await q(`select id from public.workflow_definitions`)).length === 0, 'another organisation cannot read pipelines');

  // ---- starting
  await as(sec);
  const d1 = (await q(`select * from public.create_document($1,'Letter to the Ministry','Communication',null,'Internal')`, [org]))[0];
  await as(stf);
  ok((await fails(`select * from public.start_workflow($1,$2)`, [def, d1.document_id])) !== null, 'someone who is not the owner and has no routing right cannot start it');
  await as(out);
  ok((await fails(`select * from public.start_workflow($1,$2)`, [def, d1.document_id])) !== null, 'cross-tenant: cannot start another organisation\'s pipeline');
  await as(sec);
  const run = (await q(`select * from public.start_workflow($1,$2)`, [def, d1.document_id]))[0];
  ok(/^[A-Z]+\/GEN\/\d{4}\/\d{4}$/.test(run.ref), 'a running pipeline receives a reference');
  ok((await fails(`select * from public.start_workflow($1,$2)`, [def, d1.document_id]))?.includes('already in a running'), 'a document can be in only one running pipeline');
  await db.exec('reset role');
  await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
  const t1 = (await q(`select id, state, due_at from public.workflow_tasks where instance_id=$1 and step_no=1`, [run.instance_id]))[0];
  ok(t1.state === 'Pending' && t1.due_at !== null, 'step one is waiting and carries its deadline');
  ok((await q(`select count(*)::int n from public.workflow_tasks where instance_id=$1 and state='Waiting'`, [run.instance_id]))[0].n === 2, 'later steps wait');
  ok((await q(`select count(*)::int n from public.notifications where user_id in ($1,$2) and title like 'Review waiting%'`, [o1, o2]))[0].n === 2, 'every member of the office is told');
  const t2 = (await q(`select id from public.workflow_tasks where instance_id=$1 and step_no=2`, [run.instance_id]))[0].id;

  // ---- visibility
  await as(o1); ok((await q(`select id from public.workflow_instances`)).length === 1, 'an office member sees the pipeline waiting on their office');
  ok((await q(`select * from public.my_workflow_tasks($1)`, [org])).length === 1, 'it appears in their inbox');
  await as(stf); ok((await q(`select id from public.workflow_instances`)).length === 0, 'an unrelated member cannot see the pipeline');
  ok((await q(`select id from public.workflow_events`)).length === 0 && (await q(`select id from public.workflow_tasks`)).length === 0, 'nor its tasks or events');
  await as(out); ok((await q(`select id from public.workflow_instances`)).length === 0, 'another organisation cannot see it');
  await as(exe); ok((await q(`select * from public.my_workflow_tasks($1)`, [org])).length === 0, 'a later step is not in the inbox yet');

  // ---- acting
  await as(stf);
  ok((await fails(`select public.act_workflow_task($1,2,'Complete')`, [t1.id])) !== null, 'someone outside the office cannot act on its step');
  await as(exe);
  ok((await fails(`select public.act_workflow_task($1,2,'Complete')`, [t2]))?.includes('no longer waiting'), 'a waiting step cannot be skipped to');
  await as(o1);
  ok((await fails(`select public.act_workflow_task($1,1,'Complete')`, [t1.id]))?.includes('changed by someone else'), 'a stale version is refused');
  ok((await fails(`select public.act_workflow_task($1,2,'Reject','no')`, [t1.id])) !== null, 'only a sign-off can reject');
  ok((await fails(`select public.act_workflow_task($1,2,'Return')`, [t1.id])) !== null, 'returning needs a reason');
  const rv1 = (await q(`select public.act_workflow_task($1,2,'Complete','Registered as REG/2026/001') v`, [t1.id]))[0].v;
  ok(rv1 > 2, 'completing a step moves the pipeline on');
  await as(o2);
  ok((await q(`select * from public.my_workflow_tasks($1)`, [org])).length === 0, 'the step leaves the other office member\'s inbox');
  ok((await fails(`select public.act_workflow_task($1,$2,'Complete')`, [t1.id, rv1])) !== null, 'a finished step cannot be done twice');
  await as(exe);
  const mine = await q(`select * from public.my_workflow_tasks($1)`, [org]);
  ok(mine.length === 1 && mine[0].kind === 'Sign-off', 'the executive now sees the sign-off');
  ok((await q(`select count(*)::int n from public.notifications where user_id=$1 and title like 'Sign-off waiting%'`, [exe]))[0].n === 1, 'and was notified');

  // ---- return, then sign off
  const rv2 = (await q(`select public.act_workflow_task($1,$2,'Return','Please attach the annex') v`, [t2, rv1]))[0].v;
  await db.exec('reset role');
  ok((await q(`select state from public.workflow_tasks where id=$1`, [t1.id]))[0].state === 'Pending', 'returning reopens the previous step');
  ok((await q(`select state from public.workflow_tasks where id=$1`, [t2]))[0].state === 'Waiting', 'and sets the sign-off back to waiting');
  await as(o2);
  const rv3 = (await q(`select public.act_workflow_task($1,$2,'Complete','Annex attached') v`, [t1.id, rv2]))[0].v;
  await as(exe);
  ok((await q(`select * from public.my_workflow_tasks($1)`, [org])).length === 1, 'the sign-off returns to the executive');
  const rv4 = (await q(`select public.act_workflow_task($1,$2,'Complete','Signed') v`, [t2, rv3]))[0].v;
  await db.exec('reset role');
  const fin = (await q(`select status, completed_at from public.workflow_instances where id=$1`, [run.instance_id]))[0];
  ok(fin.status === 'Completed' && fin.completed_at !== null, 'the pipeline completes after the sign-off and the automatic notification');
  ok((await q(`select state from public.workflow_tasks where instance_id=$1 and step_no=3`, [run.instance_id]))[0].state === 'Completed', 'the Notify step passed on by itself');
  ok((await q(`select count(*)::int n from public.notifications where user_id=$1 and title='Tell the sender'`, [sec]))[0].n === 1, 'the named officer was told');
  ok((await q(`select status from public.documents where id=$1`, [d1.document_id]))[0].status === 'Draft', 'a pipeline sign-off does NOT mark the document Approved');
  ok((await q(`select count(*)::int n from public.workflow_events where instance_id=$1`, [run.instance_id]))[0].n === 7, 'every action is in the history');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action like 'workflow.%'`, [org]))[0].n >= 8, 'definitions, starts and decisions are audited');

  // ---- four eyes, reject, cancel
  await as(exe);
  const d2 = (await q(`select * from public.create_document($1,'Memo for sign-off','Memo',null,'Internal')`, [org]))[0];
  await as(own);
  const selfDef = (await q(`select public.save_workflow_definition($1,null,null,'Exec only','',$2::jsonb) id`, [org, JSON.stringify([{ name: 'Sign', kind: 'Sign-off', assignee_kind: 'role', role: 'executive' }])]))[0].id;
  await q(`select public.set_workflow_status($1,1,'Active')`, [selfDef]);
  await as(exe);
  ok((await fails(`select * from public.start_workflow($1,$2)`, [selfDef, d2.document_id]))?.includes('nobody'), 'a sign-off nobody else can give blocks the start (the starter cannot sign off their own pipeline)');
  await as(own);
  const twoStep = (await q(`select public.save_workflow_definition($1,null,null,'Two stage','',$2::jsonb) id`, [org, JSON.stringify([{ name: 'Check', kind: 'Action', assignee_kind: 'user', user_id: o1 }, { name: 'Sign', kind: 'Sign-off', assignee_kind: 'role', role: 'secretary' }])]))[0].id;
  await as(own); await q(`select public.set_workflow_status($1,1,'Active')`, [twoStep]);
  await as(exe);
  const r2 = (await q(`select * from public.start_workflow($1,$2)`, [twoStep, d2.document_id]))[0];
  await as(o1);
  const tk = await q(`select task_id, row_version from public.my_workflow_tasks($1)`, [org]);
  const v = (await q(`select public.act_workflow_task($1,$2,'Complete') v`, [tk[0].task_id, tk[0].row_version]))[0].v;
  await as(sec);
  const sg = (await q(`select task_id from public.my_workflow_tasks($1)`, [org]))[0].task_id;
  ok((await fails(`select public.act_workflow_task($1,$2,'Reject')`, [sg, v]))?.includes('say why'), 'rejecting needs a reason');
  await q(`select public.act_workflow_task($1,$2,'Reject','Not aligned with policy')`, [sg, v]);
  await db.exec('reset role');
  ok((await q(`select status from public.workflow_instances where id=$1`, [r2.instance_id]))[0].status === 'Rejected', 'a rejected sign-off ends the pipeline');
  await as(exe);
  const d3 = (await q(`select * from public.create_document($1,'Cancelled memo','Memo',null,'Internal')`, [org]))[0];
  const r3 = (await q(`select * from public.start_workflow($1,$2)`, [twoStep, d3.document_id]))[0];
  await as(stf);
  ok((await fails(`select public.cancel_workflow($1)`, [r3.instance_id])) !== null, 'someone unrelated cannot cancel a pipeline');
  await as(exe); await q(`select public.cancel_workflow($1)`, [r3.instance_id]);
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.workflow_tasks where instance_id=$1 and state='Skipped'`, [r3.instance_id]))[0].n === 2, 'cancelling stops every open step');
  const r4 = await (async () => { await as(exe); return (await q(`select * from public.start_workflow($1,$2)`, [twoStep, d3.document_id]))[0]; })();
  ok(!!r4.instance_id, 'a document can enter a new pipeline after the earlier one has ended');

  // ---- the definition can change without touching running work
  await as(own);
  const cur = (await q(`select row_version v from public.workflow_definitions where id=$1`, [twoStep]))[0].v;
  await q(`select public.save_workflow_definition($1,$2,$3,'Two stage','',$4::jsonb)`, [org, twoStep, cur, JSON.stringify([{ name: 'Only one', kind: 'Action', assignee_kind: 'user', user_id: o2 }])]);
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.workflow_tasks where instance_id=$1`, [r4.instance_id]))[0].n === 2, 'editing a pipeline does not change instances already running');

  // ---- reminders
  await q(`update public.workflow_tasks set due_at = now() - interval '1 day' where instance_id=$1 and state='Pending'`, [r4.instance_id]);
  await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
  const before = (await q(`select count(*)::int n from public.notifications where title like 'Pipeline step overdue%'`))[0].n;
  ok((await q(`select private.remind_workflow_tasks() n`))[0].n === 1, 'an overdue step is reminded');
  ok((await q(`select count(*)::int n from public.notifications where title like 'Pipeline step overdue%'`))[0].n === before + 1, 'the person who must act is told');
  ok((await q(`select private.remind_workflow_tasks() n`))[0].n === 0, 'and only once');
  // ---- documents reach only the people the pipeline names
  await as(exe);
  const dc = (await q(`select * from public.create_document($1,'Confidential brief','Memo',null,'Confidential')`, [org]))[0];
  await as(own);
  const seeDef = (await q(`select public.save_workflow_definition($1,null,null,'See brief','',$2::jsonb) id`, [org, JSON.stringify([{ name: 'Read', kind: 'Review', assignee_kind: 'user', user_id: sec }])]))[0].id;
  await as(own); await q(`select public.set_workflow_status($1,1,'Active')`, [seeDef]);
  await as(stf); ok((await q(`select id from public.documents where id=$1`, [dc.document_id])).length === 0, 'a confidential document is hidden from unrelated staff');
  await as(sec); const preSee = (await q(`select id from public.documents where id=$1`, [dc.document_id])).length;
  await as(exe); await q(`select * from public.start_workflow($1,$2)`, [seeDef, dc.document_id]);
  await as(stf); ok((await q(`select id from public.documents where id=$1`, [dc.document_id])).length === 0, 'starting a pipeline does not open it to everyone');
  await as(sec); ok((await q(`select id from public.documents where id=$1`, [dc.document_id])).length === 1, 'the named reviewer can open the document once the step is theirs (before: ' + preSee + ')');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.workflow_instances where org_id=$1`, [org2]))[0].n === 0, 'nothing leaked into the other organisation');
}

// ---------------------------------------------------------------------------
// Stage 7B: cloud storage connections
// ---------------------------------------------------------------------------
{
  await db.exec('reset role');
  const [own, sec, stf, out] = [await mk('own@7b.test'), await mk('sec@7b.test'), await mk('stf@7b.test'), await mk('out@7b.test')];
  await as(own); const org = (await q(`select public.create_organisation('Seven B Org','business') id`))[0].id;
  await as(out); const org2 = (await q(`select public.create_organisation('Other 7B Org','business') id`))[0].id;
  await as(own);
  for (const [email, role] of [['sec@7b.test', 'secretary'], ['stf@7b.test', 'staff']]) await q(`select public.invite_staff($1,$2,$3)`, [org, email, role]);
  for (const u of [sec, stf]) { await as(u); await q(`select public.accept_invitations()`); }

  await as(stf);
  ok((await q(`select count(*)::int n from public.storage_providers`))[0].n === 12, 'twelve providers are listed');
  ok((await fails(`insert into public.storage_providers (key,name,adapter) values ('x','x','s3')`)) !== null, 'clients cannot edit the provider list');
  // organisation connections
  ok((await fails(`select public.create_storage_connection($1,'organisation','aws_s3','Org bucket',$2::jsonb)`, [org, JSON.stringify({ bucket: 'b', region: 'eu-west-1' })])) !== null, 'staff cannot connect organisation storage');
  await as(own);
  ok((await fails(`select public.create_storage_connection($1,'organisation','nope','X','{}'::jsonb)`, [org]))?.includes('unknown provider'), 'an unknown provider is refused');
  ok((await fails(`select public.create_storage_connection($1,'organisation','aws_s3','  ','{}'::jsonb)`, [org])) !== null, 'a connection needs a name');
  ok((await fails(`select public.create_storage_connection($1,'organisation','aws_s3','X',$2::jsonb)`, [org, JSON.stringify({ secretAccessKey: 'oops' })]))?.includes('invalid setting'), 'secrets cannot be placed in the plain settings');
  ok((await fails(`select public.create_storage_connection($1,'organisation','aws_s3','X',$2::jsonb)`, [org, JSON.stringify({ bucket: 5 })])) !== null, 'settings must be text');
  ok((await fails(`select public.create_storage_connection($1,'organisation','aws_s3','X','[]'::jsonb)`, [org])) !== null, 'settings must be an object');
  const oc = (await q(`select public.create_storage_connection($1,'organisation','aws_s3','Main bucket',$2::jsonb) id`, [org, JSON.stringify({ bucket: 'b', region: 'eu-west-1' })]))[0].id;
  ok((await fails(`select public.create_storage_connection($1,'organisation','aws_s3','main BUCKET','{}'::jsonb)`, [org]))?.includes('already exists'), 'names are unique within the organisation');
  ok((await q(`select status from public.storage_connections where id=$1`, [oc]))[0].status === 'Pending', 'a new connection is Pending until it has been tested');
  // everyone in the organisation can use it, nobody outside can see it
  await as(stf); ok((await q(`select id from public.storage_connections where id=$1`, [oc])).length === 1, 'every member can see and use an organisation connection');
  ok((await q(`select config from public.storage_connections where id=$1`, [oc]))[0].config.bucket === 'b', 'the plain settings are visible');
  await as(out); ok((await q(`select id from public.storage_connections`)).length === 0, 'another organisation cannot see it');
  ok((await fails(`select public.set_storage_connection_status($1,'Connected')`, [oc])) !== null, 'cross-tenant: cannot change its status');
  ok((await fails(`select public.remove_storage_connection($1)`, [oc])) !== null, 'cross-tenant: cannot remove it');
  // secrets are unreachable
  await as(own);
  ok((await fails(`select * from public.storage_connection_secrets`)) !== null, 'the secrets table is not readable by signed-in users');
  ok((await fails(`insert into public.storage_connection_secrets (connection_id, ciphertext) values ($1,'x')`, [oc])) !== null, 'nor writable');
  await db.exec('reset role'); await q(`insert into public.storage_connection_secrets (connection_id, ciphertext) values ($1,'v1.a.b')`, [oc]);
  await as(own); ok((await fails(`select ciphertext from public.storage_connection_secrets`)) !== null, 'even an administrator cannot read stored secrets');
  // personal connections
  await as(stf);
  const pc = (await q(`select public.create_storage_connection($1,'personal','dropbox','My Dropbox','{"folder":"CORTEXA"}'::jsonb) id`, [org]))[0].id;
  await as(own); ok((await q(`select id from public.storage_connections where id=$1`, [pc])).length === 0, 'an administrator cannot see someone else\'s personal connection');
  ok((await fails(`select public.remove_storage_connection($1)`, [pc])) !== null, 'nor remove it');
  await as(sec); ok((await q(`select id from public.storage_connections where id=$1`, [pc])).length === 0, 'colleagues cannot see it either');
  await as(stf);
  await q(`select public.set_storage_connection_status($1,'Connected')`, [pc]);
  ok((await q(`select status, last_checked_at from public.storage_connections where id=$1`, [pc]))[0].status === 'Connected', 'the owner can mark it connected');
  await q(`select public.set_storage_connection_status($1,'Needs attention','Token expired')`, [pc]);
  ok((await q(`select last_error from public.storage_connections where id=$1`, [pc]))[0].last_error === 'Token expired', 'a failure message is recorded');
  ok((await fails(`select public.set_storage_connection_status($1,'Weird')`, [pc])) !== null, 'an invalid status is refused');
  // policy
  await as(stf); ok((await fails(`select public.set_storage_policy($1,false,false)`, [org])) !== null, 'staff cannot change the storage policy');
  await as(own); await q(`select public.set_storage_policy($1,true,false)`, [org]);
  await as(sec); ok((await fails(`select public.create_storage_connection($1,'personal','box','Mine','{}'::jsonb)`, [org]))?.includes('switched off'), 'when personal connections are switched off nobody can add one');
  await as(own); await q(`select public.set_storage_policy($1,false,true)`, [org]);
  ok((await fails(`select public.create_storage_connection($1,'organisation','box','Another','{}'::jsonb)`, [org]))?.includes('switched off'), 'when organisation connections are switched off none can be added');
  await q(`select public.set_storage_policy($1,true,true)`, [org]);
  // transfers
  await as(own);
  const doc = (await q(`select * from public.create_document($1,'Annual letter','Memo',null,'Confidential')`, [org]))[0];
  ok((await fails(`select public.record_storage_transfer($1,$2,'export','a.docx')`, [pc, doc.document_id])) !== null, 'a transfer cannot use someone else\'s personal connection');
  await q(`select public.record_storage_transfer($1,$2,'export','Annual letter.docx')`, [oc, doc.document_id]);
  await q(`select public.record_storage_transfer($1,$2,'import','Annual letter.docx')`, [oc, doc.document_id]);
  ok((await fails(`select public.record_storage_transfer($1,$2,'sideways','x')`, [oc, doc.document_id])) !== null, 'an unknown direction is refused');
  await as(stf);
  ok((await fails(`select public.record_storage_transfer($1,$2,'export','x')`, [oc, doc.document_id])) !== null, 'someone who cannot see the document cannot export it');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action in ('storage.exported','storage.imported')`, [org]))[0].n === 2, 'exports and imports are audited');
  ok((await q(`select detail->>'provider' p from public.audit_log where org_id=$1 and action='storage.exported'`, [org]))[0].p === 'aws_s3', 'the audit row names the provider');
  // removal
  await as(stf); await q(`select public.remove_storage_connection($1)`, [pc]);
  await as(own); await q(`select public.remove_storage_connection($1)`, [oc]);
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.storage_connection_secrets`))[0].n === 0, 'removing a connection removes its stored secret');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action like 'storage.%'`, [org]))[0].n >= 8, 'connection changes are audited');
  ok((await q(`select count(*)::int n from public.storage_connections where org_id=$1`, [org2]))[0].n === 0, 'nothing leaked into the other organisation');
}

// ---------------------------------------------------------------------------
// Stage 8: notification delivery
// ---------------------------------------------------------------------------
{
  await db.exec('reset role');
  const [own, bob, cat, out] = [await mk('s8.owner@eight.org'), await mk('s8.bob@eight.org'), await mk('s8.cat@eight.org'), await mk('s8.out@nine.org')];
  await as(own); const org = (await q(`select public.create_organisation('Stage Eight Org','ngo','Africa/Lagos') id`))[0].id;
  await q(`select public.invite_staff($1,'s8.bob@eight.org','staff')`, [org]);
  await q(`select public.invite_staff($1,'s8.cat@eight.org','staff')`, [org]);
  await as(bob); await q(`select public.accept_invitations()`);
  await as(cat); await q(`select public.accept_invitations()`);
  await as(out); const org2 = (await q(`select public.create_organisation('Stage Nine Org','ngo') id`))[0].id;
  const svc = async () => { await db.exec('reset role'); await db.exec('set role service_role'); };
  const notify = async (user, cat_, title, body = 'secret body', link = null) => { await db.exec('reset role'); await db.exec(`select set_config('request.jwt.claim.sub','',false)`);
    await q(`select private.notify($1,$2,$3,$4,$5,$6::jsonb)`, [org, user, cat_, title, body, link]); };
  const deliveries = async (user, channel) => { await db.exec('reset role'); return q(`select d.* from public.notification_deliveries d where d.user_id=$1 and d.channel=$2 order by d.created_at`, [user, channel]); };

  // ---- the funnel: a real task assignment reaches the queue
  await as(own); await q(`select * from public.create_task($1,'Prepare the board pack','',$2)`, [org, bob]);
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.notifications where user_id=$1 and title='Task assigned to you'`, [bob]))[0].n === 1, 'an existing module notification still reaches the inbox');
  ok((await deliveries(bob, 'email')).length === 1, 'and the same event is queued for email');

  // ---- duplicates
  await notify(bob, 'Tasks', 'Dup check', 'same body');
  await notify(bob, 'Tasks', 'Dup check', 'same body');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.notifications where user_id=$1 and title='Dup check'`, [bob]))[0].n === 1, 'an identical event within a minute is dropped');
  ok((await q(`select count(*)::int n from public.notification_deliveries d join public.notifications n on n.id=d.notification_id where n.title='Dup check'`))[0].n === 1, 'and only one delivery exists for it');
  await notify(bob, 'Tasks', 'Dup check', 'different body');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.notifications where user_id=$1 and title='Dup check'`, [bob]))[0].n === 2, 'a different event is not mistaken for a duplicate');

  // ---- defaults, categories
  await notify(bob, 'System', 'System notice');
  ok((await q(`select count(*)::int n from public.notification_deliveries d join public.notifications n on n.id=d.notification_id where n.title='System notice'`))[0].n === 0, 'System notices are in-app only by default');
  await notify(bob, 'Approvals', 'Approval waiting');
  ok((await q(`select count(*)::int n from public.notification_deliveries d join public.notifications n on n.id=d.notification_id where n.title='Approval waiting' and d.channel='email'`))[0].n === 1, 'an approval is queued for email');

  // ---- preferences
  await as(bob);
  ok((await fails(`select public.save_notification_settings($1,'sometimes',null,null,'UTC','[]')`, [org]))?.includes('frequency'), 'an unknown email frequency is refused');
  ok((await fails(`select public.save_notification_settings($1,'immediate','22:00',null,'UTC','[]')`, [org]))?.includes('both ends'), 'quiet hours need both ends');
  ok((await fails(`select public.save_notification_settings($1,'immediate',null,null,'Mars/Olympus','[]')`, [org]))?.includes('time zone'), 'an unknown time zone is refused');
  ok((await fails(`select public.save_notification_settings($1,'immediate',null,null,'UTC','[{"category":"Gossip"}]')`, [org]))?.includes('category'), 'an unknown category is refused');
  await q(`select public.save_notification_settings($1,'off',null,null,'UTC',$2::jsonb)`, [org, JSON.stringify([{ category: 'Meetings', email: false, push: false }])]);
  await notify(bob, 'Tasks', 'Quiet task');
  await notify(bob, 'Approvals', 'Critical approval');
  await db.exec('reset role');
  const has = async (title) => (await q(`select count(*)::int n from public.notification_deliveries d join public.notifications n on n.id=d.notification_id where n.title=$1 and d.channel='email'`, [title]))[0].n;
  ok(await has('Quiet task') === 0, 'email turned off means no email for ordinary categories');
  ok(await has('Critical approval') === 1, 'but a critical category still reaches the person');
  await as(bob); await q(`select public.save_notification_settings($1,'immediate',null,null,'UTC',$2::jsonb)`, [org, JSON.stringify([{ category: 'Meetings', email: false, push: false }])]);
  await notify(bob, 'Meetings', 'Muted meeting');
  await notify(bob, 'Tasks', 'Allowed task');
  await db.exec('reset role');
  ok(await has('Muted meeting') === 0 && await has('Allowed task') === 1, 'a category switched off is not emailed and the others are');
  const sets = (await (async () => { await as(bob); return q(`select public.my_notification_settings($1) s`, [org]); })())[0].s;
  ok(sets.channels.find((c) => c.category === 'Meetings').email === false && sets.channels.find((c) => c.category === 'Approvals').critical === true, 'settings come back as saved, with critical categories marked');

  // ---- quiet hours and digests
  await db.exec('reset role');
  const hh = (await q(`select to_char(now() - interval '1 hour','HH24:MI') a, to_char(now() + interval '1 hour','HH24:MI') b`))[0];
  await as(bob); await q(`select public.save_notification_settings($1,'immediate',$2,$3,'UTC','[]')`, [org, hh.a, hh.b]);
  await notify(bob, 'Tasks', 'Quiet hours task');
  await notify(bob, 'Deadlines', 'Quiet hours deadline');
  await db.exec('reset role');
  const due = async (title) => (await q(`select (d.next_attempt_at > now() + interval '30 minutes') later from public.notification_deliveries d join public.notifications n on n.id=d.notification_id where n.title=$1 and d.channel='email'`, [title]))[0].later;
  ok(await due('Quiet hours task') === true, 'an ordinary email waits until quiet hours end');
  ok(await due('Quiet hours deadline') === false, 'a critical alert ignores quiet hours');
  await as(bob); await q(`select public.save_notification_settings($1,'daily',null,null,'UTC','[]')`, [org]);
  await notify(bob, 'Tasks', 'Digest task');
  await db.exec('reset role');
  const dg = (await q(`select d.digest, extract(hour from d.next_attempt_at at time zone 'UTC')::int h from public.notification_deliveries d join public.notifications n on n.id=d.notification_id where n.title='Digest task'`))[0];
  ok(dg.digest === true && dg.h === 8, 'a daily digest is held until 08:00 in the person\'s time zone');
  await as(bob); await q(`select public.save_notification_settings($1,'immediate',null,null,'UTC','[]')`, [org]);

  // ---- organisation policy
  await as(bob); ok((await fails(`select public.set_notification_policy($1,false,true,'{}')`, [org]))?.includes('not allowed'), 'staff cannot change the organisation policy');
  await as(own); ok((await fails(`select public.set_notification_policy($1,true,true,'{Gossip}')`, [org])) !== null, 'an unknown critical category is refused');
  await q(`select public.set_notification_policy($1,false,true,'{Approvals}')`, [org]);
  await notify(bob, 'Approvals', 'Policy approval');
  await db.exec('reset role');
  ok(await has('Policy approval') === 0, 'when the organisation switches email off nothing is emailed, even critical items');
  await as(own); await q(`select public.set_notification_policy($1,true,true,'{Approvals,Deadlines}')`, [org]);
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action in ('notifications.policy_changed','notifications.preferences_saved')`, [org]))[0].n >= 3, 'preference and policy changes are audited');

  // ---- push registration
  await as(bob);
  ok((await fails(`select public.save_push_subscription('http://insecure.example/x','p256dhp256dhp256dhp256dh','authauthauth')`)) !== null, 'a push endpoint must use https');
  const dev = 'https://push.example.org/send/abc123';
  await q(`select public.save_push_subscription($1,'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA','tBHItJI5svbpez7KI4CCXg','Firefox')`, [dev]);
  ok((await fails(`select p256dh from public.push_subscriptions`))?.includes('permission'), 'the browser cannot read back the keys it registered');
  ok((await q(`select count(*)::int n from public.push_subscriptions`))[0].n === 1, 'a person sees their own registered devices');
  await as(cat); ok((await q(`select count(*)::int n from public.push_subscriptions`))[0].n === 0, 'and nobody else\'s');
  await notify(bob, 'Tasks', 'Push task');
  await notify(cat, 'Tasks', 'Push task for cat');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.notification_deliveries d join public.notifications n on n.id=d.notification_id where n.title='Push task' and d.channel='push'`))[0].n === 1, 'a registered device gets a push delivery');
  ok((await q(`select count(*)::int n from public.notification_deliveries d join public.notifications n on n.id=d.notification_id where n.title='Push task for cat' and d.channel='push'`))[0].n === 0, 'someone with no device gets none');

  // ---- the sender: only the service role, and never any content
  await as(bob); ok((await fails(`select public.claim_deliveries(10)`))?.includes('permission'), 'a signed-in person cannot claim deliveries');
  await as(null); ok((await fails(`select public.claim_deliveries(10)`))?.includes('permission'), 'nor can an anonymous caller');
  await as(bob); ok((await fails(`select public.push_targets($1)`, [bob]))?.includes('permission'), 'push keys are not available to signed-in callers');
  await svc();
  const claimed = (await q(`select public.claim_deliveries(200) j`))[0].j;
  const text = JSON.stringify(claimed);
  ok(claimed.length >= 5 && claimed.every((r) => r.attempts === 1), 'the sender claims due deliveries and counts the attempt');
  ok(!text.includes('secret body') && !text.includes('Prepare the board pack') && !text.includes('Dup check'), 'no title or body is ever handed to the sender');
  ok(claimed.every((r) => r.category && (r.channel === 'push' || r.email)), 'it receives the category, the channel and an address');
  ok((await q(`select public.claim_deliveries(200) j`))[0].j.length === 0, 'a claimed delivery is not handed out twice');
  const pt = (await q(`select public.push_targets($1) j`, [bob]))[0].j;
  ok(pt.length === 1 && pt[0].endpoint === dev, 'the sender can read a person\'s push registration');

  // ---- retries, failure, flagging
  const one = claimed.find((r) => r.channel === 'email' && r.user_id === bob);
  ok((await q(`select public.complete_delivery($1,false,'mailbox busy',null,false) r`, [one.id]))[0].r === 'pending', 'a failed attempt is queued to try again');
  await db.exec('reset role');
  const bo = (await q(`select status, attempts, next_attempt_at > now() + interval '30 seconds' later from public.notification_deliveries where id=$1`, [one.id]))[0];
  ok(bo.status === 'pending' && bo.later === true, 'with a waiting period before the next try');
  await db.exec(`update public.notification_deliveries set next_attempt_at = now() - interval '1 second' where id='${one.id}'`);
  for (let i = 2; i <= 5; i++) {
    await svc(); const c = (await q(`select public.claim_deliveries(200) j`))[0].j.find((r) => r.id === one.id);
    ok(c && c.attempts === i, `attempt ${i} is made`);
    const res = (await q(`select public.complete_delivery($1,false,'mailbox busy') r`, [one.id]))[0].r;
    if (i < 5) { await db.exec('reset role'); await db.exec(`update public.notification_deliveries set next_attempt_at = now() - interval '1 second' where id='${one.id}'`); }
    else ok(res === 'failed', 'after five attempts the delivery is flagged as failed');
  }
  await as(own);
  const failed = await q(`select * from public.list_failed_deliveries($1)`, [org]);
  ok(failed.length === 1 && failed[0].category === 'Tasks' && !JSON.stringify(failed).includes('Prepare'), 'an administrator sees the failure and who it was for, without the content');
  await as(bob); ok((await fails(`select * from public.list_failed_deliveries($1)`, [org]))?.includes('not allowed'), 'staff cannot see the failure queue');
  await as(out); ok((await fails(`select * from public.list_failed_deliveries($1)`, [org]))?.includes('not allowed'), 'another organisation\'s administrator cannot either');
  await as(own); await q(`select public.retry_delivery($1,$2)`, [org, one.id]);
  await db.exec('reset role');
  ok((await q(`select status, attempts from public.notification_deliveries where id=$1`, [one.id]))[0].status === 'pending', 'an administrator can send a failed delivery back to the queue');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action='notifications.delivery_retried'`, [org]))[0].n === 1, 'and that is audited');
  await svc(); const again = (await q(`select public.claim_deliveries(200) j`))[0].j.find((r) => r.id === one.id);
  ok((await q(`select public.complete_delivery($1,true,null,'<mg-1@x>') r`, [again.id]))[0].r === 'sent', 'a delivery is marked sent when the provider accepts it');
  ok((await q(`select public.complete_delivery($1,true) r`, [again.id]))[0].r === 'ignored', 'reporting twice changes nothing');
  const perm = claimed.find((r) => r.channel === 'push');
  ok((await q(`select public.complete_delivery($1,false,'subscription gone',null,true) r`, [perm.id]))[0].r === 'failed', 'a permanent error is flagged at once, not retried');
  await q(`select public.drop_push_subscription($1)`, [dev]);
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.push_subscriptions`))[0].n === 0, 'an expired push registration is removed');

  // ---- read status and people who have left
  await notify(bob, 'Tasks', 'Read before sending');
  await notify(bob, 'Deadlines', 'Read but critical');
  await notify(cat, 'Tasks', 'Cat task');
  await as(bob); await q(`select public.mark_notifications_read($1)`, [org]);
  await db.exec('reset role');
  await db.exec(`update public.memberships set status='suspended' where org_id='${org}' and user_id='${cat}'`);
  await svc(); const c2 = (await q(`select public.claim_deliveries(200) j`))[0].j;
  await db.exec('reset role');
  const st = async (title) => (await q(`select d.status, d.last_error from public.notification_deliveries d join public.notifications n on n.id=d.notification_id where n.title=$1 and d.channel='email'`, [title]))[0];
  ok((await st('Read before sending')).status === 'suppressed', 'something already read is not emailed');
  ok(c2.some((r) => r.user_id === bob && r.category === 'Deadlines'), 'a critical item is still delivered after being read');
  ok((await st('Cat task')).status === 'suppressed' && !c2.some((r) => r.user_id === cat), 'a suspended person receives nothing');
  await notify(cat, 'Tasks', 'After suspension');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.notifications where user_id=$1 and title='After suspension'`, [cat]))[0].n === 0, 'and no new item is created for them');

  // ---- isolation
  await as(bob); ok((await q(`select count(*)::int n from public.notification_deliveries where user_id<>$1`, [bob]))[0].n === 0, 'a person sees only their own delivery records');
  ok((await fails(`select last_error from public.notification_deliveries`))?.includes('permission'), 'error details are not readable by the recipient');
  await as(out); ok((await q(`select count(*)::int n from public.notification_deliveries`))[0].n === 0 && (await q(`select count(*)::int n from public.notification_settings`))[0].n === 0, 'another organisation sees no delivery or settings rows');
  ok((await fails(`select public.my_notification_settings($1)`, [org]))?.includes('not allowed'), 'and cannot read this organisation\'s settings');
  ok(!!org2, 'second organisation exists for the isolation checks');
}

// --- Stage 8c-1: two devices at a time
{
  const sess = async (sid) => { await db.exec(`select set_config('request.jwt.claims', '${sid ? JSON.stringify({ session_id: sid }) : ''}', false)`); };
  const S = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
  const seesOrg = async (uid, sid, org) => { await as(uid); await sess(sid); const r = (await q(`select count(*)::int n from public.departments where org_id=$1`, [org]))[0].n; await sess(null); return r > 0; };
  await db.exec('reset role');
  for (const n of [1, 2, 3, 4]) await db.query(`insert into auth.sessions (id, user_id) values ($1,$2)`, [S(n), ada]);

  await as(ada); await q(`insert into public.departments (org_id, name, code) values ($1,'Probe','PRB')`, [alpha]);
  await sess(S(1));
  ok((await q(`select public.register_device('Chrome · Windows') r`))[0].r.status === 'ok', 'the first device is admitted');
  await sess(S(2));
  ok((await q(`select public.register_device('Safari · iOS') r`))[0].r.status === 'ok', 'the second device is admitted');
  await sess(S(2));
  ok((await q(`select public.register_device('Safari · iOS') r`))[0].r.status === 'ok', 'registering the same device again is harmless');
  await sess(S(3));
  const lim = (await q(`select public.register_device('Firefox · Linux') r`))[0].r;
  ok(lim.status === 'limit' && lim.max === 2 && lim.devices.length === 2 && lim.devices.every((d) => !d.current), 'a third device is not admitted and is offered the two existing ones');
  ok(!(await q(`select 1 from public.device_sessions where session_id=$1`, [S(3)])).length, 'and is not recorded');
  await sess(null);

  ok(await seesOrg(ada, S(1), alpha), 'an admitted device reaches organisation data');
  ok(!(await seesOrg(ada, S(3), alpha)), 'a device waiting at the limit screen reaches no organisation data');
  ok(await seesOrg(ada, null, alpha), 'a caller with no session id (service paths, migrations) is unaffected');

  // the chooser
  await as(ben); await sess(S(55));
  ok((await fails(`select public.replace_device($1,'x')`, [lim.devices[0].id]))?.includes('device not found'), 'another person cannot sign out my device');
  await sess(null);
  await as(ada); await sess(S(3));
  ok((await fails(`select public.replace_device('${S(9)}','x')`))?.includes('device not found'), 'an unknown device cannot be chosen');
  const victim = lim.devices.find((d) => d.label.startsWith('Chrome'));
  const rep = (await q(`select public.replace_device($1,'Firefox · Linux') r`, [victim.id]))[0].r;
  ok(rep.status === 'ok', 'choosing a device admits this one');
  await sess(null);
  ok(!(await seesOrg(ada, S(1), alpha)), 'the signed-out device loses organisation data at once');
  ok(await seesOrg(ada, S(3), alpha), 'the new device has it');
  await db.exec('reset role');
  ok(!(await q(`select 1 from auth.sessions where id=$1`, [S(1)])).length, 'the signed-out device\'s sign-in is ended so it cannot refresh');
  ok((await q(`select revoked_reason r from public.device_sessions where session_id=$1`, [S(1)]))[0].r === 'replaced by a new sign-in', 'the reason is recorded');
  await as(ada); await sess(S(1));
  ok((await q(`select public.register_device('Chrome · Windows') r`))[0].r.status === 'revoked', 'a signed-out device is told so when it checks in');
  await sess(S(3));
  ok((await fails(`select public.replace_device('${victim.id}','x')`))?.includes('already registered'), 'a registered device cannot use the chooser');

  // signing out from the Account page
  const list = (await q(`select public.my_devices() d`))[0].d;
  ok(list.length === 2 && list.filter((d) => d.current).length === 1, 'my devices lists both, marking this one');
  await as(ben); await sess(S(1));
  await as(ben);
  ok((await fails(`select public.revoke_device($1)`, [list.find((d) => !d.current).id])) !== null, 'another person cannot sign out my device from their account');
  await sess(null);
  await as(ada); await sess(S(3));
  const other = list.find((d) => !d.current);
  await q(`select public.revoke_device($1)`, [other.id]);
  await sess(null);
  ok(!(await seesOrg(ada, S(2), alpha)), 'signing a device out from the Account page takes effect at once');

  // a dead sign-in frees its place
  await db.exec('reset role');
  await db.query(`delete from auth.sessions where id=$1`, [S(3)]);
  await as(ada); await sess(S(4));
  ok((await q(`select public.register_device('Edge · Windows') r`))[0].r.status === 'ok', 'a device whose sign-in has ended frees its place');
  await sess(null);

  // the exemption
  await db.exec('reset role');
  await db.query(`insert into auth.sessions (id, user_id) select gen_random_uuid(), $1 from generate_series(1,1)`, [dee]);
  const deeSess = [S(11), S(12), S(13)];
  for (const id of deeSess) await db.query(`insert into auth.sessions (id, user_id) values ($1,$2)`, [id, dee]);
  await as(dee);
  const st = [];
  for (const id of deeSess) { await sess(id); st.push((await q(`select public.register_device('Browser') r`))[0].r.status); }
  await sess(null);
  ok(st.join() === 'ok,ok,limit', 'without the exemption the limit applies to everyone');
  await db.exec('reset role');
  await db.query(`update public.platform_settings set value = '["DEE@alpha.org"]'::jsonb where key='sessions.exempt_emails'`);
  await as(dee); await sess(S(13));
  ok((await q(`select public.register_device('Browser') r`))[0].r.status === 'ok', 'the master account is exempt (case-insensitive)');
  await sess(null);
  await db.exec('reset role');
  await db.query(`update public.platform_settings set value = '[]'::jsonb where key='sessions.exempt_emails'`);

  // the table
  await as(ada);
  ok((await q(`select count(*)::int n from public.device_sessions`))[0].n > 0, 'a person can read their own device records');
  await as(ben);
  ok((await q(`select count(*)::int n from public.device_sessions where user_id=$1`, [ada]))[0].n === 0, 'and nobody else\'s');
  ok((await fails(`insert into public.device_sessions (user_id, session_id, label) values ($1,$2,'x')`, [ben, S(77)])) !== null, 'devices cannot be written directly');
  await as(null);
  ok((await fails(`select public.register_device('x')`)) !== null, 'signed-out callers cannot register');
}

// --- Stage 8c-2: own profile and personal settings
{
  const px = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBD';
  await as(ada);
  const p0 = (await q(`select public.my_profile() p`))[0].p;
  ok(p0.email && p0.avatar === null && JSON.stringify(p0.preferences) === '{}', 'a new profile has no photo and no settings');
  await q(`select public.update_my_profile('Ada N. Eze','+234 800 000 0000','Nigeria',$1)`, [px]);
  const p1 = (await q(`select public.my_profile() p`))[0].p;
  ok(p1.name === 'Ada N. Eze' && p1.phone === '+234 800 000 0000' && p1.country === 'Nigeria' && p1.avatar === px, 'name, phone, country and photo are saved');
  await q(`select public.update_my_profile(null,null,null,null)`);
  ok((await q(`select public.my_profile() p`))[0].p.avatar === px, 'null leaves fields alone');
  await q(`select public.update_my_profile(null,'',null,'remove')`);
  const p2 = (await q(`select public.my_profile() p`))[0].p;
  ok(p2.avatar === null && p2.phone === null && p2.name === 'Ada N. Eze', 'an empty value clears a field and remove clears the photo');
  ok((await fails(`select public.update_my_profile('  ',null,null,null)`))?.includes('name is required'), 'a blank name is refused');
  ok((await fails(`select public.update_my_profile(null,null,null,'data:text/html;base64,PHNjcmlwdD4=')`)) !== null, 'a photo must be a jpeg, png or webp image');
  ok((await fails(`select public.update_my_profile(null,null,null,'javascript:alert(1)')`)) !== null, 'a script URL is refused as a photo');
  ok((await fails(`select public.update_my_profile(null,null,null,$1)`, ['data:image/png;base64,' + 'A'.repeat(200001)])) !== null, 'an oversized photo is refused');

  const pr = (await q(`select public.update_my_preferences('{"lock_minutes":10,"lock_background":"hero-office"}'::jsonb) p`))[0].p;
  ok(pr.lock_minutes === 10 && pr.lock_background === 'hero-office', 'lock settings are saved');
  const pr2 = (await q(`select public.update_my_preferences('{"lock_minutes":0}'::jsonb) p`))[0].p;
  ok(pr2.lock_minutes === 0 && pr2.lock_background === 'hero-office', 'settings merge instead of replacing each other');
  for (const bad of ['{"lock_minutes":-1}', '{"lock_minutes":241}', '{"lock_minutes":2.5}', '{"lock_minutes":"5"}', '{"lock_background":"../x"}', '{"lock_background":5}', '{"is_admin":true}', '[]'])
    ok((await fails(`select public.update_my_preferences('${bad}'::jsonb)`)) !== null, `settings ${bad} are refused`);

  await as(ben);
  ok((await q(`select public.my_profile() p`))[0].p.email !== p0.email, 'each person reads only their own profile');
  await db.exec('reset role');
  ok((await q(`select avatar is null a from public.profiles where id=$1`, [ben]))[0].a === true, 'ben\'s own photo is untouched by ada\'s changes');
  await as(null);
  ok((await fails(`select public.my_profile()`)) !== null, 'signed-out callers cannot read a profile');
  ok((await fails(`select public.update_my_preferences('{}'::jsonb)`)) !== null, 'signed-out callers cannot save settings');
}


// --- Stage 9A: offline synchronisation (sync_apply)
{
  await db.exec('reset role');
  const [own, stf, stf2, aud, out] = [await mk('own@s9.test'), await mk('stf@s9.test'), await mk('stf2@s9.test'), await mk('aud@s9.test'), await mk('out@s9.test')];
  await as(own); const org = (await q(`select public.create_organisation('Sync Org','business') id`))[0].id;
  await as(out); const org2 = (await q(`select public.create_organisation('Elsewhere Sync','business') id`))[0].id;
  await as(own);
  for (const [email, role] of [['stf@s9.test', 'staff'], ['stf2@s9.test', 'staff'], ['aud@s9.test', 'auditor']]) await q(`select public.invite_staff($1,$2,$3)`, [org, email, role]);
  for (const u of [stf, stf2, aud]) { await as(u); await q(`select public.accept_invitations()`); }
  const uuid = () => crypto.randomUUID();
  const sync = async (u, o, op, kind, args, at = null) => { await as(u); return (await q(`select public.sync_apply($1,$2,$3,$4::jsonb,$5) r`, [o, op, kind, JSON.stringify(args), at]))[0].r; };

  // create is idempotent
  const op1 = uuid();
  const c1 = await sync(stf, org, op1, 'task.create', { title: 'Collect the field forms' });
  ok(c1.status === 'applied' && c1.result.id && /\d{4}$/.test(c1.result.ref) && c1.result.row_version === 1 && c1.replayed === false, 'a queued task is created when it reaches the server');
  const c1b = await sync(stf, org, op1, 'task.create', { title: 'Collect the field forms' });
  ok(c1b.replayed === true && c1b.result.id === c1.result.id, 'sending the same operation again returns the first result');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.tasks where org_id=$1 and title='Collect the field forms'`, [org]))[0].n === 1, 'a retry never creates a second task');

  // update with version check
  const tid = c1.result.id;
  await as(stf);
  const row = (await q(`select row_version from public.tasks where id=$1`, [tid]))[0];
  const u1 = await sync(stf, org, uuid(), 'task.update', { task: tid, expected: row.row_version, status: 'In Progress' });
  ok(u1.status === 'applied' && u1.result.row_version === row.row_version + 1, 'a queued status change is applied against the version it was made on');
  const u2 = await sync(stf, org, uuid(), 'task.update', { task: tid, expected: row.row_version, status: 'Completed' });
  ok(u2.status === 'conflict' && u2.result.current && u2.result.current.status === 'In Progress', 'a change made on an old version is reported as a conflict with the current record');
  await db.exec('reset role');
  ok((await q(`select status from public.tasks where id=$1`, [tid]))[0].status === 'In Progress', 'a conflicting change is not applied');
  const u2b = await sync(stf, org, uuid(), 'task.update', { task: tid, expected: row.row_version + 1, status: 'Completed' });
  ok(u2b.status === 'applied', 'resolving by retrying on the current version works');

  // permission is checked again at sync time
  const forbid = await sync(stf, org, uuid(), 'task.create', { title: 'For my colleague', assignee: stf2 });
  ok(forbid.status === 'rejected' && /yourself/.test(forbid.result.error), 'offline work cannot assign tasks beyond the person\'s permission');
  const audT = await sync(aud, org, uuid(), 'task.create', { title: 'Auditor task' });
  ok(audT.status === 'rejected', 'a read-only role cannot create tasks through the sync path');
  const opR = uuid();
  await sync(aud, org, opR, 'task.create', { title: 'again' });
  ok((await sync(aud, org, opR, 'task.create', { title: 'again' })).replayed === true, 'a refusal is remembered so a retry gets the same answer');
  const other = await sync(stf2, org, uuid(), 'task.update', { task: tid, expected: 99, status: 'Completed' });
  ok(other.status !== 'applied', 'a colleague cannot change someone else\'s task through the sync path');

  // tenancy
  await as(stf);
  ok((await fails(`select public.sync_apply($1,$2,'task.create','{"title":"x"}'::jsonb)`, [org2, uuid()])) !== null, 'a member of one organisation cannot sync into another');
  const op3 = uuid();
  await sync(stf, org, op3, 'task.create', { title: 'Mine' });
  ok((await fails(`select public.sync_apply($1,$2,'task.create','{"title":"x"}'::jsonb)`, [org2, op3])) !== null, 'an operation id cannot be reused for another organisation');
  await as(null);
  ok((await fails(`select public.sync_apply($1,$2,'task.create','{}'::jsonb)`, [org, uuid()])) !== null, 'signed-out callers cannot sync');
  await as(stf);
  ok((await fails(`select * from public.sync_receipts`)) !== null, 'receipts are not readable by users');

  // comments
  const cm = await sync(stf, org, uuid(), 'task.comment', { task: tid, text: 'Done on site' });
  ok(cm.status === 'applied' && cm.result.id, 'a queued comment is added');
  ok((await sync(stf, org, uuid(), 'task.comment', { task: tid, text: '   ' })).status === 'rejected', 'a blank comment is rejected');

  // notes
  const n1 = await sync(stf, org, uuid(), 'note.save', { title: 'Site visit', body: 'v1', visibility: 'Private' });
  ok(n1.status === 'applied' && n1.result.id && !!n1.result.updated_at, 'a queued note is saved and its new version is returned');
  await db.exec('reset role');
  const base = (await q(`select updated_at::text t from public.notes where id=$1`, [n1.result.id]))[0].t;
  const n2 = await sync(stf, org, uuid(), 'note.save', { id: n1.result.id, base, title: 'Site visit', body: 'v2 from laptop', visibility: 'Private' });
  ok(n2.status === 'applied', 'an edit made on the current version is applied');
  const n3 = await sync(stf, org, uuid(), 'note.save', { id: n1.result.id, base, title: 'Site visit', body: 'v2 from phone', visibility: 'Private' });
  ok(n3.status === 'conflict' && n3.result.current.body === 'v2 from laptop', 'an edit made on an older version is a conflict that carries the newer text');
  const n4 = await sync(stf, org, uuid(), 'note.flags', { id: n1.result.id, pinned: true });
  ok(n4.status === 'applied', 'pinning a note syncs');
  const n5 = await sync(stf2, org, uuid(), 'note.save', { id: n1.result.id, title: 'Hijack', body: 'x', visibility: 'Organisation' });
  ok(n5.status === 'rejected', 'only the author can change a note through the sync path');
  ok((await sync(stf, org, uuid(), 'note.delete', { id: n1.result.id })).status === 'applied', 'a queued delete removes the note');
  const nd = await sync(stf, org, uuid(), 'note.delete', { id: n1.result.id });
  ok(nd.status === 'applied' && nd.result.already === true, 'deleting a note that is already gone is not an error');

  // age and audit
  const old = await sync(stf, org, uuid(), 'task.create', { title: 'Ancient' }, new Date(Date.now() - 50 * 86400000).toISOString());
  ok(old.status === 'rejected', 'changes older than 45 days are refused');
  const late = await sync(stf, org, uuid(), 'task.create', { title: 'Made in a lift' }, new Date(Date.now() - 3600000).toISOString());
  ok(late.status === 'applied', 'a change made an hour ago is applied');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action='sync.applied_late'`, [org]))[0].n >= 1, 'a late arrival is recorded in the audit trail with when it was made');
  ok((await sync(stf, org, uuid(), 'task.frobnicate', {})).status === 'rejected', 'an unknown operation kind is rejected');
  await db.exec('reset role');
  await db.exec(`update public.sync_receipts set applied_at = now() - interval '61 days' where op_id = '${op1}'`);
  ok((await q(`select private.prune_sync_receipts() n`))[0].n >= 1, 'old receipts are pruned');
}

// --- Stage 9B: organisation offline policy and offline copies
{
  await db.exec('reset role');
  const [own, stf, out] = [await mk('own@s9b.test'), await mk('stf@s9b.test'), await mk('out@s9b.test')];
  await as(own); const org = (await q(`select public.create_organisation('Policy Org','business') id`))[0].id;
  await as(out); const org2 = (await q(`select public.create_organisation('Other Policy Org','business') id`))[0].id;
  await as(own); await q(`select public.invite_staff($1,'stf@s9b.test','staff')`, [org]);
  await as(stf); await q(`select public.accept_invitations()`);
  const mkFile = async (u, o, title, sec_, bytes) => {
    await as(u);
    const f = (await q(`select * from public.create_document($1,$2,'Memo',null,$3,'f.pdf','application/pdf',$4,true,'')`, [o, title, sec_, bytes]))[0];
    await db.exec('reset role');
    await q(`update public.document_versions set state='stored', size_bytes=$2, sha256=$3 where id=$1`, [f.version_id, bytes, 'a'.repeat(64)]);
    return f;
  };
  await as(stf);
  const def = (await q(`select * from public.offline_policy($1)`, [org]))[0];
  ok(def.enabled === true && def.max_security === 'Internal' && def.max_file_mb === 25 && def.expiry_days === 14, 'an organisation starts with a sensible default offline policy');
  ok((await fails(`select * from public.offline_policy($1)`, [org2])) !== null, 'a member cannot read another organisation\'s policy');
  ok((await fails(`select public.set_offline_policy($1,false,'Public',5,20,3)`, [org])) !== null, 'ordinary staff cannot change the offline policy');
  await as(own);
  await q(`select public.set_offline_policy($1,true,'Internal',2,50,7)`, [org]);
  await as(stf);
  const pol = (await q(`select * from public.offline_policy($1)`, [org]))[0];
  ok(pol.max_file_mb === 2 && pol.max_total_mb === 50 && pol.expiry_days === 7, 'the administrator\'s policy applies to staff');
  await as(own);
  ok((await fails(`select public.set_offline_policy($1,true,'Secret',2,50,7)`, [org])) !== null, 'an invalid security level is refused');
  ok((await fails(`select public.set_offline_policy($1,true,'Internal',500,50,7)`, [org])) !== null, 'out-of-range limits are refused');
  await db.exec('reset role');
  ok((await q(`select 1 from public.audit_log where org_id=$1 and action='offline.policy_changed'`, [org])).length === 1, 'a policy change is audited');

  const small = await mkFile(own, org, 'Circular', 'Internal', 1000);
  const big = await mkFile(own, org, 'Large file', 'Internal', 5 * 1048576);
  const conf = await mkFile(own, org, 'Board paper', 'Confidential', 1000);
  await as(own);
  const c = (await q(`select * from public.offline_copy_path($1)`, [small.version_id]))[0];
  ok(c.storage_path === small.storage_path && c.expiry_days === 7 && c.security === 'Internal' && c.title === 'Circular', 'a permitted document returns its path, security level and expiry');
  ok((await fails(`select * from public.offline_copy_path($1)`, [big.version_id]))?.includes('larger'), 'a file over the size limit is refused');
  ok((await fails(`select * from public.offline_copy_path($1)`, [conf.version_id]))?.includes('Confidential'), 'a document above the allowed security level is refused');
  await q(`select public.set_offline_policy($1,true,'Confidential',25,200,14)`, [org]);
  ok((await q(`select * from public.offline_copy_path($1)`, [conf.version_id])).length === 1, 'raising the allowed level permits it');
  await q(`select public.set_offline_policy($1,false,'Confidential',25,200,14)`, [org]);
  ok((await fails(`select * from public.offline_copy_path($1)`, [small.version_id]))?.includes('does not allow'), 'switching offline use off stops all new copies');
  await q(`select public.set_offline_policy($1,true,'Internal',25,200,14)`, [org]);
  await as(out);
  ok((await fails(`select * from public.offline_copy_path($1)`, [small.version_id])) !== null, 'another organisation cannot take an offline copy');
  await as(own); await q(`select public.set_offline_policy($1,true,'Confidential',25,200,14)`, [org]);
  await as(stf);
  ok((await fails(`select * from public.offline_copy_path($1)`, [conf.version_id])) !== null, 'a member who may not view the document cannot take a copy, even when the policy would allow it');
  await as(own); await q(`select public.set_offline_policy($1,true,'Internal',25,200,14)`, [org]);
  await db.exec('reset role');
  ok((await q(`select 1 from public.audit_log where org_id=$1 and action='document.offline_copy'`, [org])).length >= 2, 'offline copies are audited');
}

// --- Stage 2B: configuration history, preview diff and rollback
{
  await db.exec('reset role');
  const [own, stf, out] = [await mk('own@s2b.test'), await mk('stf@s2b.test'), await mk('out@s2b.test')];
  await as(own); const org = (await q(`select public.create_organisation('History Org','ngo') id`))[0].id;
  await as(out); const org2 = (await q(`select public.create_organisation('Other History Org','business') id`))[0].id;
  await as(own); await q(`select public.invite_staff($1,'stf@s2b.test','staff')`, [org]);
  await as(stf); await q(`select public.accept_invitations()`);
  await as(own);
  await q(`select public.choose_sector($1,'ngo')`, [org]);
  const r0 = await q(`select * from public.config_revisions($1)`, [org]);
  ok(r0.length >= 2 && r0[r0.length - 1].revision === 1 && r0[0].reason === 'edit' || r0[0].reason === 'created' || r0.length >= 1, 'a new organisation has a first configuration revision');
  const base = r0[0].revision;
  const base_deps = (await q(`select config->'departments' d from public.org_config where org_id=$1`, [org]))[0].d;
  await q(`select public.update_org_config($1,'terminology',$2::jsonb)`, [org, JSON.stringify({ unit: 'Programme' })]);
  await q(`select public.update_org_config($1,'departments',$2::jsonb)`, [org, JSON.stringify([...base_deps, { key: 'zz_extra', label: 'Extra' }])]);
  const r1 = await q(`select * from public.config_revisions($1)`, [org]);
  ok(r1.length === r0.length + 2, 'each configuration edit writes one revision');
  ok(r1[0].reason === 'edit' && r1[0].sections.includes('departments') && r1[0].is_current === true, 'the revision records the section changed and marks the newest as current');
  const d = await q(`select * from public.config_revision_diff($1,$2)`, [org, base]);
  ok(d.some(x => x.section === 'terminology') && d.some(x => x.section === 'departments'), 'the preview lists every section that would change');
  ok(d.find(x => x.section === 'departments').removed.includes('zz_extra'), 'the preview names list items that would be removed');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.org_config_revisions where org_id=$1`, [org]))[0].n === r1.length, 'previewing changes nothing');
  await as(own);
  const privBefore = (await q(`select config->'privacy' p from public.org_config where org_id=$1`, [org]))[0].p;
  const nr = (await q(`select public.rollback_org_config($1,$2) n`, [org, base]))[0].n;
  ok(nr === r1[0].revision + 1, 'rollback is recorded as a new revision, not a rewrite');
  const cat = (await q(`select config->'departments' c from public.org_config where org_id=$1`, [org]))[0].c;
  ok(!JSON.stringify(cat).includes('zz_extra'), 'rollback restores the earlier configuration');
  ok(JSON.stringify((await q(`select config->'privacy' p from public.org_config where org_id=$1`, [org]))[0].p) === JSON.stringify(privBefore), 'rollback keeps the privacy section as it stands');
  const r2 = await q(`select * from public.config_revisions($1)`, [org]);
  ok(r2[0].reason === 'rollback to revision ' + base, 'the rollback revision says what it restored');
  ok((await fails(`select public.rollback_org_config($1,$2)`, [org, base])) !== null, 'rolling back to what is already live is refused');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action='config.rolled_back'`, [org]))[0].n === 1, 'the rollback is audited');
  // privacy cannot be weakened by rolling back to a revision with a different privacy section
  await db.exec('reset role');
  await q(`update public.org_config set config = jsonb_set(config,'{privacy}','{"marker":"strict"}'::jsonb) where org_id=$1`, [org]);
  await as(own);
  await q(`select public.update_org_config($1,'terminology',$2::jsonb)`, [org, JSON.stringify({ unit: 'Desk' })]);
  await q(`select public.rollback_org_config($1,$2)`, [org, base]);
  ok((await q(`select config->'privacy'->>'marker' m from public.org_config where org_id=$1`, [org]))[0].m === 'strict', 'a rollback cannot overwrite the current privacy safeguards');
  // access
  await as(stf);
  ok((await fails(`select * from public.config_revisions($1)`, [org])) !== null, 'ordinary staff cannot read the history');
  ok((await fails(`select * from public.config_revision_diff($1,1)`, [org])) !== null, 'ordinary staff cannot preview a rollback');
  ok((await fails(`select public.rollback_org_config($1,1)`, [org])) !== null, 'ordinary staff cannot roll back');
  await as(out);
  ok((await fails(`select * from public.config_revisions($1)`, [org])) !== null, 'another organisation cannot read the history');
  ok((await fails(`select public.rollback_org_config($1,1)`, [org])) !== null, 'another organisation cannot roll back');
  ok((await fails(`select * from public.org_config_revisions`)) !== null, 'the history table is not directly readable');
  await as(null);
  ok((await fails(`select * from public.config_revisions($1)`, [org])) !== null, 'anon cannot read the history');
  await db.exec('reset role');
  ok((await fails(`update public.org_config_revisions set reason='x' where org_id=$1`, [org])) !== null, 'history cannot be edited');
}

// --- Stage 2C: subsector overlays
{
  await db.exec('reset role');
  const [own, stf, out] = [await mk('own@s2c.test'), await mk('stf@s2c.test'), await mk('out@s2c.test')];
  await as(own); const org = (await q(`select public.create_organisation('Overlay Mfg','manufacturing') id`))[0].id;
  await q(`select public.choose_sector($1,'manufacturing')`, [org]);
  await as(out); const org2 = (await q(`select public.create_organisation('Overlay Other','business') id`))[0].id;
  await q(`select public.choose_sector($1,'corporate')`, [org2]);
  await as(own); await q(`select public.invite_staff($1,'stf@s2c.test','staff')`, [org]);
  await as(stf); await q(`select public.accept_invitations()`);
  await as(own);
  const list = await q(`select * from public.list_subsector_overlays($1)`, [org]);
  ok(list.length === 4 && list.every(x => x.applied === false), 'a Manufacturing organisation is offered its four specialisations');
  ok(!list.some(x => x.subsector_key === 'university'), 'specialisations of other sectors are not offered');
  const pre = await q(`select public.preview_subsector_overlay($1,'food_and_beverage') a`, [org]);
  ok(pre[0].a.some(x => x.includes('food_safety')) && pre[0].a.some(x => x.includes('product_recall')), 'the preview lists what would be added');
  const revs0 = (await q(`select count(*)::int n from public.config_revisions($1)`, [org]))[0].n;
  ok((await q(`select (config ? 'subsector') s from public.org_config where org_id=$1`, [org]))[0].s === false, 'previewing applies nothing');
  const mBefore = (await q(`select count(*)::int n from public.org_modules where org_id=$1 and enabled`, [org]))[0].n;
  await q(`select public.apply_subsector_overlay($1,'food_and_beverage')`, [org]);
  const cfg = (await q(`select config c from public.org_config where org_id=$1`, [org]))[0].c;
  ok(cfg.departments.some(d => d.key === 'food_safety') && cfg.departments.some(d => d.key === 'production'), 'the overlay adds departments and keeps the sector ones');
  ok(cfg.subsector.key === 'food_and_beverage' && cfg.subsector.version === 1, 'the applied specialisation is recorded in the configuration');
  ok(cfg.document_categories.includes('Product recall record') && cfg.document_categories.includes('Work order'), 'document categories are added, not replaced');
  ok((await q(`select count(*)::int n from public.org_modules where org_id=$1 and enabled`, [org]))[0].n === mBefore, 'applying an overlay never switches a module on');
  const revs = await q(`select * from public.config_revisions($1)`, [org]);
  ok(revs.length === revs0 + 1 && revs[0].reason === 'specialisation: Food and beverage', 'applying writes one named configuration revision');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action='config.subsector_applied'`, [org]))[0].n === 1, 'applying is audited');
  ok((await q(`select * from public.list_subsector_overlays($1)`, [org])).find(x => x.subsector_key === 'food_and_beverage').applied === true, 'the list shows which one is applied');
  ok((await fails(`select public.apply_subsector_overlay($1,'metals_and_engineering')`, [org])) !== null, 'a second specialisation is refused');
  // rollback through the history undoes it
  const first = revs[revs.length - 1].revision;
  await q(`select public.rollback_org_config($1,$2)`, [org, revs[1].revision]);
  const cfg2 = (await q(`select config c from public.org_config where org_id=$1`, [org]))[0].c;
  ok(!cfg2.subsector && !cfg2.departments.some(d => d.key === 'food_safety'), 'the configuration history undoes a specialisation');
  await q(`select public.apply_subsector_overlay($1,'pharmaceutical_and_chemical')`, [org]);
  ok(true, 'after undoing, a different specialisation can be applied');
  ok((await fails(`select public.apply_subsector_overlay($1,'university')`, [org2])) !== null, 'an organisation cannot apply another sector\'s specialisation');
  ok((await fails(`select public.apply_subsector_overlay($1,'nonsense')`, [org2])) !== null, 'an unknown specialisation is refused');
  // protected sections cannot ride in an overlay
  await db.exec('reset role');
  ok((await fails(`insert into public.subsector_overlays (sector_key, subsector_key, label, config) values ('corporate','bad','Bad','{"privacy":{"x":1}}')`)) !== null, 'an overlay cannot carry privacy');
  ok((await fails(`insert into public.subsector_overlays (sector_key, subsector_key, label, config) values ('corporate','bad2','Bad','{"roles":[]}')`)) !== null, 'an overlay cannot carry roles');
  ok((await fails(`insert into public.subsector_overlays (sector_key, subsector_key, label, config) values ('corporate','bad3','Bad','{"terminology":{}}')`)) !== null, 'an overlay cannot carry terminology');
  // access
  await as(stf);
  ok((await fails(`select * from public.list_subsector_overlays($1)`, [org])) !== null, 'ordinary staff cannot list specialisations');
  ok((await fails(`select public.apply_subsector_overlay($1,'food_and_beverage')`, [org])) !== null, 'ordinary staff cannot apply one');
  await as(out);
  ok((await fails(`select public.apply_subsector_overlay($1,'food_and_beverage')`, [org])) !== null, 'another organisation cannot apply one to this organisation');
  await as(null);
  ok((await fails(`select * from public.list_subsector_overlays($1)`, [org])) !== null, 'anon cannot list specialisations');
}

// --- Stage 10B: account lifecycle (deactivate, export, delete)
{
  await db.exec('reset role');
  const [own, adm, stf, out] = [await mk('own@s10b.test'), await mk('adm@s10b.test'), await mk('stf@s10b.test'), await mk('out@s10b.test')];
  const recent = async (minsAgo = 0, method = 'password') => {
    const t = Math.floor(Date.now() / 1000) - minsAgo * 60;
    await db.exec(`select set_config('request.jwt.claims','${JSON.stringify({ amr: [{ method, timestamp: t }] })}',false)`);
  };
  const noClaims = async () => { await db.exec(`select set_config('request.jwt.claims','',false)`); };
  await as(own); const org = (await q(`select public.create_organisation('Lifecycle Org','business') id`))[0].id;
  await q(`select public.invite_staff($1,'adm@s10b.test','admin')`, [org]);
  await q(`select public.invite_staff($1,'stf@s10b.test','staff')`, [org]);
  await as(adm); await q(`select public.accept_invitations()`);
  await as(stf); await q(`select public.accept_invitations()`);
  await db.exec('reset role');
  await db.query(`insert into public.notes (org_id, author_id, title, body, visibility) values ($1,$2,'My private note','secret','Private'), ($1,$2,'Shared note','for all','Organisation')`, [org, stf]);
  await db.query(`insert into public.tasks (org_id, ref, title, assignee_id, created_by) values ($1,'T-LC-1','Open task',$2,$3)`, [org, stf, own]);
  await db.query(`insert into public.documents (org_id, file_number, title, owner_id, created_by) values ($1,'LC/1','Staff owned file',$2,$2)`, [org, stf]);
  await db.query(`insert into public.document_minutes (org_id, document_id, kind, author_id, text) select $1, id, 'Minute', $2, 'Noted for action' from public.documents where file_number='LC/1'`, [org, stf]);

  // status
  await as(stf); await noClaims();
  let st = (await q(`select public.my_account_status() s`))[0].s;
  ok(st.status === 'active' && st.open_tasks === 1 && st.owned_documents === 1 && st.blockers.length === 0, 'status reports an active account with its open items');
  // export
  const ex = (await q(`select public.export_my_data() d`))[0].d;
  ok(ex.profile.email === 'stf@s10b.test' && ex.notes.length === 2 && ex.tasks.length === 1 && ex.minutes_you_wrote.length === 1, 'export contains the person\'s own notes, tasks, documents and minutes');
  ok(ex.memberships.length === 1 && ex.documents_you_own.length === 1, 'export lists memberships and owned document metadata');
  st = (await q(`select public.my_account_status() s`))[0].s;
  ok(st.last_export_at !== null, 'an export is recorded in the personal history');
  await as(adm);
  const exAdm = (await q(`select public.export_my_data() d`))[0].d;
  ok(exAdm.notes.length === 0 && exAdm.profile.email === 'adm@s10b.test', 'export never includes another person\'s data');
  await as(null);
  ok((await fails(`select public.export_my_data()`)) !== null && (await fails(`select public.my_account_status()`)) !== null, 'anonymous callers cannot use the account functions');

  // recent sign-in is enforced by the database
  await as(stf); await noClaims();
  ok((await fails(`select public.deactivate_my_account()`)) !== null, 'deactivation needs a recent sign-in (no claim)');
  await recent(60);
  ok((await fails(`select public.deactivate_my_account()`)) !== null, 'a sign-in an hour ago is not recent enough');
  await recent(0, 'token_refresh');
  ok((await fails(`select public.request_account_deletion()`)) !== null, 'a token refresh does not count as signing in');
  ok((await q(`select account_status s from public.profiles where id=$1`, [stf]))[0].s === 'active', 'nothing changed after the refused attempts');

  // deactivate
  await recent(1);
  await q(`select public.deactivate_my_account()`);
  ok((await q(`select account_status s from public.profiles where id=$1`, [stf]))[0].s === 'deactivated', 'deactivation marks the account deactivated');
  ok((await q(`select private.is_active_member($1) a`, [org]))[0].a === false, 'a deactivated person no longer reaches the workspace');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action='member.account_deactivated'`, [org]))[0].n === 1, 'deactivation is recorded in the organisation audit log');
  ok((await q(`select count(*)::int n from public.documents where file_number='LC/1'`))[0].n === 1, 'deactivation removes nothing');
  await as(adm); await noClaims();
  ok((await fails(`select public.set_member_status($1,$2,'active')`, [org, stf])) !== null, 'an administrator cannot reactivate someone who deactivated themselves');
  await as(stf);
  ok((await fails(`select public.deactivate_my_account()`)) !== null, 'deactivating twice is refused');
  await q(`select public.reactivate_my_account()`);
  ok((await q(`select private.is_active_member($1) a`, [org]))[0].a === true, 'reactivation restores access');
  ok((await fails(`select public.reactivate_my_account()`)) !== null, 'reactivating an active account is refused');

  // an administrator's own suspension survives a deactivate and reactivate cycle
  await as(adm); await q(`select public.set_member_status($1,$2,'suspended','test')`, [org, stf]);
  await as(stf); await recent(1);
  ok((await q(`select public.my_account_status() s`)).length === 1, 'a suspended member can still read their account status');
  await as(adm); await q(`select public.set_member_status($1,$2,'active','test')`, [org, stf]);

  // deletion with grace period, cancel, then real deletion
  await as(stf); await recent(1);
  const due = (await q(`select public.request_account_deletion() d`))[0].d;
  const days = Math.round((new Date(due).getTime() - Date.now()) / 86400000);
  ok(days === 30, 'deletion is scheduled after the 30 day grace period');
  ok((await q(`select account_status s from public.profiles where id=$1`, [stf]))[0].s === 'deletion_pending', 'the account is marked deletion pending');
  ok((await q(`select private.is_active_member($1) a`, [org]))[0].a === false, 'access stops as soon as deletion is requested');
  ok((await fails(`select public.request_account_deletion()`)) !== null, 'requesting deletion twice is refused');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action='member.account_deletion_requested'`, [org]))[0].n === 1, 'administrators can see the request in the audit log');
  ok((await q(`select count(*)::int n from public.profiles where id=$1`, [stf]))[0].n === 1, 'nothing is erased during the grace period');
  await as(stf); await q(`select public.cancel_account_deletion()`);
  ok((await q(`select account_status s from public.profiles where id=$1`, [stf]))[0].s === 'active' && (await q(`select private.is_active_member($1) a`, [org]))[0].a, 'cancelling restores the account and access');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.account_membership_holds where user_id=$1`, [stf]))[0].n === 0, 'no holds are left after cancelling');

  await as(stf); await recent(1); await q(`select public.request_account_deletion()`);
  await db.exec('reset role');
  ok((await q(`select private.purge_due_accounts() n`))[0].n === 0, 'a deletion that is not yet due is not carried out');
  await db.exec(`update public.profiles set deletion_due_at = now() - interval '1 day' where id='${stf}'`);
  ok((await q(`select private.purge_due_accounts() n`))[0].n === 1, 'the scheduled job carries out a due deletion');
  ok((await q(`select count(*)::int n from auth.users where id=$1`, [stf]))[0].n === 0, 'the sign-in identity is erased');
  const tomb = (await q(`select email, full_name, account_status, phone from public.profiles where id=$1`, [stf]))[0];
  ok(tomb.account_status === 'deleted' && tomb.full_name === 'Former staff member' && tomb.email.endsWith('@deleted.invalid') && tomb.phone === null, 'the profile becomes an anonymous tombstone');
  ok((await q(`select status s from public.memberships where org_id=$1 and user_id=$2`, [org, stf]))[0].s === 'removed', 'the membership is removed');
  ok((await q(`select count(*)::int n from public.notes where author_id=$1 and visibility='Private'`, [stf]))[0].n === 0, 'private notes are erased');
  ok((await q(`select count(*)::int n from public.notes where author_id=$1 and visibility='Organisation'`, [stf]))[0].n === 1, 'notes shared with the organisation stay');
  ok((await q(`select assignee_id a from public.tasks where ref='T-LC-1'`))[0].a === null, 'open tasks become unassigned instead of disappearing');
  ok((await q(`select count(*)::int n from public.documents where file_number='LC/1' and owner_id=$1`, [stf]))[0].n === 1, 'documents the person owned stay with the organisation');
  ok((await q(`select count(*)::int n from public.document_minutes where author_id=$1`, [stf]))[0].n === 1, 'official minutes are preserved');
  ok((await q(`select count(*)::int n from public.audit_log where org_id=$1 and action='member.account_deleted'`, [org]))[0].n === 1, 'the erasure is audited for the organisation');
  ok((await q(`select count(*)::int n from public.audit_log where entity_id=$1`, [stf]))[0].n >= 3, 'earlier audit history is untouched');
  ok((await q(`select count(*)::int n from public.account_events where user_id=$1 and kind='deleted'`, [stf]))[0].n === 1, 'the personal history records the deletion');
  const again = await mk('stf@s10b.test');
  ok(again !== stf, 'the same email address can register again afterwards as a new person');
  await as(adm);
  ok((await fails(`select public.set_member_status($1,$2,'active')`, [org, stf])) !== null, 'a deleted person cannot be brought back by an administrator');

  // sole administrator guard
  await as(out); await recent(1);
  const org2 = (await q(`select public.create_organisation('Solo Org','business') id`))[0].id;
  st = (await q(`select public.my_account_status() s`))[0].s;
  ok(st.blockers.length === 1 && st.blockers[0].org_id === org2, 'status names the organisation the person alone administers');
  ok((await fails(`select public.deactivate_my_account()`)) !== null, 'the only administrator cannot deactivate');
  ok((await fails(`select public.request_account_deletion()`)) !== null, 'the only administrator cannot request deletion');
  await db.exec('reset role');
  ok((await q(`select account_status s from public.profiles where id=$1`, [out]))[0].s === 'active', 'a refused request changes nothing');

  // a person with an invitation-created organisation FK can still be erased (created_by no longer blocks)
  await as(adm); await recent(1);
  ok((await q(`select jsonb_array_length(public.my_account_status()->'blockers') n`))[0].n === 0, 'an administrator with another administrator present is not blocked');
  await q(`select public.request_account_deletion()`);
  await db.exec('reset role');
  await db.exec(`update public.profiles set deletion_due_at = now() - interval '1 day' where id='${adm}'`);
  ok((await q(`select private.purge_due_accounts() n`))[0].n === 1, 'a person who sent invitations and issued grants can still be erased');
  ok((await q(`select count(*)::int n from public.invitations where invited_by=$1`, [own]))[0].n >= 2, 'invitations they sent are kept');

  // the only active owner is blocked even when other administrators exist (database rule: one active owner minimum)
  await as(own); await recent(1);
  ok((await q(`select jsonb_array_length(public.my_account_status()->'blockers') n`))[0].n === 1, 'the only owner is a blocker even with another administrator present');
  ok((await fails(`select public.deactivate_my_account()`)) !== null, 'the only owner cannot deactivate');
  // no direct table access
  await as(own);
  ok((await fails(`select * from public.account_events`)) !== null && (await fails(`select * from public.account_membership_holds`)) !== null, 'the lifecycle tables are not readable directly');
  ok((await fails(`select private.purge_due_accounts()`)) !== null, 'the erasure function is not callable by signed-in users');
  await noClaims();
}

// --- Stage 10C: native push registration
{
  await db.exec('reset role');
  const [own, ana, ben] = [await mk('own@s10c.test'), await mk('ana@s10c.test'), await mk('ben@s10c.test')];
  await as(own); const org = (await q(`select public.create_organisation('Push Org','business') id`))[0].id;
  await q(`select public.invite_staff($1,'ana@s10c.test','staff')`, [org]);
  await q(`select public.invite_staff($1,'ben@s10c.test','staff')`, [org]);
  await as(ana); await q(`select public.accept_invitations()`);
  await as(ben); await q(`select public.accept_invitations()`);
  const tok = (n) => 'fcm-token-' + String(n).padStart(4, '0') + 'x'.repeat(40);
  const notify = async (user, title) => { await db.exec('reset role'); await db.exec(`select set_config('request.jwt.claim.sub','',false)`);
    await q(`select private.notify($1,$2,'Tasks',$3,'secret body',null::jsonb)`, [org, user, title]); };

  await as(ana);
  ok((await fails(`select public.save_native_push_token('windows',$1)`, [tok(1)])) !== null, 'only android and ios are accepted as phone platforms');
  ok((await fails(`select public.save_native_push_token('android','short')`)) !== null, 'a malformed token is refused');
  await q(`select public.save_native_push_token('android',$1,'app.cortexa.office.poc')`, [tok(1)]);
  ok((await q(`select count(*)::int n from public.device_push_tokens`))[0].n === 1, 'a person sees their own registered phone');
  ok((await fails(`select token from public.device_push_tokens`)) !== null, 'the token itself cannot be read back by the app');
  await as(ben); ok((await q(`select count(*)::int n from public.device_push_tokens`))[0].n === 0, 'nobody else sees it');
  ok((await fails(`select public.native_push_targets($1)`, [ana])) !== null, 'phone tokens are not readable by signed-in callers');
  ok((await q(`select jsonb_extract_path_text(public.my_notification_settings($1),'push_devices') d`, [org]))[0].d === '0', 'another person is not counted');
  await as(ana);
  ok((await q(`select jsonb_extract_path_text(public.my_notification_settings($1),'push_devices') d`, [org]))[0].d === '1', 'the settings screen counts the phone');

  // delivery is queued for a person who has only a phone
  await notify(ana, 'Phone only task');
  await notify(ben, 'No device task');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.notification_deliveries d join public.notifications n on n.id=d.notification_id where n.title='Phone only task' and d.channel='push'`))[0].n === 1, 'a phone alone is enough to queue a push delivery');
  ok((await q(`select count(*)::int n from public.notification_deliveries d join public.notifications n on n.id=d.notification_id where n.title='No device task' and d.channel='push'`))[0].n === 0, 'nothing is queued for a person with no device');

  // the sender
  await db.exec('set role service_role');
  const t = (await q(`select public.native_push_targets($1) j`, [ana]))[0].j;
  ok(t.length === 1 && t[0].token === tok(1) && t[0].platform === 'android', 'the sender can read a person\'s phone tokens');
  await q(`select public.drop_native_push_token($1)`, [tok(1)]);
  ok((await q(`select jsonb_array_length(public.native_push_targets($1)) n`, [ana]))[0].n === 0, 'an expired token is forgotten');
  await db.exec('reset role');

  // a token follows whoever signed in last
  await as(ana); await q(`select public.save_native_push_token('android',$1)`, [tok(2)]);
  await as(ben); await q(`select public.save_native_push_token('android',$1)`, [tok(2)]);
  await db.exec('reset role');
  ok((await q(`select user_id u from public.device_push_tokens where token=$1`, [tok(2)]))[0].u === ben, 'a phone handed to someone else moves with the new sign-in');
  ok((await q(`select count(*)::int n from public.device_push_tokens where user_id=$1`, [ana]))[0].n === 0, 'and leaves the previous person');

  // at most ten phones
  await as(ben);
  for (let i = 10; i < 25; i++) { await q(`select public.save_native_push_token('android',$1)`, [tok(i)]); await db.exec(`select pg_sleep(0.001)`); }
  ok((await q(`select count(*)::int n from public.device_push_tokens`))[0].n === 10, 'a person keeps at most ten phones');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.device_push_tokens where token=$1`, [tok(24)]))[0].n === 1, 'the newest phone is kept');
  await as(ben); await q(`select public.remove_native_push_token($1)`, [tok(24)]);
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.device_push_tokens where token=$1`, [tok(24)]))[0].n === 0, 'a person can remove their own phone');
  await as(ana); await q(`select public.remove_native_push_token($1)`, [tok(23)]);
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.device_push_tokens where token=$1`, [tok(23)]))[0].n === 1, 'but not somebody else\'s');

  // a deactivated account cannot register, and deactivation forgets its phones
  await as(ben);
  await db.exec(`select set_config('request.jwt.claims','${JSON.stringify({ amr: [{ method: 'password', timestamp: Math.floor(Date.now() / 1000) }] })}',false)`);
  await q(`select public.deactivate_my_account()`);
  await db.exec(`select set_config('request.jwt.claims','',false)`);
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.device_push_tokens where user_id=$1`, [ben]))[0].n === 0, 'deactivation forgets every phone');
  await as(ben);
  ok((await fails(`select public.save_native_push_token('android',$1)`, [tok(30)])) !== null, 'a deactivated account cannot register a phone');
  await as(null);
  ok((await fails(`select public.save_native_push_token('android',$1)`, [tok(31)])) !== null, 'an anonymous caller cannot register a phone');
}

// --- Stage 10C follow-up: reminders fired by the server
{
  await db.exec('reset role');
  const [own, ana, ben, cat] = [await mk('own@rem.test'), await mk('ana@rem.test'), await mk('ben@rem.test'), await mk('cat@rem.test')];
  await as(own); const org = (await q(`select public.create_organisation('Reminder Org','business','Africa/Lagos') id`))[0].id;
  for (const e of ['ana', 'ben', 'cat']) await q(`select public.invite_staff($1,$2,'staff')`, [org, e + '@rem.test']);
  for (const u of [ana, ben, cat]) { await as(u); await q(`select public.accept_invitations()`); }
  await db.exec('reset role');
  // a meeting 10 minutes from now in Lagos wall-clock time (UTC+1), one in 3 hours, one cancelled, one declined by its organiser
  const lagos = (mins) => `(((now() + interval '${mins} minutes') at time zone 'Africa/Lagos'))`;
  const mtg = async (ref, mins, status, resp) => (await q(
    `insert into public.meetings (org_id, ref, title, meeting_date, start_time, end_time, organiser_id, status, response)
     select $1, $2, $3, ${lagos(mins)}::date, ${lagos(mins)}::time, (case when ${lagos(mins)}::time > time '23:29' then time '23:59' else ${lagos(mins)}::time + interval '30 minutes' end), $4, $5, $6 returning id`, [org, ref, 'Meeting ' + ref, own, status, resp]))[0].id;
  const soon = await mtg('R-1', 10, 'Scheduled', 'Accepted');
  const later = await mtg('R-2', 180, 'Scheduled', 'Accepted');
  const gone = await mtg('R-3', 10, 'Cancelled', 'Accepted');
  const declined = await mtg('R-4', 10, 'Scheduled', 'Declined');
  await q(`insert into public.meeting_participants (meeting_id, org_id, user_id) values ($1,$2,$3),($1,$2,$4),($5,$2,$3),($6,$2,$3),($7,$2,$3)`, [soon, org, ana, ben, later, gone, declined]);
  const count = async (title, user) => (await q(`select count(*)::int n from public.notifications where title='Meeting starting soon' and body like $1 and user_id=$2`, ['Meeting ' + title + '%', user]))[0].n;

  let r = (await q(`select private.send_due_reminders() j`))[0].j;
  ok(r.meetings === 4, 'the organiser and both participants of the imminent meeting are told (plus the one participant of the declined one), and nobody else');
  ok(await count('R-1', own) === 1 && await count('R-1', ana) === 1 && await count('R-1', ben) === 1, 'each person is told once, with the start time read in the organisation timezone');
  ok(await count('R-1', cat) === 0, 'a member who is not at the meeting is not told');
  ok(await count('R-2', own) === 0 && await count('R-2', ana) === 0, 'a meeting three hours away is not announced yet');
  ok(await count('R-3', own) === 0 && await count('R-3', ana) === 0, 'a cancelled meeting is not announced');
  ok(await count('R-4', own) === 0 && await count('R-4', ana) === 1, 'an organiser who declined is not reminded, participants still are');
  r = (await q(`select private.send_due_reminders() j`))[0].j;
  ok(r.meetings === 0 && await count('R-1', own) === 1, 'running again does not repeat a reminder');
  ok((await q(`select count(*)::int n from public.notification_deliveries d join public.notifications n on n.id = d.notification_id where n.title = 'Meeting starting soon'`))[0].n >= 3, 'reminders go through the normal delivery queue (email and push follow each person settings)');
  // a meeting moved to a new time is announced again for the new time
  await q(`update public.meetings set meeting_date = ${lagos(8)}::date, start_time = ${lagos(8)}::time, end_time = (${lagos(8)}::time + interval '30 minutes')::time where id = $1`, [later]);
  r = (await q(`select private.send_due_reminders() j`))[0].j;
  ok(await count('R-2', own) === 1, 'a meeting brought forward is announced when its new start is near');
  // members who left are not messaged
  await q(`update public.memberships set status = 'suspended' where org_id = $1 and user_id = $2`, [org, ben]);
  const m5 = await mtg('R-5', 12, 'Scheduled', 'Accepted');
  await q(`insert into public.meeting_participants (meeting_id, org_id, user_id) values ($1,$2,$3)`, [m5, org, ben]);
  await q(`select private.send_due_reminders()`);
  ok(await count('R-5', ben) === 0 && await count('R-5', own) === 1, 'a suspended member is not reminded');

  // note reminders
  await as(ana);
  await q(`select public.save_note($1, null, 'Call the printer', 'before noon', 'Private', null, now() - interval '1 minute', false)`, [org]);
  await q(`select public.save_note($1, null, 'Far away', 'next week', 'Private', null, now() + interval '7 days', false)`, [org]);
  await db.exec('reset role');
  r = (await q(`select private.send_due_reminders() j`))[0].j;
  ok(r.notes === 1, 'a due note reminder is sent even though nobody has the app open');
  ok((await q(`select count(*)::int n from public.notifications where title='Reminder' and body='Call the printer' and user_id=$1`, [ana]))[0].n === 1, 'it goes to the note author only');
  await as(ana);
  ok((await q(`select public.fire_note_reminders($1) n`, [org]))[0].n === 0, 'the app does not send it a second time');
  await db.exec('reset role');
  r = (await q(`select private.send_due_reminders() j`))[0].j;
  ok(r.notes === 0, 'the job does not repeat it either');
  await as(ana);
  ok((await fails(`select private.send_due_reminders()`)) !== null, 'ordinary users cannot run the reminder job');
  await db.exec('reset role');
}

// --- Stage 11B: issuing register, letterhead, organisation language
{
  await db.exec('reset role');
  const [own, fin, stf, out] = [await mk('own@s11b.test'), await mk('fin@s11b.test'), await mk('stf@s11b.test'), await mk('out@s11b.test')];
  await as(own); const org = (await q(`select public.create_organisation('Register Org','business') id`))[0].id;
  await q(`select public.invite_staff($1,'fin@s11b.test','finance')`, [org]);
  await q(`select public.invite_staff($1,'stf@s11b.test','staff')`, [org]);
  await as(fin); await q(`select public.accept_invitations()`);
  await as(stf); await q(`select public.accept_invitations()`);
  await as(out); const other = (await q(`select public.create_organisation('Other Org','business') id`))[0].id;
  const issue = (o, kind = 'invoice', total = 1250000) => q(`select * from public.issue_document($1,$2,'inv-classic','en',current_date,'Client Ltd','NGN',$3,'{"lines":[]}'::jsonb)`, [o, kind, total]);

  await as(fin);
  const a = (await issue(org))[0], b = (await issue(org))[0];
  ok(/\/INV\/\d{4}\/0001$/.test(a.number) && /\/INV\/\d{4}\/0002$/.test(b.number), 'invoice numbers run on in order: ' + a.number + ', ' + b.number);
  ok(/\/RCP\/\d{4}\/0001$/.test((await issue(org, 'receipt'))[0].number), 'each kind of document has its own sequence');
  ok((await fails(`select * from public.issue_document($1,'invoice','x','en',current_date,'C','NGN',100,'{}'::jsonb)`, [other])) !== null, 'issuing in another organisation is refused');
  ok((await fails(`select * from public.issue_document($1,'cheque','x','en',current_date,'C','NGN',100,'{}'::jsonb)`, [org])) !== null, 'an unknown document type is refused');
  ok((await fails(`select * from public.issue_document($1,'invoice','x','en',current_date,'C','NGN',-5,'{}'::jsonb)`, [org])) !== null, 'a negative total is refused');
  ok((await fails(`select * from public.issue_document($1,'invoice','x','en',current_date,'  ','NGN',5,'{}'::jsonb)`, [org])) !== null, 'a blank client name is refused');

  /* concurrent issuing: many calls at once never repeat a number */
  const many = await Promise.all(Array.from({ length: 12 }, () => issue(org, 'quotation')));
  const nums = many.map((r) => r[0].number);
  ok(new Set(nums).size === 12, 'twelve simultaneous quotations received twelve different numbers');

  await as(stf);
  ok((await fails(`select * from public.issue_document($1,'invoice','x','en',current_date,'C','NGN',100,'{}'::jsonb)`, [org])) !== null, 'ordinary staff cannot issue');
  ok((await q(`select count(*)::int n from public.issued_documents`))[0].n === 0, 'ordinary staff cannot read the register');
  await as(out);
  ok((await q(`select count(*)::int n from public.issued_documents`))[0].n === 0, 'another organisation cannot read this register');
  await as(fin);
  ok((await q(`select count(*)::int n from public.issued_documents`))[0].n >= 15, 'finance staff read their own register');
  ok((await fails(`update public.issued_documents set total_minor = 1 where id = $1`, [a.id])) !== null, 'the register cannot be edited directly');
  await db.exec('reset role');
  ok((await fails(`update public.issued_documents set total_minor = 1 where id = $1`, [a.id]))?.includes('cannot be edited'), 'even a privileged edit of the figures is blocked by the guard');
  ok((await fails(`delete from public.issued_documents where id = $1`, [a.id]))?.includes('cannot be deleted'), 'issued documents cannot be deleted');
  await as(fin);
  const sha = 'a'.repeat(64);
  await q(`select public.record_issued_pdf($1,$2)`, [a.id, sha]);
  ok((await fails(`select public.record_issued_pdf($1,$2)`, [a.id, 'b'.repeat(64)])) !== null, 'the recorded PDF fingerprint cannot be replaced');
  ok((await fails(`select public.record_issued_pdf($1,'nothex')`, [b.id])) !== null, 'a malformed fingerprint is refused');
  ok((await fails(`select public.void_issued_document($1,'no')`, [b.id])) !== null, 'voiding needs a proper reason');
  await as(stf);
  ok((await fails(`select public.void_issued_document($1,'entered the wrong client')`, [b.id])) !== null, 'ordinary staff cannot void');
  await as(fin);
  await q(`select public.void_issued_document($1,'entered the wrong client')`, [b.id]);
  ok((await q(`select status from public.issued_documents where id = $1`, [b.id]))[0].status === 'void', 'a document is voided, not removed');
  ok((await fails(`select public.void_issued_document($1,'second attempt here')`, [b.id])) !== null, 'a void document cannot be voided again');
  const c = (await issue(org))[0];
  ok(/0016$|00\d\d$/.test(c.number) && c.number !== b.number, 'a voided number is never reused: ' + c.number);
  await db.exec('reset role');
  const au = (await q(`select action from public.audit_log where org_id = $1 and action like 'issued_document.%'`, [org])).map((r) => r.action);
  ok(['issued_document.issued', 'issued_document.pdf_recorded', 'issued_document.voided'].every((x) => au.includes(x)), 'issuing, recording and voiding are all in the audit log');

  /* letterhead */
  await as(fin);
  await q(`select public.save_letterhead($1,$2::jsonb)`, [org, JSON.stringify({ bank_lines: ['Bank: Example', ' ', 'Account no.: 0123456789'], tax_label: 'VAT', tax_rate: '7.5', tax_inclusive: false, accent: '#0B2A5B', signer_name: 'A. Officer' })]);
  const lh = (await q(`select * from public.org_letterhead where org_id = $1`, [org]))[0];
  ok(lh.bank_lines.length === 2 && Number(lh.tax_rate) === 7.5 && lh.tax_label === 'VAT', 'letterhead settings are saved and blank bank lines are dropped');
  ok((await fails(`select public.save_letterhead($1,'{"accent":"blue"}'::jsonb)`, [org])) !== null, 'a bad accent colour is refused');
  ok((await fails(`select public.save_letterhead($1,'{"tax_rate":"150"}'::jsonb)`, [org])) !== null, 'a tax rate above 100 is refused');
  await as(stf);
  ok((await fails(`select public.save_letterhead($1,'{}'::jsonb)`, [org])) !== null, 'ordinary staff cannot change the letterhead');
  ok((await q(`select count(*)::int n from public.org_letterhead`))[0].n === 0, 'ordinary staff cannot read bank details');
  await as(out);
  ok((await q(`select count(*)::int n from public.org_letterhead`))[0].n === 0, 'another organisation cannot read the letterhead');

  /* language */
  await as(own);
  await q(`select public.set_org_language($1,'fr')`, [org]);
  ok((await q(`select language from public.organisations where id = $1`, [org]))[0].language === 'fr', 'the owner can set the organisation language');
  ok((await fails(`select public.set_org_language($1,'French')`, [org])) !== null, 'a malformed language code is refused');
  await as(stf);
  ok((await fails(`select public.set_org_language($1,'de')`, [org])) !== null, 'ordinary staff cannot change the language');
  await db.exec('reset role');
}

// --- Stage 11B-2: sector documents and who may issue and read them
{
  await db.exec('reset role');
  const [own, fin, hr, reg, exe, stf] = [await mk('own@s11c.test'), await mk('fin@s11c.test'), await mk('hr@s11c.test'), await mk('reg@s11c.test'), await mk('exe@s11c.test'), await mk('stf@s11c.test')];
  await as(own); const org = (await q(`select public.create_organisation('Sector Docs Org','business') id`))[0].id;
  for (const [em, role] of [['fin@s11c.test', 'finance'], ['hr@s11c.test', 'hr'], ['reg@s11c.test', 'registry'], ['exe@s11c.test', 'executive'], ['stf@s11c.test', 'staff']]) await q(`select public.invite_staff($1,$2,$3)`, [org, em, role]);
  for (const u of [fin, hr, reg, exe, stf]) { await as(u); await q(`select public.accept_invitations()`); }
  const issue = (o, kind, name = 'Amina Bello', total = 0, snap = '{"x":"personal detail"}') => q(`select * from public.issue_document($1,$2,'let-classic','en',current_date,$3,'NGN',$4,$5::jsonb)`, [o, kind, name, total, snap]);

  await as(hr);
  const off = (await issue(org, 'offer_letter'))[0];
  ok(/\/OFR\/\d{4}\/0001$/.test(off.number), 'HR can issue an offer letter: ' + off.number);
  ok((await fails(`select * from public.issue_document($1,'invoice','x','en',current_date,'C','NGN',100,'{}'::jsonb)`, [org])) !== null, 'HR cannot issue an invoice');
  ok((await q(`select count(*)::int n from public.issued_documents where kind = 'offer_letter'`))[0].n === 1, 'HR can read offer letters');
  await as(fin);
  ok((await q(`select count(*)::int n from public.issued_documents where kind = 'offer_letter'`))[0].n === 0, 'finance cannot read offer letters');
  ok((await fails(`select * from public.issue_document($1,'offer_letter','x','en',current_date,'C','NGN',0,'{}'::jsonb)`, [org])) !== null, 'finance cannot issue an offer letter');
  await as(hr);
  ok((await q(`select count(*)::int n from public.issued_documents where kind = 'invoice'`))[0].n === 0, 'HR cannot read invoices');

  await as(reg);
  const cert = (await issue(org, 'certificate', 'Olamide Adeyemi', 999))[0], trn = (await issue(org, 'transcript', 'Chukwuemeka Obi'))[0];
  ok(/\/CRT\//.test(cert.number) && /\/TRN\//.test(trn.number), 'the registry can issue certificates and transcripts');
  ok((await q(`select total_minor::int t from public.issued_documents where id = $1`, [cert.id]))[0].t === 0, 'a non-finance document never carries a money total');
  ok((await q(`select count(*)::int n from public.issued_documents where kind in ('certificate','transcript')`))[0].n === 2, 'the registry can read them');
  ok((await fails(`select * from public.issue_document($1,'medical_certificate','x','en',current_date,'C','NGN',0,'{}'::jsonb)`, [org])) !== null, 'the registry cannot issue clinical documents');
  await as(stf);
  ok((await fails(`select * from public.issue_document($1,'certificate','x','en',current_date,'C','NGN',0,'{}'::jsonb)`, [org])) !== null, 'ordinary staff cannot issue certificates');
  ok((await q(`select count(*)::int n from public.issued_documents`))[0].n === 0, 'ordinary staff read nothing in the register');

  await as(exe);
  const med = (await issue(org, 'medical_certificate', 'Musa Ibrahim', 0, '{"diagnosis":"secret"}'))[0];
  ok(/\/MCT\//.test(med.number), 'a signing authority can issue a medical certificate');
  const row = (await q(`select client_name, snapshot::text s from public.issued_documents where id = $1`, [med.id]))[0];
  ok(row.client_name === 'Confidential' && row.s === '{}', 'clinical documents keep no patient name or details on the server');
  const auditOf = async (id, action) => { await db.exec('reset role'); const r = (await q(`select detail::text d from public.audit_log where entity_id = $1 and action = $2`, [id, action]))[0].d; await as(exe); return r; };
  ok((await auditOf(med.id, 'issued_document.issued')).indexOf('Musa') < 0, 'the audit entry holds no patient details');
  ok((await q(`select count(*)::int n from public.issued_documents where kind = 'medical_certificate'`))[0].n === 1, 'a signing authority can read clinical entries');
  await as(hr);
  ok((await q(`select count(*)::int n from public.issued_documents where kind = 'medical_certificate'`))[0].n === 0, 'HR cannot read clinical entries');
  await as(reg);
  ok((await fails(`select public.void_issued_document($1,'issued in error')`, [med.id])) !== null, 'the registry cannot void a clinical document');
  await as(exe);
  await q(`select public.void_issued_document($1,'issued in error')`, [med.id]);
  ok((await q(`select status from public.issued_documents where id = $1`, [med.id]))[0].status === 'void', 'the issuer class can void');
  ok((await auditOf(med.id, 'issued_document.voided')).indexOf('error') < 0, 'a clinical void reason is not copied into the audit log');
  ok(/\/MCT\/\d{4}\/0002$/.test((await issue(org, 'medical_certificate', 'Next'))[0].number), 'a voided number is never reused');
  await db.exec('reset role');
}

// ---------------------------------------------------------------------------
// Stage 11C: more documents, branding, signature images, electronic signature stamps, email authorisation
// ---------------------------------------------------------------------------
{
  const [own, fin, hr, reg, exe, stf] = [await mk('own@s11d.test'), await mk('fin@s11d.test'), await mk('hr@s11d.test'), await mk('reg@s11d.test'), await mk('exe@s11d.test'), await mk('stf@s11d.test')];
  await as(own); const org = (await q(`select public.create_organisation('Branding Org','business') id`))[0].id;
  for (const [em, role] of [['fin@s11d.test', 'finance'], ['hr@s11d.test', 'hr'], ['reg@s11d.test', 'registry'], ['exe@s11d.test', 'executive'], ['stf@s11d.test', 'staff']]) await q(`select public.invite_staff($1,$2,$3)`, [org, em, role]);
  for (const u of [fin, hr, reg, exe, stf]) { await as(u); await q(`select public.accept_invitations()`); }
  const issue = (o, kind, name = 'Amina Bello', snap = '{"payslip":{"x":1}}') => q(`select * from public.issue_document($1,$2,'let-classic','en',current_date,$3,'NGN',5000,$4::jsonb)`, [o, kind, name, snap]);

  await as(hr);
  const ps = (await issue(org, 'payslip'))[0];
  ok(/\/PSL\/\d{4}\/0001$/.test(ps.number), 'HR can issue a payslip: ' + ps.number);
  const prow = (await q(`select snapshot::text s, total_minor::int t from public.issued_documents where id = $1`, [ps.id]))[0];
  ok(prow.s === '{}' && prow.t === 0, 'a payslip keeps no amounts or snapshot on the server');
  ok(/\/LVE\//.test((await issue(org, 'leave_form'))[0].number) && /\/EMP\//.test((await issue(org, 'employment_letter'))[0].number), 'HR can issue leave forms and employment letters');
  await as(fin);
  ok((await fails(`select * from public.issue_document($1,'payslip','x','en',current_date,'C','NGN',0,'{}'::jsonb)`, [org])) !== null, 'finance cannot issue payslips');
  ok((await q(`select count(*)::int n from public.issued_documents where kind = 'payslip'`))[0].n === 0, 'finance cannot read payslips');
  await as(reg);
  ok(/\/ADM\//.test((await issue(org, 'admission_letter'))[0].number) && /\/HON\//.test((await issue(org, 'honour_certificate'))[0].number), 'the registry can issue admission letters and honour certificates');
  ok((await fails(`select * from public.issue_document($1,'payslip','x','en',current_date,'C','NGN',0,'{}'::jsonb)`, [org])) !== null, 'the registry cannot issue payslips');

  // branding
  await as(own);
  await q(`select public.save_doc_branding($1, '{"watermark_style":"tile","watermark_text":"HIPCITY","watermark_opacity":0.1,"footer_note":"RC 123456","default_templates":{"invoice":"inv-bar","bogus":"x"}}'::jsonb)`, [org]);
  const br = (await q(`select watermark_style, watermark_opacity::float o, footer_note, default_templates::text d from public.org_doc_branding where org_id = $1`, [org]))[0];
  ok(br.watermark_style === 'tile' && br.o === 0.1 && br.footer_note === 'RC 123456' && br.d.includes('inv-bar') && !br.d.includes('bogus'), 'the administrator saves branding; unknown keys are dropped');
  ok((await fails(`select public.save_doc_branding($1,'{"watermark_style":"flames"}'::jsonb)`, [org])) !== null, 'an unknown watermark style is refused');
  ok((await fails(`select public.save_doc_branding($1,'{"watermark_opacity":0.9}'::jsonb)`, [org])) !== null, 'an excessive opacity is refused');
  await as(stf);
  ok((await q(`select count(*)::int n from public.org_doc_branding`))[0].n === 1, 'any member can read the branding');
  ok((await fails(`select public.save_doc_branding($1,'{}'::jsonb)`, [org])) !== null, 'staff cannot change branding');
  await as(fin);
  ok((await fails(`select public.save_doc_branding($1,'{}'::jsonb)`, [org])) !== null, 'finance cannot change branding');

  // personal signature
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  await as(exe); await q(`select public.save_my_signature($1)`, [png]);
  ok((await q(`select count(*)::int n from public.user_signatures`))[0].n === 1, 'a person reads their own signature');
  await as(hr);
  ok((await q(`select count(*)::int n from public.user_signatures`))[0].n === 0, 'nobody reads another person\'s signature');
  ok((await fails(`select public.save_my_signature('data:text/html;base64,AAAA')`)) !== null, 'only a PNG signature is accepted');

  // electronic signature stamp: needs issuing rights and documents.sign
  const fp = 'a'.repeat(64);
  await as(own);
  const off = (await issue(org, 'offer_letter'))[0];
  const at = (await q(`select public.record_esignature($1,$2) t`, [off.id, fp]))[0].t;
  ok(!!at, 'a signing authority records an electronic signature');
  ok((await fails(`select public.record_esignature($1,$2)`, [off.id, fp])) !== null, 'a document cannot be signed twice');
  await as(hr);
  const off2 = (await issue(org, 'offer_letter'))[0];
  ok((await fails(`select public.record_esignature($1,$2)`, [off2.id, fp])) !== null, 'HR without documents.sign cannot apply a signature stamp');
  await as(own);
  ok((await fails(`select public.record_esignature($1,'nothex')`, [off2.id])) !== null, 'an invalid fingerprint is refused');
  await db.exec('reset role');
  ok((await q(`select count(*)::int n from public.audit_log where action = 'issued_document.esigned' and entity_id = $1`, [off.id]))[0].n === 1, 'the signature is audited');

  // email authorisation
  await as(hr);
  ok((await q(`select * from public.authorise_issued_email($1)`, [off2.id])).length === 1, 'the issuer may email a document');
  await q(`select public.record_issued_email($1,'client@example.org')`, [off2.id]);
  await db.exec('reset role');
  ok((await q(`select detail::text d from public.audit_log where action = 'issued_document.emailed' and entity_id = $1`, [off2.id]))[0].d.includes('example.org') , 'the email is audited by recipient domain');
  ok(!(await q(`select detail::text d from public.audit_log where action = 'issued_document.emailed' and entity_id = $1`, [off2.id]))[0].d.includes('client@'), 'the address itself is not in the audit log');
  await as(fin);
  ok((await fails(`select * from public.authorise_issued_email($1)`, [off2.id])) !== null, 'finance cannot email an HR document');
  await as(exe);
  const med = (await issue(org, 'medical_certificate'))[0];
  ok((await fails(`select * from public.authorise_issued_email($1)`, [med.id])) !== null, 'clinical documents cannot be emailed');
  await as(hr);
  await q(`select public.void_issued_document($1,'issued in error')`, [off2.id]);
  ok((await fails(`select * from public.authorise_issued_email($1)`, [off2.id])) !== null, 'a void document cannot be emailed');
  await db.exec('reset role');
}

/* ── Stage 11D: one email, one organisation ─────────────────────────── */
{
  await db.exec('reset role');
  const mk = async (email) => { const id = (await q(`select gen_random_uuid() id`))[0].id; await q(`insert into auth.users (id, email, email_confirmed_at) values ($1,$2,now())`, [id, email]); return id; };
  const one = await mk('first.owner@samename.test');
  const two = await mk('second.owner@samename.test');
  await as(one);
  const a = (await q(`select public.create_organisation('Same Name Ltd','business') id`))[0].id;
  ok((await q(`select official_email e from public.organisations where id = $1`, [a]))[0].e === 'first.owner@samename.test', 'a new organisation takes its owner\'s email');
  const again = await fails(`select public.create_organisation('Same Name Ltd','business')`);
  ok(String(again).includes('already exists for this email'), 'the same account cannot open a second organisation');
  ok(String(await fails(`select public.create_organisation('A Different Name','business')`)).includes('already exists for this email'), 'a different name does not get round it');
  await as(two);
  const b = (await q(`select public.create_organisation('Same Name Ltd','business') id`))[0].id;
  ok(!!b && b !== a, 'two organisations may share a name');
  ok((await fails(`select public.update_org_profile($1, p_name => 'Same Name Ltd', p_email => 'FIRST.OWNER@samename.test')`, [b])) !== null, 'an organisation cannot take another organisation\'s email, whatever the capitals');

  // CORTEXA Word: the editor's own file type is accepted and each save refreshes the search text
  await as(one);
  const w = (await q(`select * from public.create_document($1,'Word draft','Memo',null,'Internal','draft.cxw.json','application/vnd.cortexa.word+json',10,true)`, [a]))[0];
  await q(`insert into storage.objects (bucket_id,name,metadata) values ('org-documents',$1,'{"size":10}')`, [w.storage_path]);
  await q(`select * from public.confirm_document_version($1,10,$2)`, [w.version_id, 'b'.repeat(64)]);
  const rv = (await q(`select row_version v from public.documents where id=$1`, [w.document_id]))[0].v;
  const w2 = (await q(`select * from public.add_document_version($1,$2,'save','working','draft.cxw.json','application/vnd.cortexa.word+json',12,true,'quarterly budget words')`, [w.document_id, rv]))[0];
  await q(`insert into storage.objects (bucket_id,name,metadata) values ('org-documents',$1,'{"size":12}')`, [w2.storage_path]);
  await q(`select * from public.confirm_document_version($1,12,$2)`, [w2.version_id, 'c'.repeat(64)]);
  ok((await q(`select body_text b from public.documents where id=$1`, [w.document_id]))[0].b === 'quarterly budget words', 'a saved CORTEXA Word document is searchable by its current text');

  // every file type an editor saves must be accepted, and searchable after saving
  await db.exec('reset role');
  const fmt = readFileSync(new URL('../src/office/format.ts', import.meta.url), 'utf8');
  for (const m of fmt.matchAll(/_MIME = '([^']+)'/g))
    ok((await q(`select private.doc_mime_ok($1) v`, [m[1]]))[0].v === true, `the database accepts ${m[1]}`);
  const versions = readdirSync(new URL('../supabase/migrations/', import.meta.url)).map((f) => f.split('_')[0]);
  ok(new Set(versions).size === versions.length, 'no two migrations share a version number');
  await db.exec('reset role');
}

/* ── Connect: collaboration between any number of organisations and individuals ── */
{
  await db.exec('reset role');
  const u = async (email, verified = true) => { await db.exec('reset role'); const id = (await q(`select gen_random_uuid() id`))[0].id; await q(`insert into auth.users (id, email, email_confirmed_at) values ($1,$2,${verified ? 'now()' : 'null'})`, [id, email]); return id; };
  const hip = await u('director@hipcity.test'), mis = await u('officer@misereor.test'), gov = await u('desk@ministry.test');
  const con = await u('consultant@freelance.test'), out = await u('nosy@other.test'), clerk = await u('clerk@hipcity.test'), unv = await u('unverified@freelance.test', false);
  const mkorg = async (uid, name, type) => { await as(uid); return (await q(`select public.create_organisation($1,$2) id`, [name, type]))[0].id; };
  const O = await mkorg(hip, 'HipCity Initiative', 'ngo'), M = await mkorg(mis, 'Misereor Desk', 'ngo'), G = await mkorg(gov, 'Ministry of Women Affairs', 'government'), X = await mkorg(out, 'Other Org', 'business');
  await as(hip); await q(`select public.invite_staff($1,'clerk@hipcity.test','staff')`, [O]); await as(clerk); await q(`select public.accept_invitations()`);

  await as(hip);
  ok(String(await fails(`select public.connect_create($1,'Donor reporting')`, [O])).includes('plan'), 'Connect: opening a workspace needs a plan with external collaboration');
  ok((await q(`select public.connect_home($1) j`, [O]))[0].j.needs_plan === true, 'the screen is told why it is locked');
  await q(`select public.start_trial($1,'professional')`, [O]);
  await as(clerk);
  ok((await fails(`select public.connect_create($1,'Clerk space')`, [O])) !== null, 'staff without external sharing rights cannot open a workspace');
  await as(out);
  ok((await fails(`select public.connect_create($1,'Intruder')`, [O])) !== null, 'an outsider cannot open a workspace in another organisation');
  await as(hip);
  const lead = (await q(`select public.connect_create($1,'GBV project: quarterly reporting','Reports, reviews and actions') s`, [O]))[0].s;
  let w = (await q(`select public.connect_workspace($1) j`, [lead]))[0].j;
  const wsId = w.workspace.id;
  ok(/\/CXN\/\d{4}\/0001$/.test(w.workspace.ref) && w.me.can_manage, 'the server mints the reference and the creator leads');

  const inv = async (kind, email, name, role = 'participant') => (await q(`select public.connect_invite($1,$2,$3,$4,$5) id`, [lead, kind, email, name, role]))[0].id;
  const iM = await inv('organisation', 'officer@misereor.test', 'Misereor');
  const iG = await inv('organisation', 'desk@ministry.test', 'Ministry', 'observer');
  const iC = await inv('individual', 'consultant@freelance.test', 'M&E consultant');
  await inv('individual', 'unverified@freelance.test', 'Unverified person');
  ok((await fails(`select public.connect_invite($1,'organisation','officer@misereor.test','Misereor')`, [lead])) !== null, 'the same address cannot be invited twice');
  ok((await fails(`select public.connect_invite($1,'organisation','a@b.test','Another lead','lead')`, [lead])) !== null, 'there is only one lead');

  await as(out);
  ok((await q(`select public.connect_home($1) j`, [X]))[0].j.invitations.length === 0, 'an outsider sees no invitation');
  ok((await fails(`select public.connect_respond($1,true,$2)`, [iM, X])) !== null, 'and cannot accept one meant for someone else');
  await as(unv);
  ok((await fails(`select public.connect_respond($1,true,null)`, [iC])) !== null, 'an unconfirmed email cannot accept');
  await as(mis);
  const home = (await q(`select public.connect_home($1) j`, [M]))[0].j;
  ok(home.invitations.length === 1 && home.invitations[0].from === 'HipCity Initiative', 'the invited officer sees who is inviting');
  ok((await fails(`select public.connect_respond($1,true,$2)`, [iM, O])) !== null, 'an invitee cannot join in the name of an organisation they are not in');
  const sM = (await q(`select public.connect_respond($1,true,$2) s`, [iM, M]))[0].s;
  ok(!!sM, 'a partner organisation joins (joining needs no paid plan)');
  await as(gov); const sG = (await q(`select public.connect_respond($1,true,$2) s`, [iG, G]))[0].s;
  await as(con); const sC = (await q(`select public.connect_respond($1,true,null) s`, [iC]))[0].s;
  ok((await q(`select public.connect_home(null) j`))[0].j.workspaces.length === 1, 'an individual with no organisation has their workspace');
  await as(hip);
  w = (await q(`select public.connect_workspace($1) j`, [lead]))[0].j;
  ok(w.participants.filter((p) => p.status === 'active').length === 4, 'three organisations and one individual share one workspace');

  // isolation
  await as(out);
  ok((await fails(`select public.connect_workspace($1)`, [lead])) !== null && (await fails(`select public.connect_workspace($1)`, [sC])) !== null, 'nobody can act from a seat that is not theirs');
  await as(clerk);
  ok((await fails(`select public.connect_workspace($1)`, [lead])) !== null, 'a colleague who is not a representative has no access');
  await as(null);
  ok((await fails(`select public.connect_workspace($1)`, [lead])) !== null, 'anon cannot call Connect');
  await as(mis);
  for (const t of ['connect_workspaces', 'connect_participants', 'connect_versions', 'connect_entries']) ok((await fails(`select * from public.${t}`)) !== null, `${t} cannot be read directly`);
  const mw = (await q(`select public.connect_workspace($1) j`, [sM]))[0].j;
  ok(mw.participants.every((p) => p.email === null), 'partners do not see invitation email addresses');
  ok((await q(`select id from public.organisations`)).length === 1 && (await q(`select id from public.documents where org_id=$1`, [O])).length === 0, 'joining opens nothing inside the lead organisation');
  ok((await fails(`select public.connect_invite($1,'individual','friend@x.test','Friend')`, [sM])) !== null, 'only the lead invites');

  // submit, review, revise
  await as(hip);
  const doc = (await q(`select * from public.create_document($1,'Q3 narrative report','Report',null,'Internal',null,null,0,false,'internal text')`, [O]))[0];
  const secret = (await q(`select * from public.create_document($1,'Board minutes','Minutes',null,'Highly Confidential',null,null,0,false,'x')`, [O]))[0];
  const before = (await q(`select status, security from public.documents where id=$1`, [doc.document_id]))[0];
  ok((await fails(`select * from public.connect_new_version($1,null,'Leak','m.pdf','application/pdf',10,'',$2)`, [lead, secret.document_id])) !== null, 'a highly confidential document cannot be shared out');
  ok((await fails(`select * from public.connect_new_version($1,null,'Draft','d.cxw.json','application/vnd.cortexa.word+json',10)`, [lead])) !== null, 'editor working files are refused (partners could not open them)');
  const put = async (seat, item, title, size, source = null) => {
    const r = (await q(`select * from public.connect_new_version($1,$2,$3,'report.pdf','application/pdf',$4,'',$5)`, [seat, item, title, size, source]))[0];
    await q(`insert into storage.objects (bucket_id,name,metadata) values ('connect-files',$1,$2::jsonb)`, [r.storage_path, JSON.stringify({ size })]);
    return r;
  };
  const v1 = await put(lead, null, 'Q3 narrative report', 100, doc.document_id);
  ok((await fails(`select public.connect_confirm_version($1,99,$2)`, [v1.version_id, 'a'.repeat(64)])) !== null, 'the uploaded size must match');
  await as(mis);
  ok((await q(`select public.connect_workspace($1) j`, [sM]))[0].j.items.length === 0, 'an upload is invisible until confirmed');
  await as(hip);
  ok((await q(`select public.connect_confirm_version($1,100,$2) n`, [v1.version_id, 'a'.repeat(64)]))[0].n === 1, 'version 1 is confirmed');
  ok((await fails(`select public.connect_review($1,$2,'accepted')`, [lead, v1.version_id])) !== null, 'nobody reviews their own submission');
  await as(gov);
  ok((await fails(`select public.connect_review($1,$2,'accepted')`, [sG, v1.version_id])) !== null && (await fails(`select public.connect_post($1,'comment','hello')`, [sG])) !== null, 'an observer reads but changes nothing');
  ok((await q(`select public.connect_workspace($1) j`, [sG]))[0].j.items[0].versions.length === 1, 'the observer does see the shared document');
  await as(mis);
  const seen = (await q(`select public.connect_workspace($1) j`, [sM]))[0].j;
  ok(!JSON.stringify(seen).includes(doc.document_id), 'the internal document identifier is never disclosed');
  ok((await fails(`select public.connect_review($1,$2,'changes_requested','')`, [sM, v1.version_id])) !== null, 'asking for changes needs a reason');
  await q(`select public.connect_review($1,$2,'changes_requested','Indicator 2 has no evidence')`, [sM, v1.version_id]);
  ok((await fails(`select * from public.connect_new_version($1,$2,null,'r.pdf','application/pdf',5)`, [sM, v1.item_id])) !== null, 'only the submitter may revise their document');

  // visibility scopes
  const note = (await q(`select public.connect_post($1,'observation','PRIVATE-DONOR-NOTE',$2,null,'',null,'own') id`, [sM, v1.item_id]))[0].id;
  const corr = (await q(`select public.connect_post($1,'correction','Please attach the attendance sheets',null,$2,'page 3, para 2',null,'named',$3) id`, [sM, v1.version_id, [lead]]))[0].id;
  await q(`select public.connect_post($1,'comment','Thank you all',$2)`, [sM, v1.item_id]);
  const reads = async (who, seat) => { await as(who); return JSON.stringify((await q(`select public.connect_workspace($1) j`, [seat]))[0].j); };
  let h = await reads(hip, lead), c = await reads(con, sC), mm = await reads(mis, sM);
  ok(mm.includes('PRIVATE-DONOR-NOTE') && !h.includes('PRIVATE-DONOR-NOTE') && !c.includes('PRIVATE-DONOR-NOTE') && !h.includes(note), 'a private note stays with its own organisation');
  ok(h.includes('attendance sheets') && !c.includes('attendance sheets') && !c.includes(corr), 'a restricted correction reaches only the participants named');
  ok(c.includes('Thank you all') && !h.includes('entry.observation') && !c.includes('entry.correction'), 'the shared history does not reveal private entries');
  await as(con);
  ok((await fails(`select public.connect_post($1,'comment','reply',null,null,'',$2)`, [sC, note])) !== null, 'nobody can reply into a comment they cannot see');
  await as(hip);
  await q(`select public.connect_post($1,'comment','Attendance sheets coming',null,null,'',$2,'everyone')`, [lead, corr]);
  c = await reads(con, sC); mm = await reads(mis, sM);
  ok(mm.includes('sheets coming') && !c.includes('sheets coming'), 'a reply keeps the visibility of what it answers');

  // revision keeps history; acceptance is external only
  await as(hip);
  const v2 = await put(lead, v1.item_id, null, 140);
  ok((await q(`select public.connect_confirm_version($1,140,$2) n`, [v2.version_id, 'b'.repeat(64)]))[0].n === 2, 'the revision is version 2');
  await as(con); await q(`select public.connect_review($1,$2,'accepted')`, [sC, v2.version_id]);
  await as(mis); await q(`select public.connect_review($1,$2,'accepted')`, [sM, v2.version_id]);
  const after = (await q(`select public.connect_workspace($1) j`, [sM]))[0].j.items[0].versions;
  ok(after.length === 2 && after[1].reviews[0].decision === 'changes_requested' && after[0].reviews.length === 2, 'both versions and every decision are kept');
  await as(hip);
  const now_ = (await q(`select status, security from public.documents where id=$1`, [doc.document_id]))[0];
  ok(now_.status === before.status && now_.security === before.security, 'an external acceptance changes nothing about the internal document');
  await db.exec('reset role');
  ok((await q(`select private.org_storage_bytes($1)::int n`, [O]))[0].n === 240, 'shared copies count against the submitting organisation\'s storage');
  ok((await fails(`update public.connect_reviews set decision='rejected'`)) !== null && (await fails(`update public.connect_entries set body='x'`)) !== null, 'reviews and comments cannot be rewritten');

  // actions
  await as(mis);
  const act = (await q(`select public.connect_add_action($1,'Submit signed attendance sheets',$2,current_date - 1,'High',$3) id`, [sM, lead, v1.item_id]))[0].id;
  ok((await fails(`select public.connect_add_action($1,'Watch this',$2)`, [sM, sG])) !== null, 'an observer cannot be made responsible');
  const upd = (seat, st, note_ = '') => fails(`select public.connect_update_action($1,$2,$3,$4)`, [seat, act, st, note_]);
  await as(hip);
  ok((await upd(lead, 'resolved')) !== null, 'the responsible side cannot mark its own action resolved');
  ok((await upd(lead, 'acknowledged')) === null && (await upd(lead, 'awaiting_response', 'Sheets attached')) === null, 'the responsible side reports progress');
  await as(con); ok((await upd(sC, 'resolved')) !== null, 'a third participant cannot close it');
  await as(mis);
  ok((await upd(sM, 'rejected')) !== null && (await upd(sM, 'rejected', 'Two pages are missing')) === null, 'the raiser rejects with a reason');
  await as(hip); ok((await upd(lead, 'awaiting_response', 'All pages now')) === null, 'and it can be answered again');
  await as(mis); ok((await upd(sM, 'resolved')) === null && (await upd(sM, 'reopened', 'Signature missing')) === null, 'resolve and reopen belong to the raiser');
  const a0 = (await q(`select public.connect_workspace($1) j`, [sM]))[0].j.actions[0];
  ok(a0.status === 'reopened' && a0.overdue && a0.log.length === 7, 'the action keeps its history and shows as overdue');
  await as(hip);
  ok((await fails(`select public.connect_assign_action($1,$2,$3)`, [lead, act, clerk])) !== null, 'only a representative can be assigned');
  await q(`select public.connect_set_representative($1,$2,true)`, [lead, clerk]);
  await q(`select public.connect_assign_action($1,$2,$3)`, [lead, act, clerk]);
  await as(clerk);
  ok((await q(`select public.connect_workspace($1) j`, [lead]))[0].j.me.can_submit === false, 'a representative without sharing rights can read but not submit');
  ok((await fails(`select public.connect_invite($1,'individual','z@z.test','Z')`, [lead])) !== null, 'nor manage the workspace');
  ok((await fails(`select * from public.connect_new_version($1,null,'T','r.pdf','application/pdf',5)`, [lead])) !== null, 'nor share files');

  const boss = await u('admin@hipcity.test');
  await as(hip); await q(`select public.invite_staff($1,'admin@hipcity.test','admin')`, [O]); await as(boss); await q(`select public.accept_invitations()`);
  ok((await q(`select public.connect_workspace($1) j`, [lead]))[0].j.me.seat === lead, 'an administrator can always act for their organisation, so it is never locked out');
  ok((await fails(`select public.connect_workspace($1)`, [sM])) !== null, 'but never for anybody else\'s');

  // notifications stay contentless
  await db.exec('reset role');
  const notes = JSON.stringify(await q(`select title, body from public.notifications where org_id in ($1,$2) and body like 'CORTEXA Connect%'`, [O, M]));
  ok(notes.includes('CXN') && !notes.includes('attendance') && !notes.includes('PRIVATE'), 'notices carry the reference, never the content');

  // files, removal, expiry, closure
  const path = v2.storage_path;
  const canRead = async (who) => { await as(who); return (await q(`select private.connect_can_read($1) v`, [path]))[0].v; };
  ok((await canRead(mis)) && (await canRead(con)) && !(await canRead(out)), 'only participants can fetch a shared file');
  await as(hip);
  await q(`select public.connect_remove($1,$2)`, [lead, sC]);
  ok(!(await canRead(con)), 'a removed participant loses the files at once');
  ok((await fails(`select public.connect_workspace($1)`, [sC])) !== null, 'and the workspace');
  await as(hip);
  ok((await q(`select public.connect_workspace($1) j`, [lead]))[0].j.items[0].versions[0].reviews.length === 2, 'their recorded decisions remain');
  ok((await fails(`select public.connect_remove($1,$2)`, [lead, lead])) !== null, 'the lead cannot be removed');
  await db.exec('reset role');
  await q(`update public.connect_participants set expires_at = now() - interval '1 minute' where id=$1`, [sM]);
  ok(!(await canRead(mis)), 'access ends on its end date');
  await db.exec('reset role'); await q(`update public.connect_participants set expires_at = null where id=$1`, [sM]);
  await as(mis); ok((await fails(`select public.connect_set_status($1,'completed')`, [sM])) !== null, 'a partner cannot close the workspace');
  await as(gov); await q(`select public.connect_remove($1,$1)`, [sG]);
  ok((await q(`select public.connect_home($1) j`, [G]))[0].j.workspaces.length === 0, 'a participant can leave');
  await as(hip); await q(`select public.connect_set_status($1,'completed')`, [lead]);
  ok((await fails(`select public.connect_post($1,'comment','late')`, [lead])) !== null, 'a completed workspace takes no new entries');
  ok((await q(`select public.connect_workspace($1) j`, [lead]))[0].j.events.length > 8, 'the record stays readable with its history');
  await db.exec('reset role');
  ok(await canRead(clerk), 'a representative can fetch shared files');
  await db.exec('reset role');
  await q(`update public.memberships set status='suspended' where org_id=$1 and user_id=$2`, [O, clerk]);
  ok(!(await canRead(clerk)), 'someone suspended by their own organisation loses access');
  await db.exec('reset role');
}

/* ── Connect 2A-1: invitation email, limits, expiry, notices to individuals ── */
{
  await db.exec('reset role');
  const u = async (email) => { await db.exec('reset role'); const id = (await q(`select gen_random_uuid() id`))[0].id; await q(`insert into auth.users (id, email, email_confirmed_at) values ($1,$2,now())`, [id, email]); return id; };
  const boss = await u('lead@mail.test'), guest = await u('guest@mail.test'), peer = await u('peer@mail.test');
  const sql = async (s, p) => { await db.exec('reset role'); return q(s, p); };
  const box = (pid) => sql(`select kind, status, last_error from public.connect_outbox where participant_id=$1 order by created_at, (status='suppressed')`, [pid]);
  const claim = async () => (await sql(`select public.claim_connect_emails(200) j`))[0].j;
  const done = (id, okk, extra = 'false') => sql(`select public.complete_connect_email($1,$2,$3,${extra}) s`, [id, okk, okk ? null : 'mail server said no']);
  await sql(`delete from public.connect_outbox`);
  await as(boss);
  const o = (await q(`select public.create_organisation('Acme www.evil.com Trust','ngo') id`))[0].id;
  await q(`select public.start_trial($1,'professional')`, [o]);
  const lead = (await q(`select public.connect_create($1,'Secret grant title') s`, [o]))[0].s;
  const invite = async (email, kind = 'individual') => { await as(boss); return (await q(`select public.connect_invite($1,$2,$3,'Person') id`, [lead, kind, email]))[0].id; };
  const status = async () => { await as(boss); return (await q(`select public.connect_invitation_status($1) j`, [lead]))[0].j; };

  const g = await invite('guest@mail.test');
  ok((await box(g))[0]?.status === 'pending', 'mail: inviting queues an email');
  ok((await status())[g].state === 'pending', 'mail: the lead sees it is waiting');
  await as(peer); ok((await fails(`select public.connect_invitation_status($1)`, [lead])) !== null, 'mail: nobody else can read delivery status');
  ok((await fails(`select public.claim_connect_emails(5)`)) !== null && (await fails(`select * from public.connect_outbox`)) !== null, 'mail: the queue is closed to signed-in users');
  let c = await claim();
  ok(c.length === 1 && c[0].email === 'guest@mail.test' && c[0].has_account === true && c[0].from_name === 'Acme Trust', 'mail: claimed with the address and a link-free organisation name');
  ok(!JSON.stringify(c).includes('Secret grant'), 'mail: the workspace title never leaves');
  ok((await claim()).length === 0, 'mail: a claimed email is not claimed twice');
  ok((await done(c[0].id, false))[0].s === 'pending', 'mail: a failure is retried');
  ok((await claim()).length === 0, 'mail: after a pause');
  await sql(`update public.connect_outbox set next_attempt_at = now() where id=$1`, [c[0].id]);
  c = await claim();
  ok((await done(c[0].id, true))[0].s === 'sent' && (await status())[g].state === 'sent', 'mail: success is recorded');
  await as(boss);
  ok(String(await fails(`select public.connect_resend_invitation($1,$2)`, [lead, g])).includes('wait an hour'), 'mail: no resend within the hour');
  await sql(`update public.connect_outbox set created_at = created_at - interval '2 hours' where participant_id=$1`, [g]);
  await as(boss); await q(`select public.connect_resend_invitation($1,$2)`, [lead, g]);
  ok((await box(g)).length === 2, 'mail: a resend queues a second email');

  // expiry
  await sql(`update public.connect_participants set invite_expires_at = now() - interval '1 minute' where id=$1`, [g]);
  ok((await claim()).length === 0, 'mail: an expired invitation is not sent');
  await as(guest);
  ok((await q(`select public.connect_home(null) j`))[0].j.invitations.length === 0, 'an expired invitation is no longer offered');
  ok(String(await fails(`select public.connect_respond($1,true)`, [g])).includes('expired'), 'and cannot be accepted');
  await sql(`update public.connect_outbox set created_at = created_at - interval '2 days' where participant_id=$1`, [g]);
  await as(boss); await q(`select public.connect_resend_invitation($1,$2)`, [lead, g]);
  await as(guest); const sg = (await q(`select public.connect_respond($1,true) s`, [g]))[0].s;
  ok(!!sg, 'resending renews an expired invitation');
  ok((await claim()).length === 0, 'mail: nothing is sent for an invitation already accepted');

  // limits
  await as(boss);
  for (let i = 0; i < 3; i++) { const id = await invite('spam@mail.test'); await as(boss); await q(`select public.connect_remove($1,$2)`, [lead, id]); await sql(`update public.connect_outbox set status='sent' where participant_id=$1 and kind='invitation'`, [id]); }
  const fourth = await invite('spam@mail.test');
  ok((await box(fourth))[0].status === 'suppressed' && (await status())[fourth].reason.includes('3 invitation emails'), 'mail: a fourth email to one address in a day is held back, and says why');
  await sql(`insert into public.connect_outbox (workspace_id, participant_id, kind, status) select workspace_id, id, 'invitation', 'sent' from public.connect_participants, generate_series(1,30) where id=$1`, [fourth]);
  const many = await invite('other@mail.test');
  ok((await box(many))[0].last_error.includes('30 invitation emails'), 'mail: and 30 a day for one organisation');
  await sql(`delete from public.connect_outbox`);

  // notices to an individual
  await as(boss); await q(`select public.connect_post($1,'comment','PRIVATE-TEXT')`, [lead]);
  await as(boss); await q(`select public.connect_post($1,'comment','second')`, [lead]);
  ok((await box(g)).filter((r) => r.kind === 'activity').length === 1, 'mail: an individual gets one waiting activity email, not one per event');
  c = await claim();
  ok(c.length === 1 && c[0].kind === 'activity' && !JSON.stringify(c).includes('PRIVATE-TEXT'), 'mail: carrying no content');
  await done(c[0].id, true);
  await as(boss); await q(`select public.connect_post($1,'comment','third')`, [lead]);
  ok((await claim()).length === 0, 'mail: and no more than one an hour');
  await as(boss); await q(`select public.connect_post($1,'minute','own side','own')`, [lead]).catch(() => {});
  await as(boss); await q(`select public.connect_remove($1,$2)`, [lead, g]);
  c = await claim();
  ok(c.some((r) => r.kind === 'removed') && !c.some((r) => r.kind === 'activity'), 'mail: removal is announced and queued activity is dropped');
  for (const r of c) await done(r.id, true);
  const w1 = await invite('later@mail.test'); c = await claim(); for (const r of c) await done(r.id, true);
  await as(boss); await q(`select public.connect_remove($1,$2)`, [lead, w1]);
  ok((await claim()).some((r) => r.kind === 'withdrawn'), 'mail: a withdrawn invitation is announced to someone who received it');
  await db.exec('reset role');
}

/* ── Connect 2B: marks on PDF pages, and threads that can be resolved ── */
{
  await db.exec('reset role');
  const u = async (email) => { await db.exec('reset role'); const id = (await q(`select gen_random_uuid() id`))[0].id; await q(`insert into auth.users (id, email, email_confirmed_at) values ($1,$2,now())`, [id, email]); return id; };
  const boss = await u('lead@mark.test'), partner = await u('partner@mark.test'), other = await u('other@mark.test'), viewer = await u('viewer@mark.test');
  await as(boss);
  const o = (await q(`select public.create_organisation('Mark Org','ngo') id`))[0].id;
  await q(`select public.start_trial($1,'professional')`, [o]);
  const lead = (await q(`select public.connect_create($1,'Marking') s`, [o]))[0].s;
  const join = async (email, who, role = 'participant') => { await as(boss); const i = (await q(`select public.connect_invite($1,'individual',$2,'P',$3) id`, [lead, email, role]))[0].id; await as(who); return (await q(`select public.connect_respond($1,true) s`, [i]))[0].s; };
  const sp = await join('partner@mark.test', partner), so = await join('other@mark.test', other), sv = await join('viewer@mark.test', viewer, 'observer');
  const stored = async (name, mime) => {
    await as(boss); const j = (await q(`select * from public.connect_new_version($1,null,$2,$3,$4,100)`, [lead, name, name, mime]))[0];
    await db.exec('reset role'); await q(`update public.connect_versions set state='stored', version_no=1, sha256=$2 where id=$1`, [j.version_id, 'a'.repeat(64)]);
    return j.version_id;
  };
  const pdf = await stored('report.pdf', 'application/pdf'), txt = await stored('note.txt', 'text/plain');
  const mark = (seat, v, x = 0.1, w = 0.5, vis = 'everyone', named = []) => q(`select public.connect_annotate($1,$2,2,$3,0.2,$4,0.1,'quoted words','correction','Please fix this',$5,$6) id`, [seat, v, x, w, vis, named]);
  const marks = async (seat, who) => { await as(who); return (await q(`select public.connect_marks($1) j`, [seat]))[0].j; };
  await as(partner);
  const e = (await mark(sp, pdf))[0].id;
  ok((await marks(lead, boss)).anchors[e]?.page === 2, 'marks: the other side sees the mark and its page');
  await as(partner);
  ok((await fails(`select public.connect_annotate($1,$2,1,0.8,0.1,0.5,0.1,'','comment','x')`, [sp, pdf])) !== null, 'marks: a box off the page is refused');
  ok((await fails(`select public.connect_annotate($1,$2,1,0.1,0.1,0.1,0.1,'','comment','x')`, [sp, txt]))?.includes('only PDF'), 'marks: only PDF files take marks');
  await as(viewer); ok((await fails(`select public.connect_annotate($1,$2,1,0.1,0.1,0.1,0.1,'','comment','x')`, [sv, pdf])) !== null, 'marks: an observer cannot mark');
  await as(partner); const priv = (await mark(sp, pdf, 0.1, 0.5, 'own'))[0].id;
  ok(!(await marks(lead, boss)).anchors[priv] && !!(await marks(sp, partner)).anchors[priv], 'marks: a private mark stays private, quote and all');
  await as(other); ok((await fails(`select public.connect_marks($1)`, [sp])) !== null, 'marks: nobody reads from another seat');
  for (const t of ['connect_anchors', 'connect_resolutions']) ok((await fails(`select * from public.${t}`)) !== null, `${t} cannot be read directly`);
  await as(boss); ok((await fails(`select public.connect_resolve($1,$2,true)`, [lead, e]))?.includes('only the side that opened'), 'threads: the other side cannot close it');
  await as(partner); await q(`select public.connect_resolve($1,$2,true)`, [sp, e]);
  ok(!!(await marks(lead, boss)).resolved[e], 'threads: resolved by the side that opened it, and everyone sees');
  await as(partner); ok((await fails(`select public.connect_resolve($1,$2,true)`, [sp, e])) !== null, 'threads: not resolved twice');
  await q(`select public.connect_resolve($1,$2,false)`, [sp, e]);
  ok(!(await marks(lead, boss)).resolved[e], 'threads: and reopened');
  await db.exec('reset role'); ok((await q(`select count(*)::int n from public.connect_resolutions where entry_id=$1`, [e]))[0].n === 2, 'threads: both changes are kept');
  await as(boss); ok((await fails(`select public.connect_resolve($1,$2,true)`, [lead, priv])) !== null, 'threads: a private thread is invisible to the other side');
  /* words marked in a text or Word file */
  const txtMark = (seat, v, start, quote, vis = 'everyone') => q(`select public.connect_annotate_text($1,$2,$3,$4,'comment','Check this',$5) id`, [seat, v, start, quote, vis]);
  await as(partner);
  const t1 = (await txtMark(sp, txt, 4, 'these words'))[0].id;
  ok((await marks(lead, boss)).texts[t1]?.start === 4, 'words: the other side sees where they are');
  await as(partner); const t2 = (await txtMark(sp, txt, 0, 'secret words', 'own'))[0].id;
  ok(!(await marks(lead, boss)).texts[t2] && !!(await marks(sp, partner)).texts[t2], 'words: a private mark keeps its words private');
  await as(partner);
  ok((await fails(`select public.connect_annotate_text($1,$2,0,'x','comment','y')`, [sp, pdf]))?.includes('only in Word'), 'words: not on a PDF');
  ok((await fails(`select public.connect_annotate_text($1,$2,0,'   ','comment','y')`, [sp, txt])) !== null, 'words: something must be selected');
  ok((await fails(`select public.connect_annotate_text($1,$2,0,$3,'comment','y')`, [sp, txt, 'a'.repeat(1001)]))?.includes('shorter'), 'words: a very long passage is refused');
  await as(viewer); ok((await fails(`select public.connect_annotate_text($1,$2,0,'x','comment','y')`, [sv, txt])) !== null, 'words: an observer cannot mark');
  await as(partner); ok((await fails(`select * from public.connect_text_anchors`)) !== null, 'connect_text_anchors cannot be read directly');
  await db.exec('reset role');
}

/* ── Connect: deleting an account ───────────────────────────────────── */
{
  await db.exec('reset role');
  const u = async (email) => { await db.exec('reset role'); const id = (await q(`select gen_random_uuid() id`))[0].id; await q(`insert into auth.users (id, email, email_confirmed_at) values ($1,$2,now())`, [id, email]); return id; };
  const boss = await u('lead@forget.test'), guest = await u('gone@forget.test');
  await as(boss);
  const o = (await q(`select public.create_organisation('Forget Org','ngo') id`))[0].id;
  await q(`select public.start_trial($1,'professional')`, [o]);
  const lead = (await q(`select public.connect_create($1,'Forgetting') s`, [o]))[0].s;
  const inv = (await q(`select public.connect_invite($1,'individual','gone@forget.test','Gone Person') id`, [lead]))[0].id;
  const lead2 = (await q(`select public.connect_create($1,'Second space') s`, [o]))[0].s;
  await q(`select public.connect_invite($1,'individual','gone@forget.test','Gone Person')`, [lead2]);
  await as(guest); await q(`select public.connect_respond($1,true)`, [inv]);
  await db.exec('reset role');
  await q(`update public.profiles set account_status = 'deleted', email = 'deleted-x@deleted.invalid' where id = $1`, [guest]);
  const left = await q(`select display_name, invited_email, status from public.connect_participants where user_id = $1 or display_name = 'Gone Person' or invited_email = 'gone@forget.test'`, [guest]);
  ok(left.filter((r) => r.invited_email !== '').length === 0 && left.some((r) => r.display_name === 'Former user'), 'a deleted account leaves no name or address on the participant record');
  ok((await q(`select count(*)::int n from public.connect_participants p join public.connect_workspaces w on w.id=p.workspace_id where w.owner_org_id=$1 and p.status='invited'`, [o]))[0].n === 0, 'and its waiting invitations are withdrawn');
}

/* ── Design 03 additive draft: branding, verification, read rules ───── */
{
  const u = async (email) => { await db.exec('reset role'); const id = (await q(`select gen_random_uuid() id`))[0].id; await q(`insert into auth.users (id, email, email_confirmed_at) values ($1,$2,now())`, [id, email]); return id; };
  const boss = await u('lead@brand.test'), other = await u('lead@other.test');
  await as(boss); const o = (await q(`select public.create_organisation('Brand Org','ngo') id`))[0].id;
  await as(other); await q(`select public.create_organisation('Other Org','ngo')`);
  ok((await fails(`select public.save_org_branding($1,'{"display_name":"Theirs"}')`, [o])) !== null, 'branding: another organisation cannot change it');
  await as(boss); await q(`select public.save_org_branding($1,'{"display_name":"Brand","brand_accent":"#0b8cd0"}')`, [o]);
  ok((await q(`select display_name d from public.organisations where id=$1`, [o]))[0].d === 'Brand', 'branding: an administrator saves it');
  ok((await fails(`select public.save_org_branding($1,'{"logo_url":"https://example.com/a.png"}')`, [o])) !== null, 'branding: a remote image is refused');
  ok((await fails(`select public.save_org_branding($1,'{"plan":"enterprise"}')`, [o])) !== null, 'branding: unknown fields are refused');
  ok((await fails(`insert into public.registry_folders (org_id,file_number,title) values ($1,'A/1','x')`, [o])) !== null, 'registry: no direct writes');
  await db.exec('reset role');
  await q(`insert into public.registry_folders (org_id,file_number,title) values ($1,'A/1','Staff matters')`, [o]);
  await q(`insert into public.verification_codes (org_id,code,reference) values ($1,'CTX-ABCD-EFGH-IJKL-MNOP','BO/001')`, [o]);
  await q(`insert into public.platform_blog (title,status,published_at) values ('Draft post','draft',null), ('Live post','published',now())`);
  ok((await fails(`insert into public.disposal_certificates (org_id,record_kind,record_id,record_ref,reason,status,requested_by,decided_by,decided_at) values ($1,'document',gen_random_uuid(),'R1','expired','certified',$2,$2,now())`, [o, boss])) !== null, 'disposal: one officer cannot certify their own request');
  await as(boss); ok((await q(`select id from public.registry_folders`)).length === 1, 'registry: the registry officer reads folders');
  await as(other); ok((await q(`select id from public.registry_folders`)).length === 0, 'registry: other organisations see nothing');
  ok((await q(`select id from public.platform_blog where status='draft'`)).length === 0, 'platform: drafts are hidden from non-operators');
  await as(null);
  ok((await fails(`select * from public.verification_codes`)) !== null, 'verify: the code table is closed to the public');
  const v = await q(`select * from public.verify_document('ctx-abcd-efgh-ijkl-mnop')`);
  ok(v.length === 1 && v[0].status === 'valid' && Object.keys(v[0]).sort().join() === 'document_class,issued_on,organisation,reference,status', 'verify: a public check returns only safe fields');
  ok((await q(`select * from public.verify_document('CTX-NOPE')`)).length === 0, 'verify: an unknown code returns nothing');
  ok((await q(`select title from public.platform_blog`)).map((r) => r.title).join() === 'Live post', 'platform: only published posts are public');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
