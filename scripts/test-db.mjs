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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
