import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatchApprovedPatch } from './github-worker.js';

const env = {
  ALEXA_GITHUB_TOKEN: 'test-token',
  ALEXA_GITHUB_REPOSITORY: 'owner/repository',
  ALEXA_GITHUB_WORKFLOW_REF: 'main',
  ALEXA_GITHUB_BASE_REF: 'feature/alexa-self-improvement-worker'
};

test('dispatches only validated source patch data to the configured workflow', async () => {
  let request;
  const result = await dispatchApprovedPatch({
    env,
    operations: [{ type: 'create_file', path: 'src/new-feature.js', content: 'export const ready = true;' }],
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { status: 204 };
    }
  });
  assert.equal(result.dispatched, true);
  assert.match(request.url, /actions\/workflows\/alexa-self-improvement-worker\.yml\/dispatches$/);
  assert.equal(request.options.headers.Authorization, 'Bearer test-token');
  const payload = JSON.parse(request.options.body);
  assert.equal(payload.ref, 'main');
  assert.equal(payload.inputs.base_ref, 'feature/alexa-self-improvement-worker');
  assert.equal(JSON.parse(payload.inputs.patch_json)[0].path, 'src/new-feature.js');
});

test('refuses dispatch when GitHub credentials or refs are missing', async () => {
  await assert.rejects(
    () => dispatchApprovedPatch({ operations: [{ type: 'create_file', path: 'src/a.js', content: 'x' }], env: {} }),
    error => error.statusCode === 503
  );
});

test('rejects unsafe patch paths before making a network request', async () => {
  let called = false;
  await assert.rejects(() => dispatchApprovedPatch({
    env,
    operations: [{ type: 'create_file', path: '../server/index.js', content: 'x' }],
    fetchImpl: async () => { called = true; return { status: 204 }; }
  }));
  assert.equal(called, false);
});

test('reports a rejected GitHub workflow dispatch', async () => {
  await assert.rejects(() => dispatchApprovedPatch({
    env,
    operations: [{ type: 'create_file', path: 'src/a.js', content: 'x' }],
    fetchImpl: async () => ({ status: 404 })
  }), /workflow was not found/);
});
