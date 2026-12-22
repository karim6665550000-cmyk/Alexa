import { createAiImprovementProposal } from './ai-planner.js';

const MAX_FEEDBACK_ITEMS = 10;

export function isAutomaticImprovementEnabled(value) {
  return value === 'true';
}

export async function runAutomaticImprovementCycle({
  engine,
  generate,
  minFeedbackItems = 2,
  maxFeedbackItems = MAX_FEEDBACK_ITEMS
}) {
  if (!engine || typeof engine.listFeedback !== 'function' || typeof engine.listProposals !== 'function') {
    throw new Error('Automatic improvement requires a valid improvement engine');
  }
  if (typeof generate !== 'function') throw new Error('Automatic improvement requires an AI provider');
  if (!Number.isInteger(minFeedbackItems) || minFeedbackItems < 2 || minFeedbackItems > MAX_FEEDBACK_ITEMS) {
    throw new Error('Minimum feedback count must be between 2 and 10');
  }
  if (!Number.isInteger(maxFeedbackItems) || maxFeedbackItems < minFeedbackItems || maxFeedbackItems > MAX_FEEDBACK_ITEMS) {
    throw new Error('Maximum feedback count must be between the minimum and 10');
  }

  const alreadyReviewed = new Set(
    engine.listProposals().flatMap(proposal => Array.isArray(proposal.sourceFeedbackIds) ? proposal.sourceFeedbackIds : [])
  );
  const groups = new Map();
  for (const item of engine.listFeedback()) {
    if (!item || alreadyReviewed.has(item.id)) continue;
    const group = groups.get(item.category) || [];
    group.push(item);
    groups.set(item.category, group);
  }

  const selectedGroup = [...groups.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0];
  if (!selectedGroup || selectedGroup[1].length < minFeedbackItems) {
    return {
      status: 'waiting_for_feedback',
      eligibleFeedbackCount: selectedGroup?.[1].length || 0,
      minimumRequired: minFeedbackItems
    };
  }

  const [category, feedbackItems] = selectedGroup;
  const selected = feedbackItems.slice(0, maxFeedbackItems);
  const proposal = await createAiImprovementProposal({
    feedbackItems: selected,
    generate,
    createProposal: input => engine.createProposal(input)
  });

  return {
    status: 'proposal_created',
    category,
    sourceFeedbackCount: selected.length,
    proposal
  };
}

export function createAutomaticImprovementScheduler({
  engine,
  generate,
  enabled = false,
  intervalMs = 24 * 60 * 60 * 1000,
  minFeedbackItems = 3,
  maxFeedbackItems = MAX_FEEDBACK_ITEMS,
  logger = console,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval
}) {
  let timer = null;
  let running = false;
  let lastRunAt = null;
  let lastStatus = 'not_started';
  let lastError = null;
  let rerunRequested = false;

  async function runCycle({ force = false } = {}) {
    if (!enabled && !force) return { status: 'disabled' };
    if (running) return { status: 'already_running' };
    running = true;
    lastRunAt = new Date().toISOString();
    lastError = null;
    try {
      const result = await runAutomaticImprovementCycle({
        engine, generate, minFeedbackItems, maxFeedbackItems
      });
      lastStatus = result.status;
      return result;
    } catch (error) {
      lastStatus = 'failed';
      lastError = error?.message || 'Automatic improvement cycle failed';
      logger.error?.('Alexa automatic improvement cycle failed:', lastError);
      throw error;
    } finally {
      running = false;
      if (rerunRequested && enabled) {
        rerunRequested = false;
        queueMicrotask(() => { void requestRun().catch(() => {}); });
      }
    }
  }

  function requestRun() {
    if (!enabled) return Promise.resolve({ status: 'disabled' });
    if (running) {
      rerunRequested = true;
      return Promise.resolve({ status: 'queued' });
    }
    return runCycle();
  }

  function start() {
    if (!enabled || timer) return false;
    if (!Number.isFinite(intervalMs) || intervalMs < 60 * 60 * 1000) {
      throw new Error('Automatic improvement interval must be at least one hour');
    }
    timer = setIntervalFn(() => { void requestRun().catch(() => {}); }, intervalMs);
    timer?.unref?.();
    void requestRun().catch(() => {});
    return true;
  }

  function stop() {
    if (!timer) return false;
    clearIntervalFn(timer);
    timer = null;
    return true;
  }

  function getStatus() {
    return {
      enabled,
      running,
      intervalMs,
      minFeedbackItems,
      lastRunAt,
      lastStatus,
      lastError
    };
  }

  return { start, stop, runCycle, requestRun, getStatus };
}
