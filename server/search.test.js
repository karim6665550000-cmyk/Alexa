import test from 'node:test';
import assert from 'node:assert/strict';
import { searchWeb } from './search.js';

test('rejects empty and oversized search queries', async () => {
  await assert.rejects(() => searchWeb(''), /اكتب عبارة بحث/);
  await assert.rejects(() => searchWeb('x'.repeat(301)), /اكتب عبارة بحث/);
});
