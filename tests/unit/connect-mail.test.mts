import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildConnectEmail, type ConnectMail } from '../../supabase/functions/_shared/connect-mail.ts';

const base: ConnectMail = { id: '1', kind: 'invitation', participant_kind: 'individual', ref: 'CX-0001', from_name: 'Hip & <City>', email: 'a@b.org', has_account: false, expires_at: '2027-01-27T10:00:00Z' };

test('a person without an account is sent to the guest page and told the expiry date', () => {
  const m = buildConnectEmail(base, 'https://x.example/');
  assert.match(m.text, /https:\/\/x\.example\/\?guest=1/);
  assert.match(m.text, /27 January 2027/);
  assert.ok(!m.html.includes('<City>'), 'the organisation name is escaped');
});
test('an existing account holder signs in at the site', () => {
  const m = buildConnectEmail({ ...base, has_account: true }, 'https://x.example');
  assert.ok(!m.text.includes('guest=1'));
  assert.match(m.text, /Sign in using this email address/);
});
test('withdrawal and removal carry no link', () => {
  for (const kind of ['withdrawn', 'removed'] as const) assert.ok(!buildConnectEmail({ ...base, kind }, 'https://x.example').text.includes('https://'));
});
