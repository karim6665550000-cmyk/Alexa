import test from 'node:test';
import assert from 'node:assert/strict';
import { createImprovementEngine } from './self-improvement.js';

function fixture() {
  const store = { feedback: [], proposals: [], implementationRequests: [], save() {} };
  return { store, engine: createImprovementEngine({ store, now: () => '2026-12-16T00:00:00.000Z' }) };
}

test('records valid feedback', () => {
  const { engine } = fixture();
  const item = engine.addFeedback({ category: 'voice', message: 'Please speak more slowly', rating: 1 });
  assert.equal(item.category, 'voice');
  assert.equal(engine.listFeedback().length, 1);
});

test('rejects invalid feedback', () => {
  const { engine } = fixture();
  assert.throws(() => engine.addFeedback({ category: 'unknown', message: 'x' }));
  assert.throws(() => engine.addFeedback({ category: 'voice', message: '' }));
});

test('creates a validated plan from selected feedback', () => {
  const { engine } = fixture();
  const feedback = engine.addFeedback({ category: 'voice', message: 'The spoken answer is too fast', rating: -1 });
  const proposal = engine.planFromFeedback({ feedbackIds: [feedback.id] });
  assert.equal(proposal.status, 'pending_approval');
  assert.deepEqual(proposal.sourceFeedbackIds, [feedback.id]);
  assert.equal(proposal.steps.length, 3);
});

test('planner rejects missing, mixed-category, and oversized feedback selections', () => {
  const { engine } = fixture();
  const voice = engine.addFeedback({ category: 'voice', message: 'Voice is too fast' });
  engine.addFeedback({ category: 'feature', message: 'Add a notes feature' });
  assert.throws(() => engine.planFromFeedback({ feedbackIds: ['missing'] }));
  assert.throws(() => engine.planFromFeedback({ feedbackIds: [voice.id, 'another'] }));
  assert.throws(() => engine.planFromFeedback({ feedbackIds: Array(21).fill(voice.id) }));
});

test('proposal validation rejects malformed steps and source IDs', () => {
  const { engine } = fixture();
  assert.throws(() => engine.createProposal({ title: 'Valid title', rationale: 'A sufficiently long rationale.', steps: [' '] }));
  assert.throws(() => engine.createProposal({ title: 'Valid title', rationale: 'A sufficiently long rationale.', steps: ['One step'], sourceFeedbackIds: 'not-an-array' }));
});

test('proposal remains pending until explicit owner confirmation', () => {
  const { engine } = fixture();
  const p = engine.createProposal({ title: 'Improve voice response', rationale: 'Users need clearer voice feedback.', steps: ['Review voice UX', 'Add a regression test'] });
  assert.equal(p.status, 'pending_approval');
  assert.throws(() => engine.approveProposal(p.id, false));
  assert.equal(engine.approveProposal(p.id, true).status, 'approved_for_review');
});

test('high-risk changes cannot be approved or queued', () => {
  const { engine } = fixture();
  const p = engine.createProposal({ title: 'Change microphone permissions', rationale: 'Adjust background microphone permissions for the application.', steps: ['Change permission behavior'] });
  assert.equal(p.risk, 'high');
  assert.throws(() => engine.approveProposal(p.id, true));
  assert.throws(() => engine.requestImplementation(p.id, true));
});

test('implementation queue requires approved proposal and a second owner confirmation', () => {
  const { engine } = fixture();
  const p = engine.createProposal({ title: 'Improve voice response', rationale: 'Users need clearer voice feedback.', steps: ['Review voice UX'] });
  assert.throws(() => engine.requestImplementation(p.id, true));
  engine.approveProposal(p.id, true);
  assert.throws(() => engine.requestImplementation(p.id, false));
  const request = engine.requestImplementation(p.id, true);
  assert.throws(() => engine.beginImplementationDispatch(request.id));
  assert.equal(request.status, 'queued_for_sandbox');
  assert.equal(request.execution, 'not_started');
  assert.equal(engine.listImplementationRequests().length, 1);
  assert.equal(engine.listProposals()[0].status, 'implementation_queued');
  assert.throws(() => engine.requestImplementation(p.id, true));
});

test('tracks only confirmed isolated worker dispatches', () => {
  const { engine } = fixture();
  const proposal = engine.createProposal({ title: 'Improve voice response', rationale: 'Users need clearer voice feedback.', steps: ['Review voice UX'] });
  engine.approveProposal(proposal.id, true);
  const request = engine.requestImplementation(proposal.id, true);
  engine.attachGeneratedPatch(request.id, { status: 'patch_ready_for_owner_review', reviewRequired: true, execution: 'not_performed', operations: [{ type: 'replace_file', path: 'src/App.jsx', content: 'updated', expectedSha: 'a'.repeat(40) }] });
  engine.beginImplementationDispatch(request.id);
  assert.throws(() => engine.beginImplementationDispatch(request.id));
  assert.throws(() => engine.markImplementationDispatched(request.id, { dispatched: false }));
  const updated = engine.markImplementationDispatched(request.id, {
    dispatched: true,
    workflow: 'alexa-self-improvement-worker.yml',
    repository: 'owner/repository',
    workflowRef: 'main',
    baseRef: 'feature/alexa-self-improvement-worker',
    operationCount: 1,
    totalBytes: 12
  });
  assert.equal(updated.status, 'dispatched_to_sandbox');
  assert.equal(updated.execution, 'dispatched_to_isolated_runner');
  assert.equal(engine.listImplementationRequests()[0].worker.operationCount, 1);
  assert.throws(() => engine.markImplementationDispatched(request.id, { dispatched: true }));
});

test('returns a failed dispatch to the queue for a safe retry', () => {
  const { engine } = fixture();
  const proposal = engine.createProposal({ title: 'Improve voice response', rationale: 'Users need clearer voice feedback.', steps: ['Review voice UX'] });
  engine.approveProposal(proposal.id, true);
  const request = engine.requestImplementation(proposal.id, true);
  engine.attachGeneratedPatch(request.id, { status: 'patch_ready_for_owner_review', reviewRequired: true, execution: 'not_performed', operations: [{ type: 'replace_file', path: 'src/App.jsx', content: 'updated', expectedSha: 'a'.repeat(40) }] });
  engine.beginImplementationDispatch(request.id);
  assert.equal(engine.markImplementationDispatchFailed(request.id).status, 'patch_ready_for_dispatch');
  assert.equal(engine.listImplementationRequests()[0].execution, 'not_started');
  engine.beginImplementationDispatch(request.id);
  assert.equal(engine.markImplementationDispatched(request.id, {
    dispatched: true, workflow: 'worker.yml', repository: 'owner/repo',
    workflowRef: 'main', baseRef: 'main', operationCount: 1, totalBytes: 1
  }).status, 'dispatched_to_sandbox');
});


test('persists a validated Claude review on its proposal', () => {
  const { engine, store } = fixture();
  const proposal = engine.createProposal({ title: 'Improve voice response', rationale: 'Users need clearer voice feedback.', steps: ['Review voice UX'] });
  const review = {
    provider: 'claude', model: 'claude-sonnet-5-6', verdict: 'revise',
    summary: 'Add clearer acceptance criteria before implementation.',
    confidence: 'high', findings: ['Define failure behavior.'],
    testPlan: ['Test timeout handling.']
  };
  engine.saveClaudeReview(proposal.id, review);
  assert.equal(engine.listProposals()[0].claudeReview.verdict, 'revise');
  assert.equal(engine.listProposals()[0].claudeReview.reviewedAt, '2026-12-16T00:00:00.000Z');
  assert.throws(() => engine.saveClaudeReview('missing', review), /not found/);
  assert.throws(() => engine.saveClaudeReview(proposal.id, { ...review, verdict: 'deploy' }), /validated/);
  assert.equal(store.proposals[0].claudeReview.provider, 'claude');
});
