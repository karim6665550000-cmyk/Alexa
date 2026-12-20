import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePatchOperations } from '../../Alexa/server/patch-guard.js';

const here = path.dirname(fileURLToPath(import.meta.url));

async function assertNoSymlink(root, relativePath, allowMissingLeaf = false) {
  const rootReal = await realpath(root);
  const parts = relativePath.split('/');
  let current = rootReal;
  for (let i = 0; i < parts.length; i += 1) {
    current = path.join(current, parts[i]);
    try {
      const info = await lstat(current);
      if (info.isSymbolicLink()) throw new Error('Symlink paths are not allowed');
      if (i < parts.length - 1 && !info.isDirectory()) throw new Error('Patch parent is not a directory');
    } catch (error) {
      if (error.code === 'ENOENT' && (allowMissingLeaf || i < parts.length - 1)) continue;
      throw error;
    }
  }
  const resolved = path.resolve(rootReal, relativePath);
  if (resolved !== rootReal && !resolved.startsWith(rootReal + path.sep)) throw new Error('Patch escaped the source root');
  return resolved;
}

function gitBlobSha(content) {
  const bytes = Buffer.from(content, 'utf8');
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

/**
 * Apply only prevalidated text patches under the supplied src directory.
 * Writes are atomic; any failure restores every file touched by this operation.
 */
export async function applyApprovedPatch(sourceRoot, operations) {
  const checked = validatePatchOperations(operations);
  const root = await realpath(sourceRoot);
  const snapshots = [];
  try {
    for (const operation of checked.operations) {
      const target = await assertNoSymlink(root, operation.path, operation.type === 'create_file');
      let previous = null;
      try {
        const info = await lstat(target);
        if (info.isSymbolicLink() || !info.isFile()) throw new Error('Target must be a regular file');
        previous = await readFile(target);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      if (operation.type === 'create_file' && previous !== null) throw new Error('Create target already exists');
      if (operation.type === 'replace_file') {
        if (previous === null) throw new Error('Replace target does not exist');
        const current = previous.toString('utf8');
        if (gitBlobSha(current) !== operation.expectedSha) throw new Error('Target SHA changed; refusing stale patch');
      }
      snapshots.push({ target, previous });
      const parent = path.dirname(target);
      await mkdir(parent, { recursive: true });
      // Re-check after directory creation to prevent a symlinked parent race.
      await assertNoSymlink(root, operation.path, operation.type === 'create_file');
      const temporary = path.join(parent, `.alexa-patch-${randomUUID()}.tmp`);
      try {
        await writeFile(temporary, operation.content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
        await rename(temporary, target);
      } catch (error) {
        await rm(temporary, { force: true }).catch(() => {});
        throw error;
      }
    }
    return { applied: checked.operations.map(item => item.path), totalBytes: checked.totalBytes };
  } catch (error) {
    for (const snapshot of snapshots.reverse()) {
      if (snapshot.previous === null) await rm(snapshot.target, { force: true }).catch(() => {});
      else await writeFile(snapshot.target, snapshot.previous, { mode: 0o600 }).catch(() => {});
    }
    throw error;
  }
}

async function main() {
  if (process.env.GITHUB_ACTIONS !== 'true') throw new Error('Patch worker may run only inside GitHub Actions');
  const raw = process.env.ALEXA_PATCH_JSON;
  if (!raw || Buffer.byteLength(raw, 'utf8') > 65_000) throw new Error('Missing or oversized patch payload');
  let operations;
  try { operations = JSON.parse(raw); } catch { throw new Error('Patch payload must be valid JSON'); }
  const result = await applyApprovedPatch(path.resolve(here, '../../Alexa'), operations);
  process.stdout.write(JSON.stringify({ status: 'candidate_applied', ...result }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(`Patch worker failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
