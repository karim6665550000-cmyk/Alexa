import test from 'node:test';
import assert from 'node:assert/strict';
import { createImprovementEngine } from './self-improvement.js';
import { createAutomaticImprovementScheduler, isAutomaticImprovementEnabled, runAutomaticImprovementCycle } from './automatic-improvement.js';

function fixture() {
  const store = { feedback: [], proposals: [], implementationRequests: [], save() {} };
  const engine = createImprovementEngine({ store, now: () => '2026-12-16T00:00:00.000Z' });
  return { store, engine };
}

function feedback(engine, category = 'reliability', count = 3) {
  return Array.from({ length: count }, (_, index) =>
    engine.addFeedback({ category, message: `Repeated issue report number ${index + 1}`, rating: -1 })
  );
}

const generatePlan = async () => JSON.stringify({
  title: 'Improve reliability feedback handling',
  rationale: 'Several reports describe the same reliability issue.',
  steps: ['Review the repeated issue', 'Prepare a bounded improvement', 'Add a regression test']
});

test('automatic cycle waits until enough new feedback exists', async () => {
  const { engine } = fixture();
  feedback(engine, 'reliability', 2);
  const result = await runAutomaticImprovementCycle({ engine, generate: generatePlan, minFeedbackItems: 3 });
  assert.equal(result.status, 'waiting_for_feedback');
  assert.equal(engine.listProposals().length, 0);
});

test('automatic cycle creates a pending proposal from repeated feedback', async () => {
  const { engine } = fixture();
  const items = feedback(engine, 'reliability', 4);
  const result = await runAutomaticImprovementCycle({ engine, generate: generatePlan, minFeedbackItems: 3 });
  assert.equal(result.status, 'proposal_created');
  assert.equal(result.sourceFeedbackCount, 4);
  assert.equal(result.proposal.status, 'pending_approval');
  assert.deepEqual([...result.proposal.sourceFeedbackIds].sort(), items.map(item => item.id).sort());
  assert.equal(engine.listImplementationRequests().length, 0);
});

test('automatic cycle does not create duplicate proposals for reviewed feedback', async () => {
  const { engine } = fixture();
  feedback(engine, 'voice', 3);
  const first = await runAutomaticImprovementCycle({ engine, generate: generatePlan });
  const second = await runAutomaticImprovementCycle({ engine, generate: generatePlan });
  assert.equal(first.status, 'proposal_created');
  assert.equal(second.status, 'waiting_for_feedback');
  assert.equal(engine.listProposals().length, 1);
});

test('automatic cycle keeps categories separate', async () => {
  const { engine } = fixture();
  feedback(engine, 'voice', 2);
  feedback(engine, 'feature', 2);
  const result = await runAutomaticImprovementCycle({ engine, generate: generatePlan, minFeedbackItems: 3 });
  assert.equal(result.status, 'waiting_for_feedback');
  assert.equal(engine.listProposals().length, 0);
});

test('scheduler is disabled by default and does not schedule a timer', () => {
  const { engine } = fixture();
  let scheduled = false;
  const scheduler = createAutomaticImprovementScheduler({
    engine, generate: generatePlan,
    setIntervalFn: () => { scheduled = true; return 1; }
  });
  assert.equal(scheduler.start(), false);
  assert.equal(scheduled, false);
  assert.equal(scheduler.getStatus().enabled, false);
});

test('enabled scheduler creates one interval and can stop it', () => {
  const { engine } = fixture();
  let scheduled = 0;
  let cleared = 0;
  const scheduler = createAutomaticImprovementScheduler({
    engine, generate: generatePlan, enabled: true, intervalMs: 6 * 60 * 60 * 1000,
    setIntervalFn: () => { scheduled += 1; return 7; },
    clearIntervalFn: id => { assert.equal(id, 7); cleared += 1; }
  });
  assert.equal(scheduler.start(), true);
  assert.equal(scheduler.start(), false);
  assert.equal(scheduled, 1);
  assert.equal(scheduler.stop(), true);
  assert.equal(cleared, 1);
});


test('periodic review requires an explicit true environment opt-in', () => {
  assert.equal(isAutomaticImprovementEnabled(undefined), false);
  assert.equal(isAutomaticImprovementEnabled(''), false);
  assert.equal(isAutomaticImprovementEnabled('false'), false);
  assert.equal(isAutomaticImprovementEnabled('true'), true);
  assert.equal(isAutomaticImprovementEnabled('TRUE'), false);
});


test('enabled scheduler reviews immediately and reruns once when feedback arrives during a cycle', async () => {
  const { engine } = fixture();
  feedback(engine, 'reliability', 2);
  let scheduled = 0;
  let calls = 0;
  let releaseFirst;
  let markFirstStarted;
  let markSecondStarted;
  const firstStarted = new Promise(resolve => { markFirstStarted = resolve; });
  const secondStarted = new Promise(resolve => { markSecondStarted = resolve; });
  const delayedGenerate = async prompt => {
    calls += 1;
    if (calls === 1) {
      markFirstStarted();
      await new Promise(resolve => { releaseFirst = resolve; });
    } else if (calls === 2) {
      markSecondStarted();
    }
    return generatePlan(prompt);
  };
  const scheduler = createAutomaticImprovementScheduler({
    engine,
    generate: delayedGenerate,
    enabled: true,
    minFeedbackItems: 2,
    intervalMs: 6 * 60 * 60 * 1000,
    setIntervalFn: () => { scheduled += 1; return 9; },
    clearIntervalFn: () => {}
  });
  assert.equal(scheduler.start(), true);
  assert.equal(scheduled, 1);
  await firstStarted;
  feedback(engine, 'reliability', 2);
  assert.equal((await scheduler.requestRun()).status, 'queued');
  releaseFirst();
  await secondStarted;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 2);
  assert.equal(engine.listProposals().length, 2);
  assert.ok(engine.listProposals().every(item => item.status === 'pending_approval'));
  scheduler.stop();
});

test('two feedback items are sufficient for the default automatic review', async () => {
  const { engine } = fixture();
  feedback(engine, 'reliability', 2);
  const result = await runAutomaticImprovementCycle({ engine, generate: generatePlan });
  assert.equal(result.status, 'proposal_created');
  assert.equal(result.sourceFeedbackCount, 2);
});


test('manual owner-triggered cycle can run while automatic scheduling is disabled', async () => {
  const { engine } = fixture();
  feedback(engine, 'reliability', 2);
  const scheduler = createAutomaticImprovementScheduler({ engine, generate: generatePlan, enabled: false, minFeedbackItems: 2 });
  assert.equal(scheduler.start(), false);
  assert.equal(scheduler.getStatus().enabled, false);
  const result = await scheduler.runCycle({ force: true });
  assert.equal(result.status, 'proposal_created');
  assert.equal(result.proposal.status, 'pending_approval');
  assert.equal(engine.listImplementationRequests().length, 0);
});
