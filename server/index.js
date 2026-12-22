import express from 'express';
import { GoogleGenAI } from '@google/genai';
import { getCorsHeaders } from './cors.js';
import { timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { createStore } from './store.js';
import { createImprovementEngine } from './self-improvement.js';
import { createRateLimiter } from './rate-limit.js';
import { createAiImprovementProposal, createAiOperationalProposal } from './ai-planner.js';
import { chatWithAssistant, getProviderStatus, streamChatWithAssistant } from './providers.js';
import { isSearchConfigured, searchWeb } from './search.js';
import { prepareAction } from './actions.js';
import { validatePatchOperations } from './patch-guard.js';
import { dispatchApprovedPatch } from './github-worker.js';
import { generatePatchFromProposal } from './ai-patch-generator.js';
import { createAutomaticImprovementScheduler, isAutomaticImprovementEnabled } from './automatic-improvement.js';
import { createOperationalTelemetry, createTelemetryMiddleware } from './telemetry.js';
import { reviewProposalWithClaude } from './claude-review.js';

const app = express();
const telemetry = createOperationalTelemetry();
app.use((req, res, next) => {
  const origin = req.get('origin');
  const corsHeaders = getCorsHeaders(origin, process.env.ALEXA_ALLOWED_ORIGINS);
  if (origin && !corsHeaders) return res.status(403).json({ error: 'هذا المصدر غير مسموح له بالاتصال بخادم ألكسا.' });
  if (corsHeaders) {
    for (const [name, value] of Object.entries(corsHeaders)) res.setHeader(name, value);
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '32kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(createTelemetryMiddleware(telemetry));

const store = await createStore(resolve(process.env.ALEXA_DATA_DIR || './data', 'improvements.json'));
const engine = createImprovementEngine({ store });
const ownerToken = process.env.ALEXA_OWNER_TOKEN;
const feedbackRateLimit = createRateLimiter({ windowMs: 60_000, max: 10 });
const configuredReviewHours = Number(process.env.ALEXA_AUTO_IMPROVEMENT_INTERVAL_HOURS || 24);
const reviewIntervalHours = Number.isFinite(configuredReviewHours)
  ? Math.min(168, Math.max(6, configuredReviewHours))
  : 24;
const automaticImprovement = createAutomaticImprovementScheduler({
  engine,
  enabled: isAutomaticImprovementEnabled(process.env.ALEXA_AUTO_IMPROVEMENT_ENABLED),
  intervalMs: reviewIntervalHours * 60 * 60 * 1000,
  minFeedbackItems: 2,
  maxFeedbackItems: 10,
  generate: async prompt => {
    const result = await chatWithAssistant({
      messages: [{ role: 'user', content: prompt }],
      provider: 'gemini',
      maxTokens: 1800
    });
    return result.reply;
  }
});

function requireOwner(req, res, next) {
  if (!ownerToken) return res.status(503).json({ error: 'Owner approval is not configured on this server' });
  const supplied = req.get('authorization') || '';
  const expected = Buffer.from(`Bearer ${ownerToken}`);
  const actual = Buffer.from(supplied);
  const authorized = actual.length === expected.length && timingSafeEqual(actual, expected);
  if (!authorized) return res.status(401).json({ error: 'Owner authentication required' });
  next();
}

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'alexa-assistant', mode: 'provider-chat-search-and-approval-gated-tools' }));
app.get('/api/providers', (_req, res) => res.json({ providers: getProviderStatus(), searchConfigured: isSearchConfigured() }));
app.get('/api/improvement/telemetry', requireOwner, (_req, res) => res.json({ telemetry: telemetry.snapshot() }));


app.post('/api/live-token', async (_req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) return res.status(503).json({ error: 'مفتاح Gemini غير مضبوط على الخادم.' });
    const model = process.env.GEMINI_LIVE_MODEL || 'gemini-3.1-flash-live-preview';
    const client = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { apiVersion: 'v1alpha' }
    });
    const now = Date.now();
    const token = await client.authTokens.create({
      config: {
        uses: 1,
        expireTime: new Date(now + 30 * 60 * 1000).toISOString(),
        newSessionExpireTime: new Date(now + 60 * 1000).toISOString(),
        liveConnectConstraints: {
          model,
          config: {
            responseModalities: ['AUDIO'],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: {
              parts: [{ text: 'أنت ألكسا، مساعد صوتي تتحدث باللهجة المصرية الطبيعية. رد باختصار ووضوح وبأسلوب حواري. استمع جيدًا، ولا تدّع تنفيذ أي إجراء لم تنفذه فعليًا.' }]
            }
          }
        },
        httpOptions: { apiVersion: 'v1alpha' }
      }
    });
    if (!token?.name) return res.status(502).json({ error: 'تعذر إنشاء جلسة صوتية آمنة من Gemini.' });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ token: token.name, model });
  } catch (error) {
    console.error('[Alexa] Live token creation failed', { status: error.status || error.statusCode || null, name: error.name || 'Error', message: String(error.message || '').slice(0, 180) });
    res.status(502).json({ error: 'تعذر تشغيل Gemini Live حاليًا. راجع دعم المفتاح والنموذج أو حاول مرة أخرى.' });
  }
});

app.post('/api/search', async (req, res) => {
  try {
    const results = await searchWeb(req.body?.query, { limit: req.body?.limit });
    res.json({ results });
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.message || 'تعذر البحث حاليًا.' });
  }
});

app.post('/api/actions/prepare', (req, res) => {
  try { res.json({ action: prepareAction(req.body || {}) }); }
  catch (error) { res.status(error.statusCode || 400).json({ error: error.message }); }
});

app.post('/api/chat/stream', async (req, res) => {
  const controller = new AbortController();
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });

  // Keep idle mobile WebView/proxy connections alive while Gemini prepares its first token.
  const heartbeat = setInterval(() => {
    if (!res.destroyed && !res.writableEnded) res.write(': keep-alive\n\n');
  }, 8000);
  heartbeat.unref?.();

  try {
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    const sendEvent = payload => res.write('data: ' + JSON.stringify(payload) + '\n\n');
    sendEvent({ type: 'status', status: 'connected' });
    for await (const event of streamChatWithAssistant({ ...(req.body || {}), signal: controller.signal })) {
      if (controller.signal.aborted || res.destroyed) break;
      sendEvent(event);
    }
    if (!res.destroyed && !res.writableEnded) res.end();
  } catch (error) {
    const status = error.statusCode || 500;
    const message = status >= 500 ? (error.publicMessage || 'تعذر إكمال الطلب حاليًا. راجع إعدادات Gemini على الخادم.') : error.message;
    if (!res.headersSent) return res.status(status).json({ error: message });
    if (!res.destroyed && !res.writableEnded) {
      res.write('data: ' + JSON.stringify({ type: 'error', error: message }) + '\n\n');
      res.end();
    }
  } finally {
    clearInterval(heartbeat);
  }
});

app.post('/api/chat', async (req, res) => {
  try {
    const result = await chatWithAssistant(req.body || {});
    res.json(result);
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ error: status >= 500 ? (error.publicMessage || 'تعذر إكمال الطلب حاليًا. راجع إعدادات مزود الذكاء الاصطناعي على الخادم.') : error.message });
  }
});

app.post('/api/improvement/feedback', feedbackRateLimit, (req, res) => {
  try {
    const feedback = engine.addFeedback(req.body || {});
    void automaticImprovement.requestRun().catch(error => {
      console.error('Alexa feedback-triggered improvement review failed:', error?.message || 'Unknown error');
    });
    res.status(201).json({ feedback, review: 'queued_if_enabled' });
  } catch (error) { res.status(400).json({ error: error.message }); }
});

app.get('/api/improvement/feedback', requireOwner, (_req, res) => res.json({ feedback: engine.listFeedback() }));
app.get('/api/improvement/proposals', requireOwner, (_req, res) => res.json({ proposals: engine.listProposals() }));
app.post('/api/improvement/proposals/:id/review-claude', requireOwner, async (req, res) => {
  try {
    const proposal = engine.listProposals().find(item => item.id === req.params.id);
    if (!proposal) return res.status(404).json({ error: 'Proposal not found' });
    const review = await reviewProposalWithClaude({ proposal });
    engine.saveClaudeReview(proposal.id, review);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ review });
  } catch (error) {
    res.status(error.statusCode || 502).json({
      error: error.statusCode === 503 ? error.message : 'تعذر إكمال مراجعة Claude الآن. تحقق من إعدادات Anthropic على الخادم.'
    });
  }
});
app.get('/api/improvement/implementation-requests', requireOwner, (_req, res) => res.json({ requests: engine.listImplementationRequests() }));
app.get('/api/improvement/automatic-cycle', requireOwner, (_req, res) => res.json({
  cycle: automaticImprovement.getStatus(),
  note: 'Automatic cycles only create pending proposals. They never approve, generate patches, dispatch workers, merge, or deploy.'
}));

app.post('/api/improvement/automatic-cycle/run-now', requireOwner, async (_req, res) => {
  try {
    const result = await automaticImprovement.runCycle({ force: true });
    res.json({ result, cycle: automaticImprovement.getStatus(), note: 'Manual owner-triggered analysis only creates a pending proposal. It never approves, generates patches, dispatches workers, merges, or deploys.' });
  } catch (error) {
    res.status(502).json({ error: 'تعذر تشغيل مراجعة التطوير الآن. راجع إعداد Gemini وحاول مرة أخرى.' });
  }
});

app.post('/api/improvement/proposals', requireOwner, (req, res) => {
  try { res.status(201).json({ proposal: engine.createProposal(req.body || {}) }); }
  catch (error) { res.status(400).json({ error: error.message }); }
});

app.post('/api/improvement/plan', requireOwner, (req, res) => {
  try { res.status(201).json({ proposal: engine.planFromFeedback(req.body || {}) }); }
  catch (error) { res.status(400).json({ error: error.message }); }
});

app.post('/api/improvement/plan-ai', requireOwner, async (req, res) => {
  try {
    const feedbackIds = req.body?.feedbackIds;
    if (!Array.isArray(feedbackIds) || feedbackIds.length < 1 || feedbackIds.length > 10 || feedbackIds.some(id => typeof id !== 'string')) {
      return res.status(400).json({ error: 'Choose 1–10 feedback IDs' });
    }
    const allFeedback = engine.listFeedback();
    const selected = feedbackIds.map(id => allFeedback.find(item => item.id === id));
    if (selected.some(item => !item)) return res.status(400).json({ error: 'One or more feedback items were not found' });
    const proposal = await createAiImprovementProposal({
      feedbackItems: selected,
      generate: async prompt => {
        const result = await chatWithAssistant({ messages: [{ role: 'user', content: prompt }], provider: 'gemini' });
        return result.reply;
      },
      createProposal: input => engine.createProposal(input)
    });
    res.status(201).json({ proposal, planner: 'ai', note: 'Proposal only. Owner review is required; no code was changed or executed.' });
  } catch (error) {
    const status = error.statusCode || 400;
    res.status(status).json({ error: status >= 500 ? 'تعذر إنشاء اقتراح التطوير الذكي حاليًا.' : error.message });
  }
});

app.post('/api/improvement/plan-from-telemetry', requireOwner, async (_req, res) => {
  try {
    const snapshot = telemetry.snapshot();
    const proposal = await createAiOperationalProposal({
      telemetry: snapshot,
      generate: async prompt => {
        const result = await chatWithAssistant({ messages: [{ role: 'user', content: prompt }], provider: 'gemini', maxTokens: 1800 });
        return result.reply;
      },
      createProposal: input => engine.createProposal(input)
    });
    res.status(201).json({ proposal, planner: 'gemini-operational', note: 'Proposal only. Review and approve it before any implementation; no code was changed or executed.' });
  } catch (error) {
    const status = error.statusCode || 400;
    res.status(status).json({ error: status >= 500 ? 'تعذر تحليل مؤشرات الأداء حاليًا.' : error.message });
  }
});

app.post('/api/improvement/proposals/:id/approve', requireOwner, (req, res) => {
  try {
    const proposal = engine.approveProposal(req.params.id, req.body?.confirm === true);
    res.json({ proposal, nextStep: 'A separate implementation request requires another explicit owner confirmation.' });
  } catch (error) { res.status(400).json({ error: error.message }); }
});

app.post('/api/improvement/proposals/:id/request-implementation', requireOwner, (req, res) => {
  try {
    const request = engine.requestImplementation(req.params.id, req.body?.confirm === true);
    res.status(202).json({ request, nextStep: 'Queued for a future isolated worker. No code has been changed or executed.' });
  } catch (error) { res.status(400).json({ error: error.message }); }
});

app.post('/api/improvement/implementation-requests/:id/generate-patch', requireOwner, async (req, res) => {
  try {
    const request = engine.listImplementationRequests().find(item => item.id === req.params.id);
    if (!request) return res.status(404).json({ error: 'Implementation request not found' });
    if (request.status !== 'queued_for_sandbox') return res.status(409).json({ error: 'Implementation request is not awaiting patch generation' });
    const proposal = engine.listProposals().find(item => item.id === request.proposalId);
    if (!proposal || proposal.status !== 'implementation_queued') return res.status(409).json({ error: 'The source proposal is not in the implementation queue' });
    const patch = await generatePatchFromProposal({
      proposal,
      generate: async prompt => {
        const result = await chatWithAssistant({
          messages: [{ role: 'user', content: prompt }],
          provider: 'gemini',
          maxTokens: 7000
        });
        return result.reply;
      }
    });
    const updated = engine.attachGeneratedPatch(req.params.id, patch);
    res.status(201).json({
      request: updated,
      patch: { ...patch, operations: patch.operations.map(({ content, ...operation }) => ({ ...operation, contentBytes: Buffer.byteLength(content, 'utf8') })) },
      note: 'AI-generated patch is ready for owner review. No files were changed and no worker was dispatched.'
    });
  } catch (error) {
    const status = error.statusCode || 400;
    res.status(status).json({ error: status >= 500 ? 'تعذر توليد التعديل الذكي حاليًا. راجع إعدادات GitHub ومزود الذكاء الاصطناعي.' : error.message });
  }
});

app.post('/api/improvement/implementation-requests/:id/dispatch', requireOwner, async (req, res) => {
  let dispatchStarted = false;
  try {
    if (req.body?.confirm !== true) return res.status(400).json({ error: 'Explicit owner confirmation is required to dispatch this reviewed patch' });
    const request = engine.listImplementationRequests().find(item => item.id === req.params.id);
    if (!request) return res.status(404).json({ error: 'Implementation request not found' });
    if (request.status !== 'patch_ready_for_dispatch' || !request.patch?.operations?.length) return res.status(409).json({ error: 'Generate and review a patch before dispatch' });
    const checked = validatePatchOperations(request.patch.operations);
    engine.beginImplementationDispatch(req.params.id);
    dispatchStarted = true;
    const dispatch = await dispatchApprovedPatch({ operations: checked.operations });
    const updated = engine.markImplementationDispatched(req.params.id, dispatch);
    res.status(202).json({ request: updated, dispatch });
  } catch (error) {
    if (dispatchStarted) {
      try { engine.markImplementationDispatchFailed(req.params.id); } catch {}
    }
    res.status(error.statusCode || 400).json({ error: error.message || 'Unable to dispatch the isolated improvement worker' });
  }
});
// Serve the built Vite app from the same origin as the API in production.
app.use(express.static(resolve(process.cwd(), 'dist')));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'API route not found' });
  res.sendFile(resolve(process.cwd(), 'dist/index.html'), error => {
    if (error) next(error);
  });
});

app.use((error, _req, res, _next) => {
  if (error instanceof SyntaxError) return res.status(400).json({ error: 'Invalid JSON body' });
  res.status(500).json({ error: 'Internal server error' });
});

const port = Number(process.env.PORT || 8787);
app.listen(port, () => {
  automaticImprovement.start();
  console.log('Alexa API listening on port ' + port);
  if (automaticImprovement.getStatus().enabled) {
    console.log('Alexa automatic improvement review enabled; interval: ' + reviewIntervalHours + ' hour(s)');
  }
});
