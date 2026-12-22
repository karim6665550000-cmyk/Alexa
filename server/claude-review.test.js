import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewProposalWithClaude } from './claude-review.js';

const proposal = {
  id: 'proposal-1',
  title: 'Improve response reliability',
  rationale: 'Several reports indicate intermittent response failures.',
  risk: 'medium',
  steps: ['Add retry coverage', 'Add a regression test']
};

function response(body, ok = true, status = 200) {
  return { ok, status, json: async () => body };
}

test('Claude reviews a proposal and returns validated advisory findings', async () => {
  let request;
  const result = await reviewProposalWithClaude({
    proposal,
    apiKey: 'test-key',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return response({ content: [{ type: 'text', text: JSON.stringify({
        verdict: 'revise',
        summary: 'The proposal is useful but needs clearer failure criteria.',
        confidence: 'high',
        findings: ['Define the retry limit.'],
        testPlan: ['Test timeout and retry exhaustion.']
      }) }] });
    }
  });
  assert.equal(request.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(request.options.headers['x-api-key'], 'test-key');
  assert.equal(result.provider, 'claude');
  assert.equal(result.verdict, 'revise');
  assert.deepEqual(result.findings, ['Define the retry limit.']);
});

test('Claude review redacts contact details before sending proposal text', async () => {
  let sent = '';
  await reviewProposalWithClaude({
    proposal: { ...proposal, rationale: 'Contact user@example.com at +1 555 123 4567.' },
    apiKey: 'test-key',
    fetchImpl: async (_url, options) => {
      sent = options.body;
      return response({ content: [{ type: 'text', text: JSON.stringify({
        verdict: 'approve', summary: 'The proposal is appropriately scoped and testable.',
        confidence: 'medium', findings: [], testPlan: ['Run regression tests.']
      }) }] });
    }
  });
  assert.doesNotMatch(sent, /user@example\.com|555 123 4567/);
  assert.match(sent, /redacted-email/);
  assert.match(sent, /redacted-phone/);
});

test('Claude review refuses when key is missing and rejects malformed model output', async () => {
  await assert.rejects(reviewProposalWithClaude({ proposal, apiKey: '' }), /not configured/);
  await assert.rejects(reviewProposalWithClaude({
    proposal, apiKey: 'test-key',
    fetchImpl: async () => response({ content: [{ type: 'text', text: '{"verdict":"maybe"}' }] })
  }), /failed validation/);
});

test('Claude upstream errors are returned as a safe generic failure', async () => {
  await assert.rejects(reviewProposalWithClaude({
    proposal, apiKey: 'test-key',
    fetchImpl: async () => response({}, false, 401)
  }), error => error.statusCode === 503);
});
