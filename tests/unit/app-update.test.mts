import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryScriptFromHtml, isNewBuild } from '../../src/platform/app-update.ts';

test('finds the hashed entry script in either attribute order', () => {
  assert.equal(entryScriptFromHtml('<script type="module" crossorigin src="/assets/index-AbC123.js"></script>'), '/assets/index-AbC123.js');
  assert.equal(entryScriptFromHtml('<script src="https://x.test/assets/index-Z9.js" type="module"></script>'), '/assets/index-Z9.js');
});
test('ignores pages without a built entry script', () => {
  for (const h of [undefined, 42, '', '<script src="boot.js"></script>', '<script type="module" src="/src/main.tsx"></script>']) assert.equal(entryScriptFromHtml(h), null);
});
test('only a known, different build counts as an update', () => {
  assert.equal(isNewBuild('/assets/a.js', '/assets/b.js'), true);
  assert.equal(isNewBuild('/assets/a.js', '/assets/a.js'), false);
  assert.equal(isNewBuild(null, '/assets/b.js'), false);
  assert.equal(isNewBuild('/assets/a.js', null), false);
});
