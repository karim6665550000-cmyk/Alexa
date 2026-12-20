import { validatePatchOperations } from './patch-guard.js';

export async function dispatchApprovedPatch({ operations, env = process.env, fetchImpl = fetch }) {
  const validated = validatePatchOperations(operations);
  const token = env.ALEXA_GITHUB_TOKEN;
  const repository = env.ALEXA_GITHUB_REPOSITORY;
  const workflowRef = env.ALEXA_GITHUB_WORKFLOW_REF;
  const baseRef = env.ALEXA_GITHUB_BASE_REF;
  if (!token || !repository || !workflowRef || !baseRef) {
    throw Object.assign(new Error('GitHub worker dispatch is not configured on the server'), { statusCode: 503 });
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw Object.assign(new Error('GitHub repository configuration is invalid'), { statusCode: 500 });
  }
  const response = await fetchImpl(
    `https://api.github.com/repos/${repository}/actions/workflows/alexa-self-improvement-worker.yml/dispatches`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        ref: workflowRef,
        inputs: { patch_json: JSON.stringify(validated.operations), base_ref: baseRef }
      }),
      signal: AbortSignal.timeout(10_000)
    }
  );
  if (response.status !== 204) {
    const detail = response.status === 404
      ? 'GitHub worker workflow was not found on the configured workflow ref'
      : `GitHub rejected worker dispatch (HTTP ${response.status})`;
    throw Object.assign(new Error(detail), { statusCode: response.status >= 500 ? 502 : 400 });
  }
  return {
    dispatched: true,
    repository,
    workflow: 'alexa-self-improvement-worker.yml',
    workflowRef,
    baseRef,
    operationCount: validated.operations.length,
    totalBytes: validated.totalBytes,
    execution: 'dispatched_to_isolated_runner',
    note: 'The runner produces a review-only artifact; it does not commit, merge, or deploy.'
  };
}
