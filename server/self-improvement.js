import { validatePatchOperations } from './patch-guard.js';
import { randomUUID } from 'node:crypto';

const ALLOWED_CATEGORIES = new Set(['conversation', 'voice', 'reliability', 'performance', 'accessibility', 'feature']);
const HIGH_RISK_WORDS = /permission|microphone|background|payment|purchase|message|delete|credential|secret|deploy|publish|security|privacy|api.?key/i;

const PLAN_TEMPLATES = {
  conversation: { title: 'Improve conversation quality', steps: ['Review the reported conversation pattern', 'Draft a response-quality improvement', 'Add a regression test'] },
  voice: { title: 'Improve voice experience', steps: ['Review the reported voice interaction', 'Propose a reversible voice UX adjustment', 'Add a voice regression test'] },
  reliability: { title: 'Improve assistant reliability', steps: ['Reproduce the reported reliability issue', 'Propose a bounded fix', 'Add a regression test'] },
  performance: { title: 'Improve assistant performance', steps: ['Measure the reported performance issue', 'Propose a focused optimization', 'Add a performance check'] },
  accessibility: { title: 'Improve accessibility', steps: ['Review the reported accessibility barrier', 'Propose an accessible interaction change', 'Add an accessibility check'] },
  feature: { title: 'Explore a requested feature', steps: ['Clarify the requested behavior', 'Prepare a small implementation proposal', 'Add acceptance tests'] }
};

export function createImprovementEngine({ store, now = () => new Date().toISOString() }) {
  store.implementationRequests ??= [];

  function addFeedback({ category = 'conversation', message, rating = 0 }) {
    if (!ALLOWED_CATEGORIES.has(category)) throw new Error('Unsupported feedback category');
    if (typeof message !== 'string' || !message.trim() || message.length > 2000) throw new Error('Feedback must be 1–2000 characters');
    if (![-1, 0, 1].includes(Number(rating))) throw new Error('Rating must be -1, 0, or 1');
    const item = { id: randomUUID(), category, message: message.trim(), rating: Number(rating), createdAt: now() };
    store.feedback.push(item);
    store.save();
    return item;
  }

  function createProposal({ title, rationale, steps, risk = 'low', sourceFeedbackIds = [] }) {
    if (typeof title !== 'string' || title.trim().length < 5 || title.length > 120) throw new Error('Proposal title must be 5–120 characters');
    if (typeof rationale !== 'string' || rationale.trim().length < 10 || rationale.length > 1500) throw new Error('Proposal rationale must be 10–1500 characters');
    if (!Array.isArray(steps) || steps.length < 1 || steps.length > 8 || steps.some(s => typeof s !== 'string' || !s.trim() || s.length > 240)) throw new Error('Provide 1–8 short implementation steps');
    if (!Array.isArray(sourceFeedbackIds) || sourceFeedbackIds.length > 20 || sourceFeedbackIds.some(id => typeof id !== 'string' || id.length > 64)) throw new Error('Source feedback IDs must be a list of up to 20 IDs');
    const text = [title, rationale, ...steps].join(' ');
    const riskLevel = HIGH_RISK_WORDS.test(text) ? 'high' : risk;
    const proposal = {
      id: randomUUID(), title: title.trim(), rationale: rationale.trim(), steps: steps.map(s => s.trim()),
      risk: ['low', 'medium', 'high'].includes(riskLevel) ? riskLevel : 'medium',
      sourceFeedbackIds, status: 'pending_approval', createdAt: now(),
      guardrails: ['No code is executed by the planner', 'No deployment occurs automatically', 'Owner approval is required before implementation']
    };
    store.proposals.push(proposal);
    store.save();
    return proposal;
  }

  function planFromFeedback({ feedbackIds }) {
    if (!Array.isArray(feedbackIds) || feedbackIds.length < 1 || feedbackIds.length > 20 || feedbackIds.some(id => typeof id !== 'string')) {
      throw new Error('Choose 1–20 valid feedback IDs');
    }
    const selected = feedbackIds.map(id => store.feedback.find(item => item.id === id));
    if (selected.some(item => !item)) throw new Error('One or more feedback items were not found');
    const category = selected[0].category;
    if (selected.some(item => item.category !== category)) throw new Error('Plan feedback items from one category at a time');
    const template = PLAN_TEMPLATES[category];
    const excerpts = selected.map(item => item.message.slice(0, 180)).join(' | ');
    return createProposal({
      title: template.title,
      rationale: `Generated from ${selected.length} owner-visible feedback item(s): ${excerpts}`.slice(0, 1500),
      steps: template.steps,
      risk: 'low',
      sourceFeedbackIds: selected.map(item => item.id)
    });
  }

  function saveClaudeReview(id, review) {
    const proposal = store.proposals.find(item => item.id === id);
    if (!proposal) throw new Error('Proposal not found');
    if (!review || review.provider !== 'claude' || !['approve', 'revise', 'reject'].includes(review.verdict) ||
        typeof review.summary !== 'string' || !['low', 'medium', 'high'].includes(review.confidence) ||
        !Array.isArray(review.findings) || !Array.isArray(review.testPlan)) {
      throw new Error('A validated Claude review is required');
    }
    proposal.claudeReview = {
      provider: 'claude', model: String(review.model || '').slice(0, 100),
      verdict: review.verdict, summary: review.summary.slice(0, 1200), confidence: review.confidence,
      findings: review.findings.slice(0, 8).map(item => String(item).slice(0, 400)),
      testPlan: review.testPlan.slice(0, 8).map(item => String(item).slice(0, 300)),
      reviewedAt: now()
    };
    store.save();
    return proposal.claudeReview;
  }

  function approveProposal(id, ownerConfirmed) {
    if (ownerConfirmed !== true) throw new Error('Explicit owner confirmation is required');
    const proposal = store.proposals.find(p => p.id === id);
    if (!proposal) throw new Error('Proposal not found');
    if (proposal.risk === 'high') throw new Error('High-risk changes require a separate manual review and cannot be auto-approved');
    if (proposal.status !== 'pending_approval') throw new Error('Proposal is not awaiting approval');
    proposal.status = 'approved_for_review';
    proposal.approvedAt = now();
    store.save();
    return proposal;
  }

  function requestImplementation(id, ownerConfirmed) {
    if (ownerConfirmed !== true) throw new Error('Explicit owner confirmation is required');
    const proposal = store.proposals.find(p => p.id === id);
    if (!proposal) throw new Error('Proposal not found');
    if (proposal.risk === 'high') throw new Error('High-risk changes cannot enter the implementation queue');
    if (proposal.status !== 'approved_for_review') throw new Error('Proposal must be approved for review first');
    if (store.implementationRequests.some(job => job.proposalId === id && job.status !== 'cancelled')) {
      throw new Error('An implementation request already exists for this proposal');
    }
    const request = {
      id: randomUUID(),
      proposalId: proposal.id,
      title: proposal.title,
      task: { rationale: proposal.rationale, steps: [...proposal.steps], sourceFeedbackIds: [...proposal.sourceFeedbackIds] },
      status: 'queued_for_sandbox',
      createdAt: now(),
      execution: 'not_started',
      note: 'Queued only. No source files, shell commands, secrets, branches, or deployments were accessed.'
    };
    store.implementationRequests.push(request);
    proposal.status = 'implementation_queued';
    store.save();
    return request;
  }

  function attachGeneratedPatch(id, patch) {
    const request = store.implementationRequests.find(item => item.id === id);
    if (!request) throw new Error('Implementation request not found');
    if (request.status !== 'queued_for_sandbox') throw new Error('Implementation request is not awaiting patch generation');
    if (!patch || patch.status !== 'patch_ready_for_owner_review' || patch.reviewRequired !== true ||
        patch.execution !== 'not_performed' || !Array.isArray(patch.operations) || patch.operations.length < 1) {
      throw new Error('A validated review-only patch is required');
    }
    const checked = validatePatchOperations(patch.operations);
    request.patch = { ...patch, operations: checked.operations, totalBytes: checked.totalBytes };
    request.status = 'patch_ready_for_dispatch';
    request.patchGeneratedAt = now();
    request.note = 'AI patch generated from read-only source files. Owner review is required before separate dispatch.';
    store.save();
    return request;
  }

  function beginImplementationDispatch(id) {
    const request = store.implementationRequests.find(item => item.id === id);
    if (!request) throw new Error('Implementation request not found');
    if (request.status !== 'patch_ready_for_dispatch' || !request.patch?.operations?.length) throw new Error('A reviewed generated patch is required before dispatch');
    request.status = 'dispatching';
    request.dispatchStartedAt = now();
    store.save();
    return request;
  }

  function markImplementationDispatchFailed(id) {
    const request = store.implementationRequests.find(item => item.id === id);
    if (!request || request.status !== 'dispatching') return request || null;
    request.status = request.patch?.operations?.length ? 'patch_ready_for_dispatch' : 'queued_for_sandbox';
    request.execution = 'not_started';
    request.dispatchFailedAt = now();
    store.save();
    return request;
  }

  function markImplementationDispatched(id, dispatchResult) {
    const request = store.implementationRequests.find(item => item.id === id);
    if (!request) throw new Error('Implementation request not found');
    if (request.status !== 'dispatching') throw new Error('Implementation request is not dispatching');
    if (!dispatchResult || dispatchResult.dispatched !== true) throw new Error('A confirmed worker dispatch result is required');
    request.status = 'dispatched_to_sandbox';
    request.execution = 'dispatched_to_isolated_runner';
    request.dispatchedAt = now();
    request.worker = {
      workflow: dispatchResult.workflow,
      repository: dispatchResult.repository,
      workflowRef: dispatchResult.workflowRef,
      baseRef: dispatchResult.baseRef,
      operationCount: dispatchResult.operationCount,
      totalBytes: dispatchResult.totalBytes
    };
    request.note = 'Dispatched to an isolated runner. Candidate output requires owner review; no merge or deployment occurs.';
    store.save();
    return request;
  }
  return {
    addFeedback,
    listFeedback: () => [...store.feedback].reverse(),
    createProposal,
    planFromFeedback,
    listProposals: () => [...store.proposals].reverse(),
    approveProposal,
    saveClaudeReview,
    requestImplementation,
    attachGeneratedPatch,
    beginImplementationDispatch,
    markImplementationDispatchFailed,
    markImplementationDispatched,
    listImplementationRequests: () => [...store.implementationRequests].reverse()
  };
}
