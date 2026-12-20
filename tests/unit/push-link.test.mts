import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notificationIdFromUrl } from '../../src/platform/push-link.ts';

const id = '3f2b8c1e-5d4a-4e7b-9a10-0c6d2e8f7a11';
test('reads the notification id from a push link', () => {
  assert.equal(notificationIdFromUrl(`https://cortexa-office-topaz.vercel.app/?n=${id}`), id);
  assert.equal(notificationIdFromUrl(`/?n=${id.toUpperCase()}`), id);
});
test('refuses anything that is not a notification id', () => {
  for (const u of [undefined, null, 42, '', 'https://x.test/', 'https://x.test/?n=abc', "https://x.test/?n=' or 1=1", `https://x.test/?n=${id}x`]) assert.equal(notificationIdFromUrl(u), null);
});
