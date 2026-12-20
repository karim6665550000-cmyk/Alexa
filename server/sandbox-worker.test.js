import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { applyApprovedPatch } from '../../.github/scripts/alexa-patch-worker.mjs';

function blobSha(value) {
  const bytes = Buffer.from(value, 'utf8');
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'alexa-worker-test-'));
  const src = path.join(directory, 'src');
  await mkdir(src, { recursive: true });
  return { directory, src, cleanup: () => rm(directory, { recursive: true, force: true }) };
}

test('applies a valid create operation only inside src', async () => {
  const f = await fixture();
  try {
    const result = await applyApprovedPatch(f.directory, [{ type: 'create_file', path: 'src/features/new.js', content: 'export const value = 1;' }]);
    assert.deepEqual(result.applied, ['src/features/new.js']);
    assert.equal(await readFile(path.join(f.src, 'features/new.js'), 'utf8'), 'export const value = 1;');
  } finally { await f.cleanup(); }
});

test('replaces a file only when its current Git blob SHA matches', async () => {
  const f = await fixture();
  try {
    await writeFile(path.join(f.src, 'App.jsx'), 'old');
    await assert.rejects(() => applyApprovedPatch(f.directory, [{ type: 'replace_file', path: 'src/App.jsx', content: 'new', expectedSha: 'a'.repeat(40) }]), /SHA changed/);
    await applyApprovedPatch(f.directory, [{ type: 'replace_file', path: 'src/App.jsx', content: 'new', expectedSha: blobSha('old') }]);
    assert.equal(await readFile(path.join(f.src, 'App.jsx'), 'utf8'), 'new');
  } finally { await f.cleanup(); }
});

test('rejects symlinked target paths', async () => {
  const f = await fixture();
  try {
    const outside = path.join(f.directory, 'outside.js');
    await writeFile(outside, 'do not touch');
    await symlink(outside, path.join(f.src, 'linked.js'));
    await assert.rejects(() => applyApprovedPatch(f.directory, [{ type: 'create_file', path: 'src/linked.js', content: 'changed' }]), /Symlink|regular file/);
    assert.equal(await readFile(outside, 'utf8'), 'do not touch');
  } finally { await f.cleanup(); }
});

test('rolls back earlier writes when a later operation fails', async () => {
  const f = await fixture();
  try {
    await writeFile(path.join(f.src, 'existing.js'), 'original');
    await assert.rejects(() => applyApprovedPatch(f.directory, [
      { type: 'create_file', path: 'src/new.js', content: 'temporary' },
      { type: 'replace_file', path: 'src/existing.js', content: 'bad', expectedSha: 'b'.repeat(40) }
    ]), /SHA changed/);
    await assert.rejects(() => readFile(path.join(f.src, 'new.js')));
    assert.equal(await readFile(path.join(f.src, 'existing.js'), 'utf8'), 'original');
  } finally { await f.cleanup(); }
});

test('rejects traversal and non-source file paths', async () => {
  const f = await fixture();
  try {
    await assert.rejects(() => applyApprovedPatch(f.directory, [{ type: 'create_file', path: '../outside.js', content: 'x' }]));
    await assert.rejects(() => applyApprovedPatch(f.directory, [{ type: 'create_file', path: 'server/index.js', content: 'x' }]));
  } finally { await f.cleanup(); }
});
