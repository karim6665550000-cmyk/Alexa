import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { generatePatchFromProposal } from './ai-patch-generator.js';

const proposal = {
  title: 'Improve the settings screen',
  rationale: 'The settings screen needs clearer status feedback for users.',
  steps: ['Review the settings component', 'Add clear status feedback']
};
const source = 'export function Settings() { return null; }';
const sha = 'a'.repeat(40);

function fixture({ contentSha = sha } = {}) {
  const calls = [];
  const fetchImpl = async url => {
    calls.push(String(url));
    if (String(url).includes('/git/trees/')) {
      return { ok: true, status: 200, json: async () => ({
        truncated: false,
        tree: [
          { type: 'blob', path: 'Alexa/src/Settings.jsx', sha, size: Buffer.byteLength(source) },
          { type: 'blob', path: 'Alexa/server/index.js', sha, size: 100 },
          { type: 'blob', path: 'Alexa/src/.env.js', sha, size: 20 }
        ]
      }) };
    }
    return { ok: true, status: 200, json: async () => ({
      type: 'file', encoding: 'base64', sha: contentSha,
      content: Buffer.from(source).toString('base64')
    }) };
  };
  return { calls, fetchImpl };
}

test('generates a bounded replacement patch from read-only GitHub source', async () => {
  const f = fixture();
  let generation = 0;
  const patch = await generatePatchFromProposal({
    proposal,
    env: { ALEXA_GITHUB_READ_TOKEN: 'read-token', ALEXA_GITHUB_REPOSITORY: 'owner/repo', ALEXA_GITHUB_BASE_REF: 'main' },
    fetchImpl: f.fetchImpl,
    generate: async () => {
      generation += 1;
      return generation === 1
        ? JSON.stringify({ paths: ['src/Settings.jsx'] })
        : JSON.stringify({ operations: [{ type: 'replace_file', path: 'src/Settings.jsx', content: 'export function Settings() { return <main />; }', expectedSha: sha }] });
    }
  });
  assert.equal(patch.status, 'patch_ready_for_owner_review');
  assert.equal(patch.execution, 'not_performed');
  assert.equal(patch.operations[0].expectedSha, sha);
  assert.equal(patch.sourceFiles.length, 1);
  assert.equal(f.calls.length, 2);
});

test('rejects model-selected paths outside the read-only source manifest', async () => {
  const f = fixture();
  await assert.rejects(() => generatePatchFromProposal({
    proposal,
    env: { ALEXA_GITHUB_READ_TOKEN: 'read-token', ALEXA_GITHUB_REPOSITORY: 'owner/repo', ALEXA_GITHUB_BASE_REF: 'main' },
    fetchImpl: f.fetchImpl,
    generate: async () => JSON.stringify({ paths: ['Alexa/server/index.js'] })
  }), /outside the approved source manifest/);
  assert.equal(f.calls.length, 1);
});

test('rejects stale source content before creating a patch', async () => {
  const f = fixture({ contentSha: 'b'.repeat(40) });
  let generation = 0;
  await assert.rejects(() => generatePatchFromProposal({
    proposal,
    env: { ALEXA_GITHUB_READ_TOKEN: 'read-token', ALEXA_GITHUB_REPOSITORY: 'owner/repo', ALEXA_GITHUB_BASE_REF: 'main' },
    fetchImpl: f.fetchImpl,
    generate: async () => {
      generation += 1;
      return JSON.stringify({ paths: ['src/Settings.jsx'] });
    }
  }), /changed|current branch/);
});

test('requires a dedicated read-only GitHub token', async () => {
  await assert.rejects(() => generatePatchFromProposal({
    proposal,
    env: { ALEXA_GITHUB_REPOSITORY: 'owner/repo', ALEXA_GITHUB_BASE_REF: 'main' },
    generate: async () => '{}'
  }), /Read-only GitHub source access is not configured/);
});
