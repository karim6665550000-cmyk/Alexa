import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareAction } from './actions.js';

test('prepares a public HTTPS URL and requires confirmation', () => {
  const result = prepareAction({ action: 'open_url', url: 'https://example.com/path' });
  assert.equal(result.host, 'example.com');
  assert.equal(result.confirmationRequired, true);
});
test('rejects non-HTTPS and script URLs', () => {
  for (const url of ['http://example.com', 'javascript:alert(1)', 'file:///etc/passwd']) {
    assert.throws(() => prepareAction({ action: 'open_url', url }));
  }
});
test('rejects unknown actions and credential URLs', () => {
  assert.throws(() => prepareAction({ action: 'run_shell' }));
  assert.throws(() => prepareAction({ action: 'open_url', url: 'https://user:pass@example.com' }));
});
