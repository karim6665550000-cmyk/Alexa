import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePatchOperations } from './patch-guard.js';

const sha = 'a'.repeat(40);

test('accepts a bounded source-only create operation', () => {
  const result = validatePatchOperations([{ type: 'create_file', path: 'src/features/new-panel.jsx', content: 'export default function Panel() { return null; }' }]);
  assert.equal(result.operations.length, 1);
  assert.equal(result.execution, 'not_performed');
  assert.equal(result.reviewRequired, true);
});

test('requires the expected blob SHA for replacements', () => {
  assert.throws(() => validatePatchOperations([{ type: 'replace_file', path: 'src/App.jsx', content: 'export default 1;' }]), /expected blob SHA/);
  const result = validatePatchOperations([{ type: 'replace_file', path: 'src/App.jsx', content: 'export default 2;', expectedSha: sha }]);
  assert.equal(result.operations[0].expectedSha, sha);
});

test('rejects paths outside src and traversal attempts', () => {
  for (const path of ['../server/index.js', 'server/index.js', '/src/App.jsx', 'src/../server/index.js', 'src/.env', 'src/auth/login.js', 'src/permissions.jsx', 'src/app.json', 'src\\App.jsx']) {
    assert.throws(() => validatePatchOperations([{ type: 'create_file', path, content: 'x' }]), undefined, path);
  }
});

test('rejects unknown fields, duplicate paths, and unsupported operations', () => {
  assert.throws(() => validatePatchOperations([{ type: 'run_command', path: 'src/App.jsx', content: 'npm test' }]));
  assert.throws(() => validatePatchOperations([{ type: 'create_file', path: 'src/App.jsx', content: 'x', command: 'npm test' }]));
  assert.throws(() => validatePatchOperations([
    { type: 'create_file', path: 'src/App.jsx', content: 'x' },
    { type: 'create_file', path: 'src/App.jsx', content: 'y' }
  ]));
});

test('enforces operation count and content size limits', () => {
  assert.throws(() => validatePatchOperations([]));
  assert.throws(() => validatePatchOperations(Array(6).fill({ type: 'create_file', path: 'src/App.jsx', content: 'x' })));
  assert.throws(() => validatePatchOperations([{ type: 'create_file', path: 'src/App.jsx', content: 'x'.repeat(20_001) }]));
  assert.throws(() => validatePatchOperations([
    { type: 'create_file', path: 'src/a.js', content: 'x'.repeat(18_000) },
    { type: 'create_file', path: 'src/b.js', content: 'x'.repeat(18_000) },
    { type: 'create_file', path: 'src/c.js', content: 'x'.repeat(18_000) }
  ]));
});
